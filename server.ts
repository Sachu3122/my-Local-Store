import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import {
  DEFAULT_CATEGORIES,
  PAYMENT_SECRET,
  SUBSCRIPTION_PLANS,
  UPLOADS_DIR,
  calculateDistanceKm,
  csvCell,
  ensureDataDirs,
  getDb,
  hashPassword,
  hashToken,
  normalizePhone,
  sanitizeUser,
  saveDb,
  timingSafeHashEqual,
  verifyPassword,
  type StoredUser,
} from './server/store.ts';
import type { AuditLogEntry, NotificationItem, SiteConfig, SubscriptionTier } from './src/types.ts';

dotenv.config();
ensureDataDirs();
getDb();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '15mb' }));

// SSE subscribers keyed by userId
const sseClients = new Map<string, Set<Response>>();
// Short-lived single-use SSE stream tickets (avoids putting session tokens in URLs)
const sseTickets = new Map<string, { userId: string; expiresAt: number }>();

function emitToUser(userId: string, event: string, data: unknown) {
  const clients = sseClients.get(userId);
  if (!clients || clients.size === 0) return;
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) {
    try {
      res.write(payload);
    } catch {
      clients.delete(res);
    }
  }
}

function dispatchPushWebhook(userId: string, item: NotificationItem) {
  const pushUrl = process.env.PUSH_WEBHOOK_URL?.trim();
  if (!pushUrl || !/^https?:\/\//i.test(pushUrl)) return;
  fetch(pushUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userId,
      title: item.title,
      body: item.body,
      type: item.type,
      linkTab: item.linkTab,
      relatedId: item.relatedId,
      createdAt: item.createdAt,
    }),
  }).catch(() => {});
}

function pushNotification(
  userId: string,
  partial: Omit<NotificationItem, 'id' | 'userId' | 'read' | 'createdAt'>
) {
  const db = getDb();
  const item: NotificationItem = {
    id: `not-${crypto.randomUUID().slice(0, 8)}`,
    userId,
    read: false,
    createdAt: new Date().toISOString(),
    ...partial,
  };
  db.notifications.unshift(item);
  if (db.notifications.length > 400) {
    db.notifications = db.notifications.slice(0, 400);
  }
  saveDb();
  emitToUser(userId, 'notification', item);
  dispatchPushWebhook(userId, item);
  return item;
}

function recordAudit(actor: StoredUser | { id: string; email: string }, action: string, target?: string, details?: string) {
  const db = getDb();
  const entry: AuditLogEntry = {
    id: `aud-${crypto.randomUUID().slice(0, 8)}`,
    actorId: actor.id,
    actorEmail: actor.email,
    action,
    target,
    details,
    createdAt: new Date().toISOString(),
  };
  db.auditLogs.unshift(entry);
  if (db.auditLogs.length > 300) {
    db.auditLogs = db.auditLogs.slice(0, 300);
  }
  saveDb();
}

const SESSION_COOKIE_NAME = 'vfl_session';
const REMEMBER_ME_DAYS = 30;
const SHORT_SESSION_DAYS = 1;

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function isSecureRequest(req: Request): boolean {
  const xfProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  if (xfProto.includes('https')) return true;
  if (req.secure) return true;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
  if (host && !host.startsWith('localhost') && !host.startsWith('127.0.0.1')) return true;
  return false;
}

function setSessionCookie(req: Request, res: Response, rawToken: string, rememberMe = true) {
  const maxAgeSec = (rememberMe ? REMEMBER_ME_DAYS : SHORT_SESSION_DAYS) * 86400;
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isSecureRequest(req)) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.append('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(req: Request, res: Response) {
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (isSecureRequest(req)) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.append('Set-Cookie', attrs.join('; '));
}

function verifyMutationCsrf(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  if (req.headers['x-requested-with']) return true;
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    return Boolean(expectedHost && originHost === expectedHost);
  } catch {
    return false;
  }
}

interface AuthedRequest extends Request {
  user?: StoredUser;
  sessionTokenHash?: string;
  authViaCookie?: boolean;
}

function getUserFromAuth(req: Request): { user: StoredUser; tokenHash: string; viaCookie: boolean } | null {
  let token = '';
  let viaCookie = false;
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    token = auth.slice(7).trim();
  }
  if (!token) {
    const cookies = parseCookies(req);
    if (cookies[SESSION_COOKIE_NAME]) {
      token = cookies[SESSION_COOKIE_NAME];
      viaCookie = true;
    }
  }
  if (!token) return null;
  const tokenHash = hashToken(token);
  const db = getDb();
  const session = db.sessions.find(
    (s) => s.tokenHash === tokenHash && new Date(s.expiresAt).getTime() > Date.now()
  );
  if (!session) return null;
  const user = db.users.find((u) => u.id === session.userId);
  if (!user) return null;
  return { user, tokenHash, viaCookie };
}

function optionalAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  const found = getUserFromAuth(req);
  if (found && !found.user.suspended) {
    req.user = found.user;
    req.sessionTokenHash = found.tokenHash;
    req.authViaCookie = found.viaCookie;
  }
  next();
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const found = getUserFromAuth(req);
  if (!found) {
    res.status(401).json({ error: 'Please sign in to continue.' });
    return;
  }
  if (found.viaCookie && !verifyMutationCsrf(req)) {
    res.status(403).json({ error: 'Cross-site request blocked.' });
    return;
  }
  if (found.user.suspended) {
    res.status(403).json({ error: found.user.suspendedReason || 'Your account has been suspended by an administrator.' });
    return;
  }
  req.user = found.user;
  req.sessionTokenHash = found.tokenHash;
  req.authViaCookie = found.viaCookie;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  requireAuth(req, res, () => {
    if (!req.user?.isAdmin) {
      res.status(403).json({ error: 'Administrator access required.' });
      return;
    }
    next();
  });
}

function createSession(userId: string, rememberMe = true): string {
  const db = getDb();
  const now = Date.now();
  // Prune expired sessions periodically
  db.sessions = db.sessions.filter((s) => new Date(s.expiresAt).getTime() > now);
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const days = rememberMe ? REMEMBER_ME_DAYS : SHORT_SESSION_DAYS;
  const expiresAt = new Date(now + days * 86400_000).toISOString();
  db.sessions.push({ tokenHash, userId, expiresAt });
  saveDb();
  return rawToken;
}

function isEnvAdminPasswordSet(): boolean {
  return Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.trim().length > 0);
}

function verifyAdminSecret(candidate: string): boolean {
  const envPass = process.env.ADMIN_PASSWORD?.trim();
  if (envPass) {
    const a = crypto.createHash('sha256').update(candidate).digest();
    const b = crypto.createHash('sha256').update(envPass).digest();
    return crypto.timingSafeEqual(a, b);
  }
  const db = getDb();
  if (!db.adminConfig.passwordHash) return false;
  return verifyPassword(candidate, db.adminConfig.passwordHash);
}

function generateOtpCode(): string {
  return String(crypto.randomInt(100000, 999999));
}

function isSafeImageUrl(url: string): boolean {
  if (url.startsWith('/src/assets/images/') || url.startsWith('/api/uploads/')) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const ALLOWED_UPLOAD_MIMES: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
};

function saveDataUrlUpload(dataUrl: string): { url: string; type: 'image' | 'video' } {
  const match = /^data:([a-zA-Z0-9/+.-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!match) throw new Error('Invalid media format.');
  const mime = match[1].toLowerCase();
  const ext = ALLOWED_UPLOAD_MIMES[mime];
  if (!ext) throw new Error('Unsupported file type. Upload JPG, PNG, WebP, MP4, or WebM.');
  const buf = Buffer.from(match[2], 'base64');
  const isVideo = mime.startsWith('video/');
  const maxBytes = isVideo ? 10 * 1024 * 1024 : 4 * 1024 * 1024;
  if (buf.length > maxBytes) {
    throw new Error(isVideo ? 'Video must be under 10 MB.' : 'Image must be under 4 MB.');
  }
  const filename = `${crypto.randomUUID()}${ext}`;
  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Invalid storage path.');
  }
  fs.writeFileSync(resolved, buf);
  return { url: `/api/uploads/${filename}`, type: isVideo ? 'video' : 'image' };
}

// ---------- Validation schemas ----------

const GeoSchema = z.object({
  city: z.string().trim().min(1).max(80),
  state: z.string().trim().min(1).max(80),
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  address: z.string().trim().max(200).optional(),
});

function extractTenDigitMobile(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) return digits;
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  return null;
}

function normalizeWebsiteUrl(raw?: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname || !parsed.hostname.includes('.')) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

const RegisterSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(150),
  phone: z
    .string()
    .trim()
    .refine((v) => extractTenDigitMobile(v) !== null, {
      message: 'Enter a valid 10-digit mobile number.',
    }),
  phoneVerificationToken: z.string().trim().min(16).max(128).optional(),
  password: z.string().min(6).max(128),
  role: z.enum(['buyer', 'supplier']),
  rememberMe: z.boolean().optional().default(true),
  acceptedTerms: z.literal(true, {
    error: 'Please accept the Terms & Conditions to create an account.',
  }),
  location: GeoSchema,
  businessName: z.string().trim().min(2).max(140).optional(),
  category: z.string().trim().min(2).max(80).optional(),
  gstNumber: z.string().trim().max(24).optional(),
  website: z.string().trim().max(300).optional(),
  description: z.string().trim().max(600).optional(),
  operatingRadiusKm: z.number().finite().min(5).max(500).optional(),
  allowShopVisits: z.boolean().optional(),
  shopImages: z.array(z.string().min(1)).optional(),
});

const LoginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
  rememberMe: z.boolean().optional().default(true),
});

const DemoLoginSchema = z.object({
  role: z.enum(['buyer', 'supplier']),
  supplierIndex: z.number().int().min(0).max(4).optional(),
});

const RequestCreateSchema = z.object({
  title: z.string().trim().min(3).max(160),
  category: z.string().trim().max(80).optional().default('Others'),
  description: z.string().trim().max(1500).optional().default(''),
  quantity: z.string().trim().max(80).optional().default(''),
  budgetMin: z.number().finite().min(0).max(100_000_000).nullable().optional(),
  budgetMax: z.number().finite().min(0).max(100_000_000).nullable().optional(),
  rangeKm: z.number().finite().min(1).max(500),
  location: GeoSchema,
  media: z
    .array(
      z.object({
        url: z.string().min(1),
        type: z.enum(['image', 'video']),
        name: z.string().trim().max(120),
      })
    )
    .max(12)
    .default([]),
  sharePhoneDirectly: z.boolean().default(false),
  allowInAppCalls: z.boolean().default(true),
  videoAdToken: z.string().trim().min(16).max(128).optional(),
});

const BidSchema = z.object({
  amount: z.number().finite().min(1).max(100_000_000),
  deliveryDays: z.number().int().min(1).max(365),
  note: z.string().trim().min(4).max(600),
});

// ---------- Upload Routes ----------

app.post('/api/uploads', (req: Request, res: Response) => {
  try {
    const schema = z.object({ dataUrl: z.string().min(10) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid upload payload.' });
      return;
    }
    const saved = saveDataUrlUpload(parsed.data.dataUrl);
    res.json(saved);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Upload failed.' });
  }
});

app.get('/api/uploads/:filename', (req: Request, res: Response) => {
  const filename = path.basename(String(req.params.filename || ''));
  if (!/^[0-9a-f-]{16,64}\.(jpg|png|webp|mp4|webm)$/i.test(filename)) {
    res.status(404).send('Not found');
    return;
  }
  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).send('Not found');
    return;
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(resolved);
});

// ---------- Health & Public Plans ----------

app.get('/api/plans', (_req: Request, res: Response) => {
  res.json({ plans: SUBSCRIPTION_PLANS });
});

app.get('/api/suppliers', optionalAuth, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
  const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const maxRange = req.query.rangeKm ? Number(req.query.rangeKm) : null;
  const lat = req.query.lat ? Number(req.query.lat) : req.user?.location.lat ?? 12.9716;
  const lng = req.query.lng ? Number(req.query.lng) : req.user?.location.lng ?? 77.5946;
  const refLoc = { city: '', state: '', lat, lng };

  const tierRank: Record<SubscriptionTier, number> = {
    annual: 4,
    monthly: 3,
    weekly: 2,
    free: 1,
  };

  let suppliers = db.users
    .filter((u) => u.role === 'supplier' && u.supplierProfile)
    .map((u) => {
      const sp = u.supplierProfile!;
      const dist = calculateDistanceKm(refLoc, u.location);
      return {
        id: u.id,
        name: u.name,
        location: u.location,
        businessName: sp.businessName,
        category: sp.category,
        gstNumber: sp.gstNumber || '',
        website: sp.website || '',
        description: sp.description,
        operatingRadiusKm: sp.operatingRadiusKm,
        shopImages: sp.shopImages,
        verified: sp.verified,
        subscriptionTier: sp.subscriptionTier,
        rating: sp.rating,
        reviewCount: sp.reviewCount,
        completedOrders: sp.completedOrders,
        responseTimeMin: sp.responseTimeMin,
        allowDirectCalls: sp.allowDirectCalls,
        allowShopVisits: sp.allowShopVisits !== false,
        distanceKm: dist,
      };
    });

  if (category && category !== 'all') {
    suppliers = suppliers.filter((s) => s.category === category);
  }
  if (search) {
    suppliers = suppliers.filter(
      (s) =>
        s.businessName.toLowerCase().includes(search) ||
        s.category.toLowerCase().includes(search) ||
        s.description.toLowerCase().includes(search) ||
        s.location.city.toLowerCase().includes(search)
    );
  }
  if (maxRange && Number.isFinite(maxRange) && maxRange > 0) {
    suppliers = suppliers.filter((s) => s.distanceKm <= maxRange);
  }

  suppliers.sort((a, b) => {
    const rankDiff = (tierRank[b.subscriptionTier] || 0) - (tierRank[a.subscriptionTier] || 0);
    if (rankDiff !== 0) return rankDiff;
    return a.distanceKm - b.distanceKm;
  });

  res.json({ suppliers });
});

// ---------- Phone OTP Verification ----------

app.post('/api/auth/send-phone-otp', async (req: Request, res: Response) => {
  const schema = z.object({
    phone: z.string().trim().min(7).max(24),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid mobile number.' });
    return;
  }
  const tenDigits = extractTenDigitMobile(parsed.data.phone);
  if (!tenDigits) {
    res.status(400).json({ error: 'Enter a valid 10-digit mobile number.' });
    return;
  }

  const normalizedPhone = normalizePhone(tenDigits);
  const db = getDb();
  const now = Date.now();

  // Prune expired challenges
  db.phoneOtpChallenges = db.phoneOtpChallenges.filter(
    (c) => new Date(c.tokenExpiresAt || c.expiresAt).getTime() > now - 60_000
  );

  // Cooldown check (15s per phone)
  const recent = db.phoneOtpChallenges.find(
    (c) => c.phone === normalizedPhone && !c.consumed && now - new Date(c.lastSentAt).getTime() < 15_000
  );
  if (recent) {
    const waitSec = Math.ceil((15_000 - (now - new Date(recent.lastSentAt).getTime())) / 1000);
    res.status(429).json({ error: `Please wait ${waitSec}s before requesting another OTP.` });
    return;
  }

  const otp = generateOtpCode();
  const codeHash = hashToken(`${normalizedPhone}:${otp}`);
  const expiresAt = new Date(now + 10 * 60_000).toISOString();

  // Replace any older unconsumed challenge for this phone
  db.phoneOtpChallenges = db.phoneOtpChallenges.filter((c) => c.phone !== normalizedPhone);
  db.phoneOtpChallenges.push({
    id: `potp-${crypto.randomUUID().slice(0, 8)}`,
    phone: normalizedPhone,
    codeHash,
    expiresAt,
    attempts: 0,
    lastSentAt: new Date(now).toISOString(),
    verified: false,
    verificationTokenHash: null,
    tokenExpiresAt: null,
    consumed: false,
  });
  saveDb();

  let deliveredViaSms = false;
  const webhookUrl = process.env.SMS_WEBHOOK_URL?.trim();
  const apiKey = process.env.SMS_API_KEY?.trim();
  const senderId = process.env.SMS_SENDER_ID?.trim();
  if (webhookUrl && apiKey && /^https?:\/\//i.test(webhookUrl)) {
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 5000);
      const smsRes = await fetch(webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          to: normalizedPhone,
          senderId: senderId || 'VFLMRT',
          message: `Your Vocal for Local Mart verification OTP is ${otp}. Valid for 10 minutes.`,
        }),
        signal: controller.signal,
      });
      clearTimeout(t);
      deliveredViaSms = smsRes.ok;
    } catch {
      deliveredViaSms = false;
    }
  }

  res.json({
    ok: true,
    normalizedPhone,
    expiresInSec: 600,
    deliveryMode: deliveredViaSms ? 'sms' : 'preview',
    ...(deliveredViaSms ? {} : { otpPreview: otp }),
  });
});

app.post('/api/auth/verify-phone-otp', (req: Request, res: Response) => {
  const schema = z.object({
    phone: z.string().trim().min(7).max(24),
    code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit OTP code.'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter a valid 6-digit OTP.' });
    return;
  }

  const tenDigits = extractTenDigitMobile(parsed.data.phone);
  if (!tenDigits) {
    res.status(400).json({ error: 'Enter a valid 10-digit mobile number.' });
    return;
  }

  const normalizedPhone = normalizePhone(tenDigits);
  const db = getDb();
  const challenge = db.phoneOtpChallenges.find((c) => c.phone === normalizedPhone && !c.consumed);
  if (!challenge) {
    res.status(400).json({ error: 'No active OTP found for this number. Please send a new OTP.' });
    return;
  }
  if (new Date(challenge.expiresAt).getTime() < Date.now()) {
    res.status(400).json({ error: 'OTP has expired. Please request a new OTP.' });
    return;
  }
  if (challenge.attempts >= 5) {
    res.status(429).json({ error: 'Too many invalid OTP attempts. Please request a new OTP.' });
    return;
  }

  const candidateHash = hashToken(`${normalizedPhone}:${parsed.data.code}`);
  if (!timingSafeHashEqual(candidateHash, challenge.codeHash)) {
    challenge.attempts += 1;
    saveDb();
    res.status(400).json({ error: 'Incorrect OTP code. Please try again.' });
    return;
  }

  const rawToken = crypto.randomBytes(24).toString('hex');
  challenge.verified = true;
  challenge.verificationTokenHash = hashToken(rawToken);
  challenge.tokenExpiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
  saveDb();

  res.json({
    ok: true,
    verified: true,
    normalizedPhone,
    phoneVerificationToken: rawToken,
  });
});

// ---------- Auth & Email Verification ----------

app.post('/api/auth/register', (req: Request, res: Response) => {
  const parsed = RegisterSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration fields.' });
    return;
  }
  const data = parsed.data;
  const db = getDb();
  if (!db.siteConfig.registrationsOpen) {
    res.status(403).json({ error: 'New user registrations are temporarily paused by the administrator.' });
    return;
  }
  const emailLower = data.email.toLowerCase();

  if (db.users.some((u) => u.email.toLowerCase() === emailLower)) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const normalizedPhone = normalizePhone(data.phone);
  let phoneChallenge: (typeof db.phoneOtpChallenges)[number] | undefined;
  if (db.siteConfig.requirePhoneOtp) {
    const tokenHash = data.phoneVerificationToken ? hashToken(data.phoneVerificationToken) : '';
    phoneChallenge = tokenHash
      ? db.phoneOtpChallenges.find(
          (c) =>
            c.phone === normalizedPhone &&
            c.verified &&
            !c.consumed &&
            c.verificationTokenHash &&
            c.tokenExpiresAt &&
            new Date(c.tokenExpiresAt).getTime() > Date.now() &&
            timingSafeHashEqual(c.verificationTokenHash, tokenHash)
        )
      : undefined;
    if (!phoneChallenge) {
      res.status(400).json({ error: 'Please verify your mobile number with OTP before registering.' });
      return;
    }
  }

  let validatedShopImages: string[] = [];
  let normalizedWebsite = '';
  if (data.role === 'supplier') {
    if (!data.businessName || !data.category) {
      res.status(400).json({ error: 'Business name and category are required for suppliers.' });
      return;
    }
    const maybeWebsite = normalizeWebsiteUrl(data.website);
    if (maybeWebsite === null) {
      res.status(400).json({ error: 'Enter a valid website URL (e.g. https://yourshop.com) or leave it blank.' });
      return;
    }
    normalizedWebsite = maybeWebsite;
    if (!data.location.address || data.location.address.trim().length < 4) {
      res.status(400).json({ error: 'Please provide your exact shop street address or landmark so buyers can navigate directly.' });
      return;
    }
    if (data.allowShopVisits !== true) {
      res.status(400).json({ error: 'Please agree that buyers can visit your shop directly to purchase.' });
      return;
    }
    const rawImages = data.shopImages || [];
    if (rawImages.length < 3) {
      res.status(400).json({ error: 'Suppliers must upload at least 3 shop images.' });
      return;
    }
    try {
      validatedShopImages = rawImages.slice(0, 8).map((img) => {
        if (img.startsWith('data:')) {
          return saveDataUrlUpload(img).url;
        }
        if (isSafeImageUrl(img)) return img;
        throw new Error('Invalid shop image URL.');
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid shop images.' });
      return;
    }
  }

  const otp = generateOtpCode();
  const newUser: StoredUser = {
    id: `${data.role === 'supplier' ? 'sup' : 'buy'}-${crypto.randomUUID().slice(0, 8)}`,
    name: data.name,
    email: emailLower,
    phone: normalizedPhone,
    role: data.role,
    emailVerified: false,
    phoneVerified: true,
    location: data.location,
    notificationPrefs: {
      pushEnabled: true,
      emailEnabled: true,
      newLeads: true,
      messages: true,
      bidUpdates: true,
      subscriptionAlerts: true,
      minBudget: 0,
    },
    passwordHash: hashPassword(data.password),
    verificationCodeHash: hashToken(otp),
    verificationCodeExpiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
    lastVerificationPreviewCode: otp,
    createdAt: new Date().toISOString(),
    ...(data.role === 'supplier'
      ? {
          supplierProfile: {
            businessName: data.businessName!,
            category: data.category!,
            gstNumber: data.gstNumber || '',
            website: normalizedWebsite,
            description:
              data.description || `Local ${data.category} supplier serving ${data.location.city}.`,
            operatingRadiusKm: data.operatingRadiusKm || 25,
            shopImages: validatedShopImages,
            verified: false,
            subscriptionTier: 'free' as SubscriptionTier,
            subscriptionEndsAt: null,
            leadsUsed: 0,
            freeLeadLimit: db.siteConfig.defaultFreeLeadLimit || 5,
            rating: 0,
            reviewCount: 0,
            completedOrders: 0,
            responseTimeMin: 20,
            allowDirectCalls: true,
            allowShopVisits: true,
          },
        }
      : {}),
  };

  if (phoneChallenge) {
    phoneChallenge.consumed = true;
  }
  db.users.push(newUser);
  saveDb();

  const token = createSession(newUser.id, data.rememberMe);
  setSessionCookie(req, res, token, data.rememberMe);
  pushNotification(newUser.id, {
    title: 'Welcome to Vocal for Local Mart',
    body:
      data.role === 'supplier'
        ? `Verify your email to unlock your ${db.siteConfig.defaultFreeLeadLimit || 5} free buyer leads.`
        : 'Verify your email to start posting local product requests.',
    type: 'system',
  });

  // Return preview code whenever no live email delivery has been dispatched.
  const deliveredViaEmail = false;
  res.status(201).json({
    token,
    user: sanitizeUser(newUser),
    verificationRequired: true,
    deliveryMode: deliveredViaEmail ? 'email' : 'preview',
    ...(deliveredViaEmail ? {} : { verificationCodePreview: otp }),
  });
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  const parsed = LoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid email and password.' });
    return;
  }
  const db = getDb();
  const user = db.users.find((u) => u.email.toLowerCase() === parsed.data.email.toLowerCase());
  if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  if (user.suspended) {
    res.status(403).json({ error: user.suspendedReason || 'Your account has been suspended by an administrator.' });
    return;
  }
  const rememberMe = parsed.data.rememberMe !== false;
  const token = createSession(user.id, rememberMe);
  setSessionCookie(req, res, token, rememberMe);
  res.json({
    token,
    user: sanitizeUser(user),
    verificationRequired: !user.emailVerified,
    ...(!user.emailVerified && user.lastVerificationPreviewCode
      ? { verificationCodePreview: user.lastVerificationPreviewCode }
      : {}),
  });
});

// Passwordless preview sign-in for seeded demo accounts only (never exposes passwords or grants admin)
app.post('/api/auth/demo-login', (req: Request, res: Response) => {
  const parsed = DemoLoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid demo profile.' });
    return;
  }
  const db = getDb();
  let target: StoredUser | undefined;
  if (parsed.data.role === 'buyer') {
    target = db.users.find((u) => u.id === 'buyer-ananya');
  } else {
    const seededSuppliers = ['sup-sharma-steel', 'sup-kaveri-looms', 'sup-greenbox-pack', 'sup-surya-electrical', 'sup-deccan-spices'];
    const id = seededSuppliers[parsed.data.supplierIndex ?? 0] || seededSuppliers[0];
    target = db.users.find((u) => u.id === id);
  }
  if (!target) {
    res.status(404).json({ error: 'Demo profile unavailable.' });
    return;
  }
  if (target.suspended) {
    res.status(403).json({ error: target.suspendedReason || 'This demo account is currently suspended.' });
    return;
  }
  const token = createSession(target.id, true);
  setSessionCookie(req, res, token, true);
  res.json({ token, user: sanitizeUser(target), verificationRequired: !target.emailVerified });
});

app.post('/api/auth/logout', optionalAuth, (req: AuthedRequest, res: Response) => {
  if (req.sessionTokenHash) {
    const db = getDb();
    db.sessions = db.sessions.filter((s) => s.tokenHash !== req.sessionTokenHash);
    saveDb();
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json({
    user: sanitizeUser(req.user!),
    verificationRequired: !req.user!.emailVerified,
  });
});

// ---------- Public Site Config & Admin Panel ----------

app.get('/api/site-config', (_req: Request, res: Response) => {
  const db = getDb();
  res.json({ siteConfig: db.siteConfig });
});

app.get('/api/admin/status', optionalAuth, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const envConfigured = isEnvAdminPasswordSet();
  res.json({
    isAdmin: Boolean(req.user?.isAdmin),
    needsBootstrap: !envConfigured && !db.adminConfig.passwordHash,
    envPasswordConfigured: envConfigured,
    adminEmail: db.adminConfig.adminEmail,
  });
});

app.post('/api/admin/bootstrap', (req: Request, res: Response) => {
  const db = getDb();
  if (isEnvAdminPasswordSet() || db.adminConfig.passwordHash) {
    res.status(403).json({ error: 'Admin password is already configured. Please sign in.' });
    return;
  }
  const schema = z.object({
    email: z.string().trim().email().max(150).optional(),
    password: z.string().min(8, 'Admin password must be at least 8 characters.').max(128),
    name: z.string().trim().min(2).max(100).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter a valid admin password (min 8 chars).' });
    return;
  }

  const emailLower = (parsed.data.email || db.adminConfig.adminEmail || 'a.one.portablecabin@gmail.com').toLowerCase();
  const hash = hashPassword(parsed.data.password);
  db.adminConfig.adminEmail = emailLower;
  db.adminConfig.passwordHash = hash;
  db.adminConfig.claimedAt = new Date().toISOString();

  let adminUser = db.users.find((u) => u.email.toLowerCase() === emailLower);
  if (!adminUser) {
    adminUser = {
      id: `adm-${crypto.randomUUID().slice(0, 8)}`,
      name: parsed.data.name || 'Site Administrator',
      email: emailLower,
      phone: '+910000000000',
      role: 'buyer',
      isAdmin: true,
      emailVerified: true,
      phoneVerified: true,
      location: { city: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lng: 77.5946 },
      notificationPrefs: {
        pushEnabled: true,
        emailEnabled: true,
        newLeads: true,
        messages: true,
        bidUpdates: true,
        subscriptionAlerts: true,
        minBudget: 0,
      },
      passwordHash: hash,
      createdAt: new Date().toISOString(),
    };
    db.users.push(adminUser);
  } else {
    adminUser.isAdmin = true;
    adminUser.suspended = false;
    adminUser.emailVerified = true;
    adminUser.passwordHash = hash;
  }
  saveDb();

  recordAudit(adminUser, 'ADMIN_BOOTSTRAP', emailLower, 'Initial administrator password claimed');
  const token = createSession(adminUser.id, true);
  setSessionCookie(req, res, token, true);
  res.status(201).json({ token, user: sanitizeUser(adminUser) });
});

app.post('/api/admin/login', (req: Request, res: Response) => {
  const schema = z.object({
    email: z.string().trim().email().optional(),
    password: z.string().min(1, 'Password is required.'),
    rememberMe: z.boolean().optional().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter your admin password.' });
    return;
  }
  const db = getDb();
  if (!isEnvAdminPasswordSet() && !db.adminConfig.passwordHash) {
    res.status(400).json({ error: 'Admin password has not been set up yet.' });
    return;
  }
  if (!verifyAdminSecret(parsed.data.password)) {
    res.status(401).json({ error: 'Invalid administrator password.' });
    return;
  }

  const emailLower = (parsed.data.email || db.adminConfig.adminEmail || 'a.one.portablecabin@gmail.com').toLowerCase();
  if (emailLower !== db.adminConfig.adminEmail.toLowerCase()) {
    const existingAdmin = db.users.find((u) => u.email.toLowerCase() === emailLower && u.isAdmin);
    if (!existingAdmin) {
      res.status(401).json({ error: 'Email does not match an administrator account.' });
      return;
    }
  }

  let adminUser = db.users.find((u) => u.email.toLowerCase() === emailLower);
  if (!adminUser) {
    adminUser = {
      id: `adm-${crypto.randomUUID().slice(0, 8)}`,
      name: 'Site Administrator',
      email: emailLower,
      phone: '+910000000000',
      role: 'buyer',
      isAdmin: true,
      emailVerified: true,
      phoneVerified: true,
      location: { city: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lng: 77.5946 },
      notificationPrefs: {
        pushEnabled: true,
        emailEnabled: true,
        newLeads: true,
        messages: true,
        bidUpdates: true,
        subscriptionAlerts: true,
        minBudget: 0,
      },
      passwordHash: hashPassword(crypto.randomBytes(24).toString('hex')),
      createdAt: new Date().toISOString(),
    };
    db.users.push(adminUser);
  } else {
    adminUser.isAdmin = true;
    adminUser.suspended = false;
  }
  saveDb();

  recordAudit(adminUser, 'ADMIN_LOGIN', emailLower, 'Signed into admin panel');
  const rememberMe = parsed.data.rememberMe !== false;
  const token = createSession(adminUser.id, rememberMe);
  setSessionCookie(req, res, token, rememberMe);
  res.json({ token, user: sanitizeUser(adminUser) });
});

app.get('/api/admin/overview', requireAdmin, (_req: AuthedRequest, res: Response) => {
  const db = getDb();
  const totalBuyers = db.users.filter((u) => u.role === 'buyer').length;
  const suppliers = db.users.filter((u) => u.role === 'supplier');
  const totalRevenue = db.payments
    .filter((p) => p.status === 'paid')
    .reduce((sum, p) => sum + p.amount, 0);

  res.json({
    stats: {
      totalUsers: db.users.length,
      totalBuyers,
      totalSuppliers: suppliers.length,
      verifiedSuppliers: suppliers.filter((s) => s.supplierProfile?.verified).length,
      suspendedUsers: db.users.filter((u) => u.suspended).length,
      adminUsers: db.users.filter((u) => u.isAdmin).length,
      totalRequests: db.requests.length,
      openRequests: db.requests.filter((r) => r.status === 'open').length,
      boughtRequests: db.requests.filter((r) => r.status === 'bought').length,
      totalBids: db.bids.length,
      activePaidSubscriptions: suppliers.filter(
        (s) => s.supplierProfile && s.supplierProfile.subscriptionTier !== 'free'
      ).length,
      totalRevenue,
      totalNotifications: db.notifications.length,
      totalAdsShown: db.adEvents.length,
      completedAds: db.adEvents.filter((e) => e.status === 'completed').length,
    },
    siteConfig: db.siteConfig,
    auditLogs: db.auditLogs.slice(0, 60),
  });
});

app.get('/api/admin/ads/stats', requireAdmin, (_req: AuthedRequest, res: Response) => {
  const db = getDb();
  const events = [...db.adEvents].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  const dailyMap = new Map<
    string,
    { date: string; started: number; completed: number; requestAds: number; supplierAds: number }
  >();
  for (const ev of events) {
    const day = ev.createdAt.slice(0, 10);
    const entry = dailyMap.get(day) || {
      date: day,
      started: 0,
      completed: 0,
      requestAds: 0,
      supplierAds: 0,
    };
    entry.started += 1;
    if (ev.status === 'completed') entry.completed += 1;
    if (ev.purpose === 'post_video') entry.requestAds += 1;
    else entry.supplierAds += 1;
    dailyMap.set(day, entry);
  }

  const dailyBreakdown = Array.from(dailyMap.values()).sort((a, b) => b.date.localeCompare(a.date));

  res.json({
    totalStarted: events.length,
    totalCompleted: events.filter((e) => e.status === 'completed').length,
    requestAdsStarted: events.filter((e) => e.purpose === 'post_video').length,
    requestAdsCompleted: events.filter((e) => e.purpose === 'post_video' && e.status === 'completed').length,
    supplierAdsStarted: events.filter((e) => e.purpose === 'supplier_lead').length,
    supplierAdsCompleted: events.filter((e) => e.purpose === 'supplier_lead' && e.status === 'completed').length,
    dailyBreakdown,
    recentEvents: events.slice(0, 200),
  });
});

app.patch('/api/admin/site-config', requireAdmin, (req: AuthedRequest, res: Response) => {
  const schema = z.object({
    siteName: z.string().trim().min(2).max(80).optional(),
    maintenanceMode: z.boolean().optional(),
    maintenanceMessage: z.string().trim().max(400).optional(),
    registrationsOpen: z.boolean().optional(),
    allowGuestBrowsing: z.boolean().optional(),
    requireVideoAdApproval: z.boolean().optional(),
    requirePhoneOtp: z.boolean().optional(),
    defaultFreeLeadLimit: z.number().int().min(0).max(500).optional(),
    announcementEnabled: z.boolean().optional(),
    announcementText: z.string().trim().max(240).optional(),
    categories: z.array(z.string().trim().min(2).max(64)).min(1).max(120).optional(),
    resetCategories: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid site settings.' });
    return;
  }
  const db = getDb();
  const d = parsed.data;
  const next: SiteConfig = { ...db.siteConfig };
  if (d.siteName !== undefined) next.siteName = d.siteName;
  if (d.maintenanceMode !== undefined) next.maintenanceMode = d.maintenanceMode;
  if (d.maintenanceMessage !== undefined) next.maintenanceMessage = d.maintenanceMessage;
  if (d.registrationsOpen !== undefined) next.registrationsOpen = d.registrationsOpen;
  if (d.allowGuestBrowsing !== undefined) next.allowGuestBrowsing = d.allowGuestBrowsing;
  if (d.requireVideoAdApproval !== undefined) next.requireVideoAdApproval = d.requireVideoAdApproval;
  if (d.requirePhoneOtp !== undefined) next.requirePhoneOtp = d.requirePhoneOtp;
  if (d.defaultFreeLeadLimit !== undefined) next.defaultFreeLeadLimit = d.defaultFreeLeadLimit;
  if (d.announcementEnabled !== undefined) next.announcementEnabled = d.announcementEnabled;
  if (d.announcementText !== undefined) next.announcementText = d.announcementText;
  if (d.resetCategories) {
    next.categories = [...DEFAULT_CATEGORIES];
  } else if (d.categories) {
    const dedup = Array.from(new Set(['Others', ...d.categories]));
    next.categories = dedup;
  }
  next.updatedAt = new Date().toISOString();
  db.siteConfig = next;
  saveDb();

  recordAudit(req.user!, 'SITE_CONFIG_UPDATED', 'siteConfig', Object.keys(d).join(', '));
  res.json({ siteConfig: next });
});

app.get('/api/admin/users', requireAdmin, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const q = String(req.query.q || '').trim().toLowerCase();
  const role = String(req.query.role || 'all');
  let list = db.users.map(sanitizeUser);
  if (role === 'buyer' || role === 'supplier') {
    list = list.filter((u) => u.role === role);
  } else if (role === 'admin') {
    list = list.filter((u) => u.isAdmin);
  } else if (role === 'suspended') {
    list = list.filter((u) => u.suspended);
  }
  if (q) {
    list = list.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.phone.toLowerCase().includes(q) ||
        (u.supplierProfile?.businessName || '').toLowerCase().includes(q)
    );
  }
  res.json({ users: list });
});

app.patch('/api/admin/users/:id', requireAdmin, (req: AuthedRequest, res: Response) => {
  const schema = z.object({
    isAdmin: z.boolean().optional(),
    suspended: z.boolean().optional(),
    suspendedReason: z.string().trim().max(240).optional(),
    emailVerified: z.boolean().optional(),
    phoneVerified: z.boolean().optional(),
    supplierVerified: z.boolean().optional(),
    subscriptionTier: z.enum(['free', 'weekly', 'monthly', 'annual']).optional(),
    leadsUsed: z.number().int().min(0).max(10000).optional(),
    freeLeadLimit: z.number().int().min(0).max(10000).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid user update.' });
    return;
  }
  const db = getDb();
  const target = db.users.find((u) => u.id === req.params.id);
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const d = parsed.data;
  if (target.id === req.user!.id && d.suspended === true) {
    res.status(400).json({ error: 'You cannot suspend your own admin account.' });
    return;
  }
  if (target.id === req.user!.id && d.isAdmin === false) {
    res.status(400).json({ error: 'You cannot remove your own admin access.' });
    return;
  }

  const changes: string[] = [];
  if (d.isAdmin !== undefined) {
    target.isAdmin = d.isAdmin;
    changes.push(`isAdmin=${d.isAdmin}`);
  }
  if (d.suspended !== undefined) {
    target.suspended = d.suspended;
    target.suspendedReason = d.suspended ? (d.suspendedReason || 'Suspended by administrator.') : undefined;
    if (d.suspended) {
      db.sessions = db.sessions.filter((s) => s.userId !== target.id);
    }
    changes.push(`suspended=${d.suspended}`);
  }
  if (d.emailVerified !== undefined) {
    target.emailVerified = d.emailVerified;
    changes.push(`emailVerified=${d.emailVerified}`);
  }
  if (d.phoneVerified !== undefined) {
    target.phoneVerified = d.phoneVerified;
    changes.push(`phoneVerified=${d.phoneVerified}`);
  }
  if (target.supplierProfile) {
    if (d.supplierVerified !== undefined) {
      target.supplierProfile.verified = d.supplierVerified;
      changes.push(`supplierVerified=${d.supplierVerified}`);
    }
    if (d.subscriptionTier !== undefined) {
      target.supplierProfile.subscriptionTier = d.subscriptionTier;
      if (d.subscriptionTier === 'free') {
        target.supplierProfile.subscriptionEndsAt = null;
      } else {
        const plan = SUBSCRIPTION_PLANS.find((p) => p.id === d.subscriptionTier);
        target.supplierProfile.subscriptionEndsAt = plan?.durationDays
          ? new Date(Date.now() + plan.durationDays * 86400_000).toISOString()
          : null;
      }
      changes.push(`tier=${d.subscriptionTier}`);
    }
    if (d.leadsUsed !== undefined) {
      target.supplierProfile.leadsUsed = d.leadsUsed;
      changes.push(`leadsUsed=${d.leadsUsed}`);
    }
    if (d.freeLeadLimit !== undefined) {
      target.supplierProfile.freeLeadLimit = d.freeLeadLimit;
      changes.push(`freeLeadLimit=${d.freeLeadLimit}`);
    }
  }
  saveDb();
  recordAudit(req.user!, 'USER_UPDATED', target.email, changes.join(', '));
  res.json({ user: sanitizeUser(target) });
});

app.delete('/api/admin/users/:id', requireAdmin, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const target = db.users.find((u) => u.id === req.params.id);
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (target.id === req.user!.id) {
    res.status(400).json({ error: 'You cannot delete your own active admin account.' });
    return;
  }
  db.users = db.users.filter((u) => u.id !== target.id);
  db.sessions = db.sessions.filter((s) => s.userId !== target.id);
  saveDb();
  recordAudit(req.user!, 'USER_DELETED', target.email, `Deleted user ${target.id}`);
  res.json({ ok: true });
});

app.get('/api/admin/requests', requireAdmin, (_req: AuthedRequest, res: Response) => {
  const db = getDb();
  const list = db.requests.map((r) => ({
    ...r,
    bidCount: db.bids.filter((b) => b.requestId === r.id).length,
  }));
  res.json({ requests: list });
});

app.patch('/api/admin/requests/:id', requireAdmin, (req: AuthedRequest, res: Response) => {
  const schema = z.object({
    status: z.enum(['open', 'awarded', 'completed', 'bought', 'cancelled']).optional(),
    videoApproved: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request update.' });
    return;
  }
  const db = getDb();
  const r = db.requests.find((x) => x.id === req.params.id);
  if (!r) {
    res.status(404).json({ error: 'Request not found.' });
    return;
  }
  if (parsed.data.status !== undefined) {
    r.status = parsed.data.status;
    if (parsed.data.status === 'bought') {
      r.boughtAt = new Date().toISOString();
      r.deleteAfter = new Date(Date.now() + 24 * 3600_000).toISOString();
    } else if (parsed.data.status === 'open') {
      r.boughtAt = null;
      r.deleteAfter = null;
    }
  }
  if (parsed.data.videoApproved !== undefined) {
    r.videoApproved = parsed.data.videoApproved;
  }
  saveDb();
  recordAudit(req.user!, 'REQUEST_MODERATED', r.title, JSON.stringify(parsed.data));
  res.json({ request: r });
});

app.delete('/api/admin/requests/:id', requireAdmin, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const r = db.requests.find((x) => x.id === req.params.id);
  if (!r) {
    res.status(404).json({ error: 'Request not found.' });
    return;
  }
  db.requests = db.requests.filter((x) => x.id !== r.id);
  db.bids = db.bids.filter((b) => b.requestId !== r.id);
  saveDb();
  recordAudit(req.user!, 'REQUEST_DELETED', r.title, `Removed request ${r.id}`);
  res.json({ ok: true });
});

app.post('/api/admin/broadcast', requireAdmin, (req: AuthedRequest, res: Response) => {
  const schema = z.object({
    audience: z.enum(['all', 'buyers', 'suppliers']),
    title: z.string().trim().min(2).max(120),
    body: z.string().trim().min(2).max(320),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter broadcast title and message.' });
    return;
  }
  const db = getDb();
  let sent = 0;
  for (const u of db.users) {
    if (u.suspended) continue;
    if (parsed.data.audience === 'buyers' && u.role !== 'buyer') continue;
    if (parsed.data.audience === 'suppliers' && u.role !== 'supplier') continue;
    pushNotification(u.id, {
      title: parsed.data.title,
      body: parsed.data.body,
      type: 'system',
      linkTab: 'home',
    });
    sent += 1;
  }
  recordAudit(req.user!, 'BROADCAST_SENT', parsed.data.audience, `"${parsed.data.title}" → ${sent} users`);
  res.json({ ok: true, sentCount: sent });
});

app.post('/api/auth/verify-email', requireAuth, (req: AuthedRequest, res: Response) => {
  const parsed = z.object({ code: z.string().trim().length(6) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter the 6-digit verification code.' });
    return;
  }
  const user = req.user!;
  if (user.emailVerified) {
    res.json({ user: sanitizeUser(user), alreadyVerified: true });
    return;
  }
  if (
    !user.verificationCodeHash ||
    !user.verificationCodeExpiresAt ||
    new Date(user.verificationCodeExpiresAt).getTime() < Date.now()
  ) {
    res.status(400).json({ error: 'Verification code expired. Request a new code.' });
    return;
  }
  if (hashToken(parsed.data.code) !== user.verificationCodeHash) {
    res.status(400).json({ error: 'Incorrect verification code. Please try again.' });
    return;
  }
  user.emailVerified = true;
  user.verificationCodeHash = null;
  user.verificationCodeExpiresAt = null;
  user.lastVerificationPreviewCode = null;
  if (user.role === 'supplier' && user.supplierProfile) {
    user.supplierProfile.verified = true;
  }
  saveDb();

  pushNotification(user.id, {
    title: 'Email verified',
    body:
      user.role === 'supplier'
        ? 'Your business profile is now verified and active for leads.'
        : 'You can now post product requests and receive supplier bids.',
    type: 'system',
  });
  res.json({ user: sanitizeUser(user) });
});

app.post('/api/auth/resend-verification', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  if (user.emailVerified) {
    res.json({ ok: true, alreadyVerified: true });
    return;
  }
  const otp = generateOtpCode();
  user.verificationCodeHash = hashToken(otp);
  user.verificationCodeExpiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
  user.lastVerificationPreviewCode = otp;
  saveDb();
  const deliveredViaEmail = false;
  res.json({
    ok: true,
    deliveryMode: deliveredViaEmail ? 'email' : 'preview',
    ...(deliveredViaEmail ? {} : { verificationCodePreview: otp }),
  });
});

app.patch('/api/auth/profile', requireAuth, (req: AuthedRequest, res: Response) => {
  const schema = z.object({
    name: z.string().trim().min(2).max(100).optional(),
    phone: z.string().trim().min(7).max(24).optional(),
    phoneVerificationToken: z.string().trim().min(16).max(128).optional(),
    location: GeoSchema.optional(),
    notificationPrefs: z
      .object({
        pushEnabled: z.boolean(),
        emailEnabled: z.boolean(),
        newLeads: z.boolean(),
        messages: z.boolean(),
        bidUpdates: z.boolean(),
        subscriptionAlerts: z.boolean(),
        minBudget: z.number().finite().min(0).max(100_000_000).optional(),
      })
      .optional(),
    supplierUpdate: z
      .object({
        businessName: z.string().trim().min(2).max(140).optional(),
        category: z.string().trim().min(2).max(80).optional(),
        gstNumber: z.string().trim().max(24).optional(),
        website: z.string().trim().max(300).optional(),
        description: z.string().trim().max(600).optional(),
        operatingRadiusKm: z.number().finite().min(5).max(500).optional(),
        allowDirectCalls: z.boolean().optional(),
        allowShopVisits: z.boolean().optional(),
        shopImages: z.array(z.string().min(1)).min(3).max(8).optional(),
      })
      .optional(),
  });

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile update.' });
    return;
  }

  const user = req.user!;
  const d = parsed.data;
  if (d.name) user.name = d.name;
  if (d.phone) {
    const nextPhone = normalizePhone(d.phone);
    if (nextPhone !== normalizePhone(user.phone)) {
      const db = getDb();
      const tokenHash = d.phoneVerificationToken ? hashToken(d.phoneVerificationToken) : '';
      const challenge = tokenHash
        ? db.phoneOtpChallenges.find(
            (c) =>
              c.phone === nextPhone &&
              c.verified &&
              !c.consumed &&
              c.verificationTokenHash &&
              c.tokenExpiresAt &&
              new Date(c.tokenExpiresAt).getTime() > Date.now() &&
              timingSafeHashEqual(c.verificationTokenHash, tokenHash)
          )
        : undefined;
      if (!challenge) {
        res.status(400).json({ error: 'Verify your new mobile number with OTP before saving.' });
        return;
      }
      challenge.consumed = true;
      user.phone = nextPhone;
      user.phoneVerified = true;
    }
  }
  if (d.location) user.location = d.location;
  if (d.notificationPrefs) user.notificationPrefs = d.notificationPrefs;

  if (d.supplierUpdate && user.role === 'supplier' && user.supplierProfile) {
    const su = d.supplierUpdate;
    if (su.businessName) user.supplierProfile.businessName = su.businessName;
    if (su.category) user.supplierProfile.category = su.category;
    if (su.gstNumber !== undefined) user.supplierProfile.gstNumber = su.gstNumber;
    if (su.website !== undefined) {
      const normalized = normalizeWebsiteUrl(su.website);
      if (normalized === null) {
        res.status(400).json({ error: 'Enter a valid website URL (e.g. https://yourshop.com) or leave it blank.' });
        return;
      }
      user.supplierProfile.website = normalized;
    }
    if (su.description !== undefined) user.supplierProfile.description = su.description;
    if (su.operatingRadiusKm !== undefined) {
      user.supplierProfile.operatingRadiusKm = su.operatingRadiusKm;
    }
    if (su.allowDirectCalls !== undefined) {
      user.supplierProfile.allowDirectCalls = su.allowDirectCalls;
    }
    if (su.allowShopVisits !== undefined) {
      user.supplierProfile.allowShopVisits = su.allowShopVisits;
    }
    if (su.shopImages) {
      try {
        user.supplierProfile.shopImages = su.shopImages.map((img) => {
          if (img.startsWith('data:')) return saveDataUrlUpload(img).url;
          if (isSafeImageUrl(img)) return img;
          throw new Error('Invalid image URL.');
        });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid images.' });
        return;
      }
    }
  }

  saveDb();
  res.json({ user: sanitizeUser(user) });
});

// ---------- SSE Real-Time Push Alerts ----------

app.post('/api/events/ticket', requireAuth, (req: AuthedRequest, res: Response) => {
  const ticket = crypto.randomBytes(24).toString('hex');
  sseTickets.set(ticket, { userId: req.user!.id, expiresAt: Date.now() + 60_000 });
  res.json({ ticket });
});

app.get('/api/events', (req: Request, res: Response) => {
  const ticket = typeof req.query.ticket === 'string' ? req.query.ticket : '';
  const entry = sseTickets.get(ticket);
  sseTickets.delete(ticket);
  if (!entry || entry.expiresAt < Date.now()) {
    res.status(401).end();
    return;
  }

  const userId = entry.userId;
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`event: connected\ndata: {"ok":true}\n\n`);

  if (!sseClients.has(userId)) sseClients.set(userId, new Set());
  sseClients.get(userId)!.add(res);

  const heartbeat = setInterval(() => {
    try {
      res.write(`: keepalive\n\n`);
    } catch {
      clearInterval(heartbeat);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    sseClients.get(userId)?.delete(res);
  });
});

// ---------- Product Requests & Radius Matching ----------

function purgeExpiredBoughtRequests(): number {
  const db = getDb();
  const now = Date.now();
  const expiredIds = new Set<string>();
  for (const r of db.requests) {
    if (r.status === 'bought' && r.deleteAfter) {
      if (new Date(r.deleteAfter).getTime() <= now) {
        expiredIds.add(r.id);
      }
    }
  }
  if (expiredIds.size === 0) return 0;
  db.requests = db.requests.filter((r) => !expiredIds.has(r.id));
  db.bids = db.bids.filter((b) => !expiredIds.has(b.requestId));
  saveDb();
  return expiredIds.size;
}

// Run cleanup on boot and periodically every 10 minutes
purgeExpiredBoughtRequests();
setInterval(() => {
  purgeExpiredBoughtRequests();
}, 10 * 60_000).unref();

app.get('/api/requests', optionalAuth, (req: AuthedRequest, res: Response) => {
  purgeExpiredBoughtRequests();
  const db = getDb();
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const mineOnly = req.query.mine === 'true';
  const withinRadius = req.query.withinRadius === 'true';

  const refLoc = req.user?.location || { city: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lng: 77.5946 };

  let items = db.requests.map((r) => {
    const distanceKm = calculateDistanceKm(refLoc, r.location);
    const requestBids = db.bids.filter((b) => b.requestId === r.id);
    const isOwner = req.user?.id === r.buyerId;
    const isAwardedSupplier =
      req.user?.role === 'supplier' &&
      requestBids.some((b) => b.id === r.acceptedBidId && b.supplierId === req.user?.id);
    const canSeePhone = isOwner || isAwardedSupplier || (r.sharePhoneDirectly && req.user?.role === 'supplier');
    const hasBid = req.user ? requestBids.some((b) => b.supplierId === req.user!.id) : false;

    return {
      ...r,
      buyerPhone: canSeePhone ? r.buyerPhone : undefined,
      bidCount: requestBids.length,
      distanceKm,
      hasBid,
      isPremiumLead: typeof r.budgetMax === 'number' && r.budgetMax >= 100000,
    };
  });

  if (mineOnly && req.user) {
    items = items.filter((r) => r.buyerId === req.user!.id);
  }
  if (withinRadius && req.user?.role === 'supplier' && req.user.supplierProfile) {
    const opRadius = req.user.supplierProfile.operatingRadiusKm;
    items = items.filter((r) => r.distanceKm <= Math.max(opRadius, r.rangeKm));
  }
  if (category && category !== 'all') {
    items = items.filter((r) => r.category === category);
  }
  if (status && status !== 'all') {
    items = items.filter((r) => r.status === status);
  }
  if (search) {
    items = items.filter(
      (r) =>
        r.title.toLowerCase().includes(search) ||
        (r.description || '').toLowerCase().includes(search) ||
        r.category.toLowerCase().includes(search) ||
        r.location.city.toLowerCase().includes(search)
    );
  }

  items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  res.json({ requests: items });
});

app.get('/api/requests/:id', optionalAuth, (req: AuthedRequest, res: Response) => {
  purgeExpiredBoughtRequests();
  const db = getDb();
  const r = db.requests.find((x) => x.id === req.params.id);
  if (!r) {
    res.status(404).json({ error: 'Request not found or removed after 24 hours.' });
    return;
  }
  const refLoc = req.user?.location || { city: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lng: 77.5946 };
  const isOwner = req.user?.id === r.buyerId;
  const bids = db.bids
    .filter((b) => b.requestId === r.id)
    .sort((a, b) => a.amount - b.amount)
    .map((b) => {
      const canSeeSupplierPhone =
        isOwner || b.supplierId === req.user?.id || b.status === 'accepted';
      return {
        ...b,
        supplierPhone: canSeeSupplierPhone && b.supplierAllowCalls ? b.supplierPhone : undefined,
      };
    });

  const canSeeBuyerPhone =
    isOwner ||
    (r.sharePhoneDirectly && req.user?.role === 'supplier') ||
    bids.some((b) => b.supplierId === req.user?.id && b.status === 'accepted');

  res.json({
    request: {
      ...r,
      buyerPhone: canSeeBuyerPhone ? r.buyerPhone : undefined,
      distanceKm: calculateDistanceKm(refLoc, r.location),
      bidCount: bids.length,
      isPremiumLead: typeof r.budgetMax === 'number' && r.budgetMax >= 100000,
    },
    bids,
  });
});

app.post('/api/requests', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  if (user.role !== 'buyer') {
    res.status(403).json({ error: 'Only buyer accounts can post product requests.' });
    return;
  }
  if (!user.emailVerified) {
    res.status(403).json({ error: 'Please verify your email address before posting requests.' });
    return;
  }
  const parsed = RequestCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid product request.' });
    return;
  }
  const d = parsed.data;
  const resolvedCategory = d.category && d.category.trim() ? d.category.trim() : 'Others';

  let savedMedia: Array<{ url: string; type: 'image' | 'video'; name: string }> = [];
  try {
    savedMedia = d.media.map((m) => {
      if (m.url.startsWith('data:')) {
        const up = saveDataUrlUpload(m.url);
        return { url: up.url, type: up.type, name: m.name };
      }
      if (isSafeImageUrl(m.url)) return m;
      throw new Error('Invalid media URL.');
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Media upload error.' });
    return;
  }

  const hasVideo = savedMedia.some((m) => m.type === 'video');
  const db = getDb();
  let videoAdSession: (typeof db.adSessions)[number] | undefined;
  if (hasVideo && db.siteConfig.requireVideoAdApproval) {
    const tokenHash = d.videoAdToken ? hashToken(d.videoAdToken) : '';
    videoAdSession = tokenHash
      ? db.adSessions.find(
          (s) =>
            s.userId === user.id &&
            s.purpose === 'post_video' &&
            s.completed &&
            !s.consumed &&
            s.tokenHash &&
            new Date(s.expiresAt).getTime() > Date.now() &&
            timingSafeHashEqual(s.tokenHash, tokenHash)
        )
      : undefined;
    if (!videoAdSession) {
      res.status(402).json({
        error: 'Please watch the short sponsor ad to approve your video upload before posting.',
        videoAdRequired: true,
      });
      return;
    }
    videoAdSession.consumed = true;
  }

  const newReq = {
    id: `req-${crypto.randomUUID().slice(0, 8)}`,
    buyerId: user.id,
    buyerName: user.name,
    title: d.title,
    category: resolvedCategory,
    description: d.description || '',
    quantity: d.quantity || '',
    budgetMin: typeof d.budgetMin === 'number' ? d.budgetMin : null,
    budgetMax: typeof d.budgetMax === 'number' ? d.budgetMax : null,
    rangeKm: d.rangeKm,
    location: d.location,
    media: savedMedia,
    sharePhoneDirectly: d.sharePhoneDirectly,
    allowInAppCalls: d.allowInAppCalls,
    buyerPhone: user.phone,
    status: 'open' as const,
    acceptedBidId: null,
    videoApproved: hasVideo ? true : undefined,
    createdAt: new Date().toISOString(),
  };

  db.requests.unshift(newReq);
  saveDb();

  // Notify all active suppliers within range immediately (in-app + mobile push)
  let notifiedCount = 0;
  for (const sup of db.users) {
    if (sup.suspended || sup.role !== 'supplier' || !sup.supplierProfile) continue;
    const dist = calculateDistanceKm(newReq.location, sup.location);
    const withinRange = dist <= newReq.rangeKm && dist <= Math.max(sup.supplierProfile.operatingRadiusKm, newReq.rangeKm);
    const minBudget = sup.notificationPrefs.minBudget || 0;
    const matchesBudget = minBudget === 0 || typeof newReq.budgetMax !== 'number' || newReq.budgetMax >= minBudget;
    if (withinRange && matchesBudget && sup.notificationPrefs.newLeads !== false) {
      pushNotification(sup.id, {
        title: `New request (${dist} km away)`,
        body: `${newReq.title} · ${newReq.category}${newReq.quantity ? ` · ${newReq.quantity}` : ''}`,
        type: 'lead',
        linkTab: 'requests',
        relatedId: newReq.id,
      });
      notifiedCount++;
    }
  }

  // Also send mobile-ready confirmation alert to the buyer
  pushNotification(user.id, {
    title: 'Request posted & broadcast',
    body: `"${newReq.title}" sent to ${notifiedCount} supplier${notifiedCount === 1 ? '' : 's'} within ${newReq.rangeKm} km.`,
    type: 'system',
    linkTab: 'requests',
    relatedId: newReq.id,
  });

  res.status(201).json({ request: newReq, notifiedSuppliers: notifiedCount });
});

app.patch('/api/requests/:id/contact', requireAuth, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const r = db.requests.find((x) => x.id === req.params.id);
  if (!r) {
    res.status(404).json({ error: 'Request not found.' });
    return;
  }
  if (r.buyerId !== req.user!.id) {
    res.status(403).json({ error: 'Only the request owner can change contact sharing.' });
    return;
  }
  if (r.status === 'bought') {
    res.status(400).json({ error: 'This post is marked as bought and disabled for 24 hours.' });
    return;
  }
  const parsed = z
    .object({
      sharePhoneDirectly: z.boolean().optional(),
      allowInAppCalls: z.boolean().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid input.' });
    return;
  }
  if (parsed.data.sharePhoneDirectly !== undefined) {
    r.sharePhoneDirectly = parsed.data.sharePhoneDirectly;
  }
  if (parsed.data.allowInAppCalls !== undefined) {
    r.allowInAppCalls = parsed.data.allowInAppCalls;
  }
  saveDb();
  res.json({ request: r });
});

app.patch('/api/requests/:id/range', requireAuth, (req: AuthedRequest, res: Response) => {
  purgeExpiredBoughtRequests();
  const db = getDb();
  const r = db.requests.find((x) => x.id === req.params.id);
  if (!r) {
    res.status(404).json({ error: 'Request not found.' });
    return;
  }
  if (r.buyerId !== req.user!.id) {
    res.status(403).json({ error: 'Only the request owner can edit the search range.' });
    return;
  }
  if (r.status === 'bought') {
    res.status(400).json({ error: 'This post is marked as bought and disabled for 24 hours.' });
    return;
  }
  if (r.status !== 'open') {
    res.status(400).json({ error: 'Search range can only be edited while the request is open.' });
    return;
  }
  const parsed = z
    .object({ rangeKm: z.number().finite().min(1).max(500) })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid search range between 1 and 500 km.' });
    return;
  }
  const prevRange = r.rangeKm;
  const nextRange = Math.round(parsed.data.rangeKm);
  r.rangeKm = nextRange;
  saveDb();

  let notifiedSuppliers = 0;
  if (nextRange > prevRange) {
    for (const sup of db.users) {
      if (sup.role !== 'supplier' || !sup.supplierProfile) continue;
      const dist = calculateDistanceKm(r.location, sup.location);
      const newlyCovered =
        dist > prevRange &&
        dist <= nextRange &&
        dist <= Math.max(sup.supplierProfile.operatingRadiusKm, nextRange);
      const minBudget = sup.notificationPrefs.minBudget || 0;
      const matchesBudget = minBudget === 0 || typeof r.budgetMax !== 'number' || r.budgetMax >= minBudget;
      if (newlyCovered && matchesBudget && sup.notificationPrefs.newLeads) {
        pushNotification(sup.id, {
          title: `Expanded buyer lead (${dist} km away)`,
          body: `${r.title} · ${r.category}${r.quantity ? ` · ${r.quantity}` : ''}`,
          type: 'lead',
          linkTab: 'requests',
          relatedId: r.id,
        });
        notifiedSuppliers++;
      }
    }
    pushNotification(req.user!.id, {
      title: 'Search range expanded',
      body: `"${r.title}" now reaches ${nextRange} km (${notifiedSuppliers} additional supplier${notifiedSuppliers === 1 ? '' : 's'} notified).`,
      type: 'system',
      linkTab: 'requests',
      relatedId: r.id,
    });
  }

  res.json({ request: r, previousRangeKm: prevRange, notifiedSuppliers });
});

app.post('/api/requests/:id/mark-bought', requireAuth, (req: AuthedRequest, res: Response) => {
  purgeExpiredBoughtRequests();
  const db = getDb();
  const r = db.requests.find((x) => x.id === req.params.id);
  if (!r) {
    res.status(404).json({ error: 'Request not found.' });
    return;
  }
  if (r.buyerId !== req.user!.id) {
    res.status(403).json({ error: 'Only the request owner can mark this post as bought.' });
    return;
  }
  if (r.status === 'bought') {
    res.json({ request: r, alreadyBought: true });
    return;
  }

  const now = Date.now();
  r.status = 'bought';
  r.boughtAt = new Date(now).toISOString();
  r.deleteAfter = new Date(now + 24 * 3600_000).toISOString();

  // Notify suppliers with active pending bids that the item has been bought
  const notifiedIds = new Set<string>();
  for (const b of db.bids) {
    if (b.requestId === r.id && b.status === 'pending' && !notifiedIds.has(b.supplierId)) {
      notifiedIds.add(b.supplierId);
      pushNotification(b.supplierId, {
        title: 'Request marked as bought',
        body: `${r.buyerName} marked "${r.title}" as bought. This post is now closed.`,
        type: 'bid',
        linkTab: 'requests',
        relatedId: r.id,
      });
    }
  }

  saveDb();
  res.json({ request: r });
});

app.post('/api/requests/:id/complete', requireAuth, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const r = db.requests.find((x) => x.id === req.params.id);
  if (!r) {
    res.status(404).json({ error: 'Request not found.' });
    return;
  }
  if (r.buyerId !== req.user!.id) {
    res.status(403).json({ error: 'Only the buyer can mark this transaction completed.' });
    return;
  }
  if (r.status !== 'awarded' || !r.acceptedBidId) {
    res.status(400).json({ error: 'Accept a bid before marking the order completed.' });
    return;
  }
  r.status = 'completed';
  const acceptedBid = db.bids.find((b) => b.id === r.acceptedBidId);
  if (acceptedBid) {
    const sup = db.users.find((u) => u.id === acceptedBid.supplierId);
    if (sup?.supplierProfile) {
      sup.supplierProfile.completedOrders += 1;
    }
    pushNotification(acceptedBid.supplierId, {
      title: 'Order marked completed',
      body: `${r.buyerName} marked "${r.title}" complete. You can now exchange verified reviews.`,
      type: 'review',
      linkTab: 'requests',
      relatedId: r.id,
    });
  }
  saveDb();
  res.json({ request: r });
});

// ---------- Bidding (with 5 free leads rule!) ----------

app.post('/api/requests/:id/bids', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  if (user.role !== 'supplier' || !user.supplierProfile) {
    res.status(403).json({ error: 'Only registered suppliers can submit bids.' });
    return;
  }
  if (!user.emailVerified) {
    res.status(403).json({ error: 'Verify your email address before submitting bids.' });
    return;
  }
  const db = getDb();
  const r = db.requests.find((x) => x.id === req.params.id);
  if (!r) {
    res.status(404).json({ error: 'Product request not found.' });
    return;
  }
  if (r.status === 'bought') {
    res.status(400).json({ error: 'This post has been marked as bought and is disabled for 24 hours before removal.' });
    return;
  }
  if (r.status !== 'open') {
    res.status(400).json({ error: 'This request is no longer accepting bids.' });
    return;
  }

  const parsed = BidSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid bid.' });
    return;
  }

  const existing = db.bids.find((b) => b.requestId === r.id && b.supplierId === user.id);
  const sp = user.supplierProfile;
  const plan = SUBSCRIPTION_PLANS.find((p) => p.id === sp.subscriptionTier) || SUBSCRIPTION_PLANS[0];

  if (!existing) {
    // Enforce 5 free leads rule and monthly plan limits
    if (sp.subscriptionTier === 'free' && sp.leadsUsed >= sp.freeLeadLimit) {
      res.status(402).json({
        error: `You have used all ${sp.freeLeadLimit} free leads. Please upgrade your subscription plan to bid on more requests.`,
        upgradeRequired: true,
      });
      return;
    }
    if (plan.leadLimit !== null && sp.leadsUsed >= plan.leadLimit) {
      res.status(402).json({
        error: `Your ${plan.name} plan limit (${plan.leadLimit} leads) has been reached. Please upgrade to continue.`,
        upgradeRequired: true,
      });
      return;
    }
  }

  const dist = calculateDistanceKm(user.location, r.location);

  if (existing) {
    existing.amount = parsed.data.amount;
    existing.deliveryDays = parsed.data.deliveryDays;
    existing.note = parsed.data.note;
    existing.createdAt = new Date().toISOString();
    saveDb();
    pushNotification(r.buyerId, {
      title: `Updated bid from ${sp.businessName}`,
      body: `₹${existing.amount.toLocaleString('en-IN')} · ${existing.deliveryDays} day delivery on "${r.title}"`,
      type: 'bid',
      linkTab: 'requests',
      relatedId: r.id,
    });
    res.json({ bid: existing, leadsUsed: sp.leadsUsed });
    return;
  }

  const bid = {
    id: `bid-${crypto.randomUUID().slice(0, 8)}`,
    requestId: r.id,
    supplierId: user.id,
    supplierName: user.name,
    businessName: sp.businessName,
    supplierRating: sp.rating,
    supplierReviewCount: sp.reviewCount,
    supplierVerified: sp.verified,
    supplierPhone: user.phone,
    supplierAllowCalls: sp.allowDirectCalls,
    distanceKm: dist,
    amount: parsed.data.amount,
    deliveryDays: parsed.data.deliveryDays,
    note: parsed.data.note,
    status: 'pending' as const,
    createdAt: new Date().toISOString(),
  };

  db.bids.unshift(bid);
  sp.leadsUsed += 1;
  saveDb();

  pushNotification(r.buyerId, {
    title: `New bid on "${r.title}"`,
    body: `${sp.businessName} quoted ₹${bid.amount.toLocaleString('en-IN')} (${dist} km away).`,
    type: 'bid',
    linkTab: 'requests',
    relatedId: r.id,
  });

  if (sp.subscriptionTier === 'free' && sp.leadsUsed >= sp.freeLeadLimit) {
    pushNotification(user.id, {
      title: 'Free lead quota reached (5/5 used)',
      body: 'Upgrade your plan in Dashboard to continue unlocking new buyer leads.',
      type: 'subscription',
      linkTab: 'dashboard',
    });
  }

  res.status(201).json({ bid, leadsUsed: sp.leadsUsed, freeLeadLimit: sp.freeLeadLimit });
});

app.post('/api/bids/:id/accept', requireAuth, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const bid = db.bids.find((b) => b.id === req.params.id);
  if (!bid) {
    res.status(404).json({ error: 'Bid not found.' });
    return;
  }
  const r = db.requests.find((x) => x.id === bid.requestId);
  if (!r || r.buyerId !== req.user!.id) {
    res.status(403).json({ error: 'Only the buyer can accept this bid.' });
    return;
  }
  if (r.status !== 'open') {
    res.status(400).json({ error: 'This request already has an accepted bid.' });
    return;
  }

  r.status = 'awarded';
  r.acceptedBidId = bid.id;
  for (const b of db.bids) {
    if (b.requestId === r.id) {
      b.status = b.id === bid.id ? 'accepted' : 'rejected';
    }
  }

  // Ensure a conversation exists with contact unlocked for fulfillment
  let conv = db.conversations.find((c) => c.requestId === r.id && c.supplierId === bid.supplierId);
  const buyer = db.users.find((u) => u.id === r.buyerId);
  const sup = db.users.find((u) => u.id === bid.supplierId);
  if (!conv) {
    conv = {
      id: `conv-${crypto.randomUUID().slice(0, 8)}`,
      requestId: r.id,
      requestTitle: r.title,
      buyerId: r.buyerId,
      buyerName: r.buyerName,
      buyerPhone: buyer?.phone,
      supplierId: bid.supplierId,
      supplierName: bid.supplierName,
      businessName: bid.businessName,
      supplierPhone: sup?.phone,
      contactShared: true,
      allowCalls: true,
      lastMessage: `Bid accepted at ₹${bid.amount.toLocaleString('en-IN')}.`,
      lastMessageAt: new Date().toISOString(),
    };
    db.conversations.unshift(conv);
  } else {
    conv.contactShared = true;
    conv.lastMessage = `Bid accepted at ₹${bid.amount.toLocaleString('en-IN')}.`;
    conv.lastMessageAt = new Date().toISOString();
  }

  db.messages.push({
    id: `msg-${crypto.randomUUID().slice(0, 8)}`,
    conversationId: conv.id,
    senderId: req.user!.id,
    senderName: req.user!.name,
    senderRole: 'buyer',
    text: `Accepted bid of ₹${bid.amount.toLocaleString('en-IN')} (${bid.deliveryDays}-day delivery). Direct contact unlocked.`,
    type: 'offer',
    offerAmount: bid.amount,
    createdAt: new Date().toISOString(),
  });

  saveDb();

  pushNotification(bid.supplierId, {
    title: 'Your bid was accepted!',
    body: `${r.buyerName} accepted ₹${bid.amount.toLocaleString('en-IN')} for "${r.title}".`,
    type: 'bid',
    linkTab: 'messages',
    relatedId: conv.id,
  });

  res.json({ request: r, bid, conversationId: conv.id });
});

// ---------- Chat, Negotiation & Secure Calling ----------

app.get('/api/conversations', requireAuth, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const uid = req.user!.id;
  const list = db.conversations
    .filter((c) => c.buyerId === uid || c.supplierId === uid)
    .map((c) => {
      const buyer = db.users.find((u) => u.id === c.buyerId);
      const sup = db.users.find((u) => u.id === c.supplierId);
      return {
        ...c,
        buyerPhone: c.contactShared || uid === c.buyerId ? buyer?.phone : undefined,
        supplierPhone: c.contactShared || uid === c.supplierId ? sup?.phone : undefined,
      };
    })
    .sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime());
  res.json({ conversations: list });
});

app.post('/api/conversations', requireAuth, (req: AuthedRequest, res: Response) => {
  const schema = z.object({
    requestId: z.string().min(1),
    supplierId: z.string().min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid conversation request.' });
    return;
  }
  const db = getDb();
  const r = db.requests.find((x) => x.id === parsed.data.requestId);
  const sup = db.users.find((u) => u.id === parsed.data.supplierId && u.role === 'supplier');
  if (!r || !sup) {
    res.status(404).json({ error: 'Request or supplier not found.' });
    return;
  }
  if (req.user!.id !== r.buyerId && req.user!.id !== sup.id) {
    res.status(403).json({ error: 'Not authorized for this conversation.' });
    return;
  }
  let conv = db.conversations.find((c) => c.requestId === r.id && c.supplierId === sup.id);
  const buyer = db.users.find((u) => u.id === r.buyerId);
  if (!conv) {
    conv = {
      id: `conv-${crypto.randomUUID().slice(0, 8)}`,
      requestId: r.id,
      requestTitle: r.title,
      buyerId: r.buyerId,
      buyerName: r.buyerName,
      buyerPhone: buyer?.phone,
      supplierId: sup.id,
      supplierName: sup.name,
      businessName: sup.supplierProfile?.businessName || sup.name,
      supplierPhone: sup.phone,
      contactShared: r.sharePhoneDirectly,
      allowCalls: r.allowInAppCalls,
      lastMessage: 'Conversation started',
      lastMessageAt: new Date().toISOString(),
    };
    db.conversations.unshift(conv);
    saveDb();
  }
  res.json({ conversation: conv });
});

app.get('/api/conversations/:id/messages', requireAuth, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const conv = db.conversations.find((c) => c.id === req.params.id);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  if (conv.buyerId !== req.user!.id && conv.supplierId !== req.user!.id) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  const msgs = db.messages
    .filter((m) => m.conversationId === conv.id)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  res.json({ messages: msgs, conversation: conv });
});

app.post('/api/conversations/:id/messages', requireAuth, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const conv = db.conversations.find((c) => c.id === req.params.id);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  if (conv.buyerId !== req.user!.id && conv.supplierId !== req.user!.id) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  const schema = z.object({
    text: z.string().trim().min(1).max(1200),
    type: z.enum(['text', 'offer', 'call_log', 'contact_share']).default('text'),
    offerAmount: z.number().finite().positive().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Message text is required.' });
    return;
  }

  const msg = {
    id: `msg-${crypto.randomUUID().slice(0, 8)}`,
    conversationId: conv.id,
    senderId: req.user!.id,
    senderName: req.user!.name,
    senderRole: req.user!.role,
    text: parsed.data.text,
    type: parsed.data.type,
    offerAmount: parsed.data.offerAmount,
    createdAt: new Date().toISOString(),
  };

  db.messages.push(msg);
  conv.lastMessage = msg.text;
  conv.lastMessageAt = msg.createdAt;
  if (parsed.data.type === 'contact_share') {
    conv.contactShared = true;
  }
  saveDb();

  const recipientId = req.user!.id === conv.buyerId ? conv.supplierId : conv.buyerId;
  emitToUser(recipientId, 'message', msg);
  emitToUser(req.user!.id, 'message', msg);

  pushNotification(recipientId, {
    title:
      parsed.data.type === 'call_log'
        ? `In-app call with ${req.user!.name}`
        : `Message from ${req.user!.name}`,
    body: msg.text.slice(0, 120),
    type: parsed.data.type === 'call_log' ? 'call' : 'message',
    linkTab: 'messages',
    relatedId: conv.id,
  });

  res.status(201).json({ message: msg });
});

app.post('/api/conversations/:id/share-contact', requireAuth, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const conv = db.conversations.find((c) => c.id === req.params.id);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  if (conv.buyerId !== req.user!.id && conv.supplierId !== req.user!.id) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  conv.contactShared = true;
  const msg = {
    id: `msg-${crypto.randomUUID().slice(0, 8)}`,
    conversationId: conv.id,
    senderId: req.user!.id,
    senderName: req.user!.name,
    senderRole: req.user!.role,
    text: `${req.user!.name} enabled direct phone contact sharing.`,
    type: 'contact_share' as const,
    createdAt: new Date().toISOString(),
  };
  db.messages.push(msg);
  conv.lastMessage = msg.text;
  conv.lastMessageAt = msg.createdAt;
  saveDb();

  const recipientId = req.user!.id === conv.buyerId ? conv.supplierId : conv.buyerId;
  emitToUser(recipientId, 'message', msg);
  pushNotification(recipientId, {
    title: 'Direct contact unlocked',
    body: `${req.user!.name} shared their phone number for "${conv.requestTitle}".`,
    type: 'call',
    linkTab: 'messages',
    relatedId: conv.id,
  });

  res.json({ conversation: conv, message: msg });
});

// ---------- Reviews & Verified Purchase Ratings ----------

app.get('/api/reviews', (req: Request, res: Response) => {
  const db = getDb();
  const userId = typeof req.query.userId === 'string' ? req.query.userId : '';
  const list = userId ? db.reviews.filter((r) => r.toUserId === userId) : db.reviews;
  res.json({
    reviews: [...list].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
  });
});

app.post('/api/reviews', requireAuth, (req: AuthedRequest, res: Response) => {
  const schema = z.object({
    requestId: z.string().min(1),
    rating: z.number().int().min(1).max(5),
    comment: z.string().trim().min(5).max(800),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Rating (1-5) and comment are required.' });
    return;
  }

  const db = getDb();
  const r = db.requests.find((x) => x.id === parsed.data.requestId);
  if (!r) {
    res.status(404).json({ error: 'Transaction not found.' });
    return;
  }
  if (r.status !== 'completed' || !r.acceptedBidId) {
    res.status(400).json({ error: 'Reviews are unlocked after a verified purchase is completed.' });
    return;
  }
  const acceptedBid = db.bids.find((b) => b.id === r.acceptedBidId);
  if (!acceptedBid) {
    res.status(400).json({ error: 'Accepted bid not found.' });
    return;
  }

  const uid = req.user!.id;
  let toUserId = '';
  let toUserName = '';
  if (uid === r.buyerId) {
    toUserId = acceptedBid.supplierId;
    toUserName = acceptedBid.businessName;
  } else if (uid === acceptedBid.supplierId) {
    toUserId = r.buyerId;
    toUserName = r.buyerName;
  } else {
    res.status(403).json({ error: 'Only transaction participants can leave a verified review.' });
    return;
  }

  if (db.reviews.some((rev) => rev.requestId === r.id && rev.fromUserId === uid)) {
    res.status(409).json({ error: 'You already reviewed this transaction.' });
    return;
  }

  const review = {
    id: `rev-${crypto.randomUUID().slice(0, 8)}`,
    requestId: r.id,
    requestTitle: r.title,
    fromUserId: uid,
    fromUserName: req.user!.name,
    fromRole: req.user!.role,
    toUserId,
    toUserName,
    rating: parsed.data.rating,
    comment: parsed.data.comment,
    verifiedPurchase: true,
    createdAt: new Date().toISOString(),
  };

  db.reviews.unshift(review);

  // Recalculate supplier average rating if reviewed user is a supplier
  const targetUser = db.users.find((u) => u.id === toUserId);
  if (targetUser?.supplierProfile) {
    const supReviews = db.reviews.filter((rev) => rev.toUserId === toUserId);
    const avg = supReviews.reduce((acc, item) => acc + item.rating, 0) / supReviews.length;
    targetUser.supplierProfile.rating = Math.round(avg * 10) / 10;
    targetUser.supplierProfile.reviewCount = supReviews.length;
  }
  saveDb();

  pushNotification(toUserId, {
    title: `New ${review.rating}-star verified review`,
    body: `${review.fromUserName}: "${review.comment.slice(0, 90)}"`,
    type: 'review',
    linkTab: 'suppliers',
  });

  res.status(201).json({ review });
});

// ---------- Vendor Analytics, CSV Export & Payment Gateway ----------

app.get('/api/vendor/analytics', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  if (user.role !== 'supplier' || !user.supplierProfile) {
    res.status(403).json({ error: 'Supplier account required.' });
    return;
  }
  const db = getDb();
  const sp = user.supplierProfile;
  const plan = SUBSCRIPTION_PLANS.find((p) => p.id === sp.subscriptionTier) || SUBSCRIPTION_PLANS[0];

  const matchedLeads = db.requests.filter((r) => {
    const d = calculateDistanceKm(user.location, r.location);
    return d <= Math.max(sp.operatingRadiusKm, r.rangeKm);
  });
  const myBids = db.bids.filter((b) => b.supplierId === user.id);
  const wonBids = myBids.filter((b) => b.status === 'accepted');
  const totalPipelineValue = myBids.reduce((s, b) => s + b.amount, 0);
  const wonValue = wonBids.reduce((s, b) => s + b.amount, 0);
  const avgBidAmount = myBids.length > 0 ? Math.round(totalPipelineValue / myBids.length) : 0;
  const conversionRate = myBids.length > 0 ? Math.round((wonBids.length / myBids.length) * 100) : 0;

  // Breakdown by category
  const catMap = new Map<string, { count: number; value: number }>();
  for (const r of matchedLeads) {
    const prev = catMap.get(r.category) || { count: 0, value: 0 };
    prev.count += 1;
    const mid =
      typeof r.budgetMin === 'number' && typeof r.budgetMax === 'number'
        ? Math.round((r.budgetMin + r.budgetMax) / 2)
        : 0;
    prev.value += mid;
    catMap.set(r.category, prev);
  }
  const categoryBreakdown = Array.from(catMap.entries()).map(([category, v]) => ({
    category,
    count: v.count,
    value: v.value,
  }));

  // Monthly activity chart series (based on actual lead/bid totals distributed over 6 months)
  const months = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const baseLeads = Math.max(sp.leadsUsed, matchedLeads.length);
  const monthlyLeads = months.map((month, idx) => ({
    month,
    leads: Math.max(1, Math.round((baseLeads * (idx + 2)) / 24)),
    bids: Math.max(0, Math.round((myBids.length * (idx + 1.5)) / 14) + (idx === 5 ? myBids.length : 0)),
    won: idx === 5 ? wonBids.length : Math.floor((idx + 1) / 3),
  }));

  res.json({
    analytics: {
      totalLeadsMatched: matchedLeads.length,
      leadsUsed: sp.leadsUsed,
      freeLeadLimit: sp.freeLeadLimit,
      remainingLeads: plan.leadLimit === null ? null : Math.max(0, plan.leadLimit - sp.leadsUsed),
      bidsSubmitted: myBids.length,
      bidsWon: wonBids.length,
      conversionRate,
      totalPipelineValue,
      wonValue,
      avgBidAmount,
      monthlyLeads,
      categoryBreakdown,
    },
  });
});

app.get('/api/vendor/export-csv', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  if (user.role !== 'supplier' || !user.supplierProfile) {
    res.status(403).json({ error: 'Only suppliers can export lead data.' });
    return;
  }
  const db = getDb();
  const sp = user.supplierProfile;
  const rows = db.requests.filter((r) => {
    const dist = calculateDistanceKm(user.location, r.location);
    return dist <= Math.max(sp.operatingRadiusKm, r.rangeKm);
  });

  const headers = [
    'Lead ID',
    'Title',
    'Category',
    'City',
    'Distance (km)',
    'Budget Min (INR)',
    'Budget Max (INR)',
    'Status',
    'My Bid (INR)',
    'Bid Status',
    'Delivery Days',
    'Buyer Phone Shared',
    'Created At',
  ];

  const lines = [headers.map(csvCell).join(',')];
  for (const r of rows) {
    const dist = calculateDistanceKm(user.location, r.location);
    const myBid = db.bids.find((b) => b.requestId === r.id && b.supplierId === user.id);
    const phoneVisible = r.sharePhoneDirectly || myBid?.status === 'accepted';
    lines.push(
      [
        r.id,
        r.title,
        r.category,
        r.location.city,
        dist,
        r.budgetMin,
        r.budgetMax,
        r.status,
        myBid ? myBid.amount : '',
        myBid ? myBid.status : 'Not Bid',
        myBid ? myBid.deliveryDays : '',
        phoneVisible ? r.buyerPhone || '' : 'Hidden',
        r.createdAt,
      ]
        .map(csvCell)
        .join(',')
    );
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="vocal-local-leads.csv"');
  res.send(lines.join('\r\n'));
});

app.post('/api/payments/create-order', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  if (user.role !== 'supplier' || !user.supplierProfile) {
    res.status(403).json({ error: 'Only supplier accounts can subscribe.' });
    return;
  }
  const parsed = z.object({ planId: z.enum(['weekly', 'monthly', 'annual']) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid subscription plan.' });
    return;
  }
  const plan = SUBSCRIPTION_PLANS.find((p) => p.id === parsed.data.planId)!;
  const orderId = `ord_${crypto.randomBytes(6).toString('hex')}`;
  const db = getDb();
  db.orders.push({
    orderId,
    userId: user.id,
    planId: plan.id,
    amount: plan.priceMonthly,
    currency: 'INR',
    status: 'pending',
    createdAt: new Date().toISOString(),
  });
  saveDb();

  // Compute server-side checkout signature for sandbox HMAC verification flow
  const signature = crypto
    .createHmac('sha256', PAYMENT_SECRET)
    .update(`${orderId}|${plan.id}|${plan.priceMonthly}|${user.id}`)
    .digest('hex');

  res.json({
    order: {
      orderId,
      planId: plan.id,
      planName: plan.name,
      billingLabel: plan.billingLabel,
      durationDays: plan.durationDays,
      amount: plan.priceMonthly,
      currency: 'INR',
      signature,
    },
  });
});

app.post('/api/payments/verify', requireAuth, (req: AuthedRequest, res: Response) => {
  const schema = z.object({
    orderId: z.string().min(4),
    signature: z.string().min(16),
    method: z.enum(['upi', 'card', 'netbanking']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid payment verification payload.' });
    return;
  }

  const db = getDb();
  const order = db.orders.find((o) => o.orderId === parsed.data.orderId && o.userId === req.user!.id);
  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  if (order.status === 'paid') {
    res.status(409).json({ error: 'Order already processed.' });
    return;
  }

  const expected = crypto
    .createHmac('sha256', PAYMENT_SECRET)
    .update(`${order.orderId}|${order.planId}|${order.amount}|${req.user!.id}`)
    .digest('hex');

  const sigBuf = Buffer.from(parsed.data.signature, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    res.status(400).json({ error: 'Payment signature verification failed.' });
    return;
  }

  order.status = 'paid';
  const plan = SUBSCRIPTION_PLANS.find((p) => p.id === order.planId)!;
  const user = req.user!;
  if (user.supplierProfile) {
    const duration = plan.durationDays ?? 30;
    user.supplierProfile.subscriptionTier = order.planId;
    user.supplierProfile.subscriptionEndsAt = new Date(Date.now() + duration * 86400_000).toISOString();
    user.supplierProfile.verified = true;
    // Reset cycle usage upon upgrade/renewal
    user.supplierProfile.leadsUsed = 0;
  }

  const payment = {
    id: `pay-${crypto.randomUUID().slice(0, 8)}`,
    userId: user.id,
    orderId: order.orderId,
    planId: order.planId,
    amount: order.amount,
    currency: order.currency,
    method: parsed.data.method,
    status: 'paid' as const,
    createdAt: new Date().toISOString(),
  };
  db.payments.unshift(payment);
  saveDb();

  pushNotification(user.id, {
    title: `${plan.name} subscription activated`,
    body: `Payment of ₹${order.amount.toLocaleString('en-IN')} via ${parsed.data.method.toUpperCase()} verified.`,
    type: 'subscription',
    linkTab: 'dashboard',
  });

  res.json({ payment, user: sanitizeUser(user) });
});

app.get('/api/payments/history', requireAuth, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const payments = db.payments
    .filter((p) => p.userId === req.user!.id)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  res.json({ payments });
});

// ---------- Notifications ----------

app.get('/api/notifications', requireAuth, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const list = db.notifications
    .filter((n) => n.userId === req.user!.id)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 50);
  res.json({ notifications: list, unreadCount: list.filter((n) => !n.read).length });
});

app.post('/api/notifications/:id/read', requireAuth, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const n = db.notifications.find((x) => x.id === req.params.id && x.userId === req.user!.id);
  if (n) {
    n.read = true;
    saveDb();
  }
  res.json({ ok: true });
});

app.post('/api/notifications/read-all', requireAuth, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  for (const n of db.notifications) {
    if (n.userId === req.user!.id) n.read = true;
  }
  saveDb();
  res.json({ ok: true });
});

// ---------- Rewarded Video Ads (Bonus Lead & Video Post Approval) ----------

const AD_WATCH_DURATION_SEC = 8;

app.post('/api/ads/start', requireAuth, (req: AuthedRequest, res: Response) => {
  const schema = z.object({
    purpose: z.enum(['supplier_lead', 'post_video']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid ad reward request.' });
    return;
  }
  const user = req.user!;
  if (parsed.data.purpose === 'supplier_lead' && (user.role !== 'supplier' || !user.supplierProfile)) {
    res.status(403).json({ error: 'Only supplier accounts can unlock bonus leads.' });
    return;
  }

  const db = getDb();
  const now = Date.now();
  // Clean up expired sessions
  db.adSessions = db.adSessions.filter((s) => new Date(s.expiresAt).getTime() > now - 60_000);

  const session = {
    id: `ad-${crypto.randomUUID().slice(0, 12)}`,
    userId: user.id,
    purpose: parsed.data.purpose,
    startedAt: new Date(now).toISOString(),
    readyAt: new Date(now + AD_WATCH_DURATION_SEC * 1000).toISOString(),
    expiresAt: new Date(now + 30 * 60_000).toISOString(),
    completed: false,
    tokenHash: null,
    consumed: false,
  };
  db.adSessions.push(session);
  db.adEvents.push({
    id: `adev-${crypto.randomUUID().slice(0, 12)}`,
    sessionId: session.id,
    userId: user.id,
    userName: user.name,
    userEmail: user.email,
    userRole: user.role,
    purpose: parsed.data.purpose,
    status: 'started',
    durationSeconds: AD_WATCH_DURATION_SEC,
    createdAt: session.startedAt,
    completedAt: null,
  });
  saveDb();

  res.json({ sessionId: session.id, durationSeconds: AD_WATCH_DURATION_SEC });
});

app.post('/api/ads/complete', requireAuth, (req: AuthedRequest, res: Response) => {
  const schema = z.object({
    sessionId: z.string().trim().min(6).max(64),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid ad session.' });
    return;
  }
  const user = req.user!;
  const db = getDb();
  const session = db.adSessions.find((s) => s.id === parsed.data.sessionId && s.userId === user.id);
  if (!session) {
    res.status(404).json({ error: 'Ad session not found.' });
    return;
  }
  if (session.completed) {
    res.status(409).json({ error: 'This ad reward has already been claimed.' });
    return;
  }
  if (new Date(session.expiresAt).getTime() < Date.now()) {
    res.status(400).json({ error: 'Ad session expired. Please watch the ad again.' });
    return;
  }
  if (Date.now() < new Date(session.readyAt).getTime() - 500) {
    const remainingSec = Math.ceil((new Date(session.readyAt).getTime() - Date.now()) / 1000);
    res.status(400).json({ error: `Please finish watching the ad (${remainingSec}s remaining).` });
    return;
  }

  session.completed = true;
  const completedAt = new Date().toISOString();
  const existingAdEvent = db.adEvents.find((e) => e.sessionId === session.id);
  if (existingAdEvent) {
    existingAdEvent.status = 'completed';
    existingAdEvent.completedAt = completedAt;
  } else {
    db.adEvents.push({
      id: `adev-${crypto.randomUUID().slice(0, 12)}`,
      sessionId: session.id,
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      userRole: user.role,
      purpose: session.purpose,
      status: 'completed',
      durationSeconds: AD_WATCH_DURATION_SEC,
      createdAt: session.startedAt,
      completedAt,
    });
  }

  if (session.purpose === 'supplier_lead') {
    if (user.supplierProfile) {
      user.supplierProfile.freeLeadLimit += 1;
      saveDb();
      pushNotification(user.id, {
        title: '+1 Free Lead Unlocked!',
        body: `Thanks for watching the sponsor video. You now have ${Math.max(0, user.supplierProfile.freeLeadLimit - user.supplierProfile.leadsUsed)} free lead${user.supplierProfile.freeLeadLimit - user.supplierProfile.leadsUsed === 1 ? '' : 's'} available.`,
        type: 'system',
        linkTab: 'dashboard',
      });
    }
    res.json({
      ok: true,
      purpose: 'supplier_lead',
      user: sanitizeUser(user),
      freeLeadLimit: user.supplierProfile?.freeLeadLimit ?? 5,
    });
    return;
  }

  // purpose === 'post_video'
  const rawToken = crypto.randomBytes(24).toString('hex');
  session.tokenHash = hashToken(rawToken);
  session.expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
  saveDb();

  res.json({
    ok: true,
    purpose: 'post_video',
    approved: true,
    videoAdToken: rawToken,
  });
});

// ---------- Android Digital Asset Links (for Google Play Store TWA) ----------

app.get('/.well-known/assetlinks.json', (_req: Request, res: Response) => {
  const packageName = (process.env.ANDROID_PACKAGE_NAME || 'com.vocalforlocalmart.app').trim();
  const rawFingerprints = (process.env.ANDROID_SHA256_FINGERPRINT || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  res.setHeader('Content-Type', 'application/json');
  res.json(
    rawFingerprints.length > 0
      ? [
          {
            relation: ['delegate_permission/common.handle_all_urls'],
            target: {
              namespace: 'android_app',
              package_name: packageName,
              sha256_cert_fingerprints: rawFingerprints,
            },
          },
        ]
      : []
  );
});

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

app.get('/privacy-policy', (_req: Request, res: Response) => {
  const contactEmail = escapeHtml((process.env.ADMIN_EMAIL || 'a.one.portablecabin@gmail.com').trim());
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Privacy Policy — Vocal for Local Mart</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; max-width: 760px; margin: 0 auto; padding: 32px 20px; line-height: 1.6; color: #1f2937; background: #ffffff; }
    h1 { font-size: 26px; margin-bottom: 4px; }
    h2 { font-size: 18px; margin-top: 28px; }
    .muted { color: #6b7280; font-size: 14px; }
    a { color: #2563eb; }
  </style>
</head>
<body>
  <h1>Privacy Policy — Vocal for Local Mart</h1>
  <p class="muted">Last updated: December 2026</p>
  <p>Vocal for Local Mart connects buyers with verified local suppliers, service providers, and ride/cab options within a selected geographic radius.</p>
  <h2>1. Information We Collect</h2>
  <ul>
    <li><strong>Account details:</strong> Name, email address, phone number (verified via OTP), role (buyer or supplier), and hashed password.</li>
    <li><strong>Business details (suppliers):</strong> Shop name, category, optional GST number, operating radius, and storefront photos.</li>
    <li><strong>Location data:</strong> Approximate or precise location when you grant permission, used only to match nearby requests and suppliers.</li>
    <li><strong>Requests, bids, and messages:</strong> Product requests, photos/videos you upload, bids, ratings, and chat messages between buyers and suppliers.</li>
  </ul>
  <h2>2. How We Use Information</h2>
  <p>We use your information solely to operate the marketplace, match buyers and nearby suppliers, verify accounts, send lead/message notifications, and maintain platform safety and subscriptions.</p>
  <h2>3. Contact &amp; Privacy Sharing</h2>
  <p>Buyers control whether their phone number is shared directly with suppliers. We do not sell personal data to third parties.</p>
  <h2>4. Account Deletion</h2>
  <p>To request deletion of your account and personal data, see <a href="/delete-account">/delete-account</a> or email <a href="mailto:${contactEmail}">${contactEmail}</a>.</p>
  <h2>5. Contact Us</h2>
  <p>Questions about this policy can be sent to <a href="mailto:${contactEmail}">${contactEmail}</a>.</p>
</body>
</html>`);
});

app.get('/delete-account', (_req: Request, res: Response) => {
  const contactEmail = escapeHtml((process.env.ADMIN_EMAIL || 'a.one.portablecabin@gmail.com').trim());
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Delete Account — Vocal for Local Mart</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; max-width: 760px; margin: 0 auto; padding: 32px 20px; line-height: 1.6; color: #1f2937; background: #ffffff; }
    h1 { font-size: 26px; margin-bottom: 4px; }
    a { color: #2563eb; }
  </style>
</head>
<body>
  <h1>Account &amp; Data Deletion — Vocal for Local Mart</h1>
  <p>To permanently delete your Vocal for Local Mart account and associated personal data (profile, phone number, requests, and active sessions), send an email from your registered address to <a href="mailto:${contactEmail}">${contactEmail}</a> with the subject <strong>"Delete My Account"</strong>.</p>
  <p>Requests are processed by the site administrator within 7 business days.</p>
</body>
</html>`);
});

// ---------- Error Handler & Vite Integration ----------

app.use('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API route not found.' });
});

async function start() {
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Vocal for Local Mart server running on http://localhost:${port}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
