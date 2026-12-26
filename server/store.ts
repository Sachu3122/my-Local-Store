import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AdEvent,
  AuditLogEntry,
  Bid,
  ChatMessage,
  Conversation,
  GeoLocation,
  NotificationItem,
  NotificationPrefs,
  PaymentRecord,
  ProductRequest,
  Review,
  SiteConfig,
  SubscriptionPlan,
  SubscriptionTier,
  User,
} from '../src/types.ts';

export interface StoredUser extends User {
  passwordHash: string;
  verificationCodeHash?: string | null;
  verificationCodeExpiresAt?: string | null;
  lastVerificationPreviewCode?: string | null;
}

export interface StoredSession {
  tokenHash: string;
  userId: string;
  expiresAt: string;
}

export interface StoredOrder {
  orderId: string;
  userId: string;
  planId: SubscriptionTier;
  amount: number;
  currency: string;
  status: 'pending' | 'paid';
  createdAt: string;
}

export interface StoredPhoneOtpChallenge {
  id: string;
  phone: string;
  codeHash: string;
  expiresAt: string;
  attempts: number;
  lastSentAt: string;
  verified: boolean;
  verificationTokenHash?: string | null;
  tokenExpiresAt?: string | null;
  consumed?: boolean;
}

export interface StoredAdSession {
  id: string;
  userId: string;
  purpose: 'supplier_lead' | 'post_video';
  startedAt: string;
  readyAt: string;
  expiresAt: string;
  completed: boolean;
  tokenHash?: string | null;
  consumed?: boolean;
}

export interface AdminConfig {
  adminEmail: string;
  passwordHash: string | null;
  claimedAt?: string | null;
}

export interface Database {
  users: StoredUser[];
  sessions: StoredSession[];
  phoneOtpChallenges: StoredPhoneOtpChallenge[];
  adSessions: StoredAdSession[];
  adEvents: AdEvent[];
  requests: ProductRequest[];
  bids: Bid[];
  conversations: Conversation[];
  messages: ChatMessage[];
  reviews: Review[];
  notifications: NotificationItem[];
  payments: PaymentRecord[];
  orders: StoredOrder[];
  siteConfig: SiteConfig;
  adminConfig: AdminConfig;
  auditLogs: AuditLogEntry[];
}

export const DEFAULT_CATEGORIES: string[] = [
  'Others',
  'Cabs / Car Taxi',
  'Vacant Car / Co-Passenger Ride',
  'Auto Rickshaw & Bike Taxi',
  'Tempo, Goods Carrier & Logistics',
  'Bus, Van & Tempo Traveller Rental',
  'Packers & Movers',
  'Car / Bike Rental & Self-Drive',
  'EV Charging & Auto Repair / Garage',
  'Stationery & Office Supplies',
  'Books, Education & Printing',
  'Electronics & Mobile Accessories',
  'Computers, Laptops & IT Hardware',
  'Home Appliances & Kitchen',
  'Grocery, Kirana & Daily Needs',
  'Fruits, Vegetables & Dairy',
  'Fashion, Apparel & Footwear',
  'Jewellery, Watches & Eyewear',
  'Beauty, Cosmetics & Personal Care',
  'Baby Care, Kids & Toys',
  'Sports, Fitness & Outdoor',
  'Gifts, Crafts & Party Supplies',
  'Pet Food & Supplies',
  'Pharmacy, Health & Medical Supplies',
  'Furniture & Home Decor',
  'Luggage, Bags & Travel Gear',
  'Automobile Parts & Accessories',
  'Industrial Hardware',
  'Textiles & Handloom',
  'Solar & Electrical',
  'Packaging & Paper',
  'Agro & Spices',
  'Construction Material',
  'Furniture & Timber',
  'Machinery & Tools',
  'Real Estate & Rentals',
  'Home Services (Plumber, Electrician, AC)',
  'Catering, Food & Bakery',
  'Events, Photography & Decor',
  'Hotels, Homestays & PG',
  'Digital Services, Web & Marketing',
];

export function createDefaultSiteConfig(): SiteConfig {
  return {
    siteName: 'Vocal for Local Mart',
    maintenanceMode: false,
    maintenanceMessage:
      'We are performing scheduled maintenance to improve Vocal for Local Mart. Please check back shortly.',
    registrationsOpen: true,
    allowGuestBrowsing: true,
    requireVideoAdApproval: true,
    requirePhoneOtp: true,
    defaultFreeLeadLimit: 5,
    announcementEnabled: false,
    announcementText: '',
    categories: [...DEFAULT_CATEGORIES],
    updatedAt: new Date().toISOString(),
  };
}

export function createDefaultAdminConfig(): AdminConfig {
  return {
    adminEmail: (process.env.ADMIN_EMAIL || 'a.one.portablecabin@gmail.com').trim().toLowerCase(),
    passwordHash: null,
    claimedAt: null,
  };
}

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const DB_PATH = path.join(DATA_DIR, 'db.json');

export const PAYMENT_SECRET =
  process.env.PAYMENT_GATEWAY_SECRET && process.env.PAYMENT_GATEWAY_SECRET.trim().length > 0
    ? process.env.PAYMENT_GATEWAY_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

export const SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  {
    id: 'free',
    name: 'Free Trial',
    audience: 'New verified shops',
    priceMonthly: 0,
    billingLabel: 'trial',
    durationDays: null,
    leadLimit: 5,
    analyticsAccess: false,
    priorityRanking: false,
    verifiedBadge: true,
    features: [
      'First 5 buyer leads completely free',
      'Standard radius matching up to 25 km',
      'Direct buyer chat and bid submission',
      'Verified storefront gallery (min 3 images)',
    ],
  },
  {
    id: 'weekly',
    name: 'Weekly Plan',
    audience: 'Flexible short-term access',
    priceMonthly: 300,
    billingLabel: 'week',
    durationDays: 7,
    leadLimit: 25,
    analyticsAccess: true,
    priorityRanking: false,
    verifiedBadge: true,
    features: [
      'Up to 25 buyer leads for 7 days',
      'Operating radius up to 75 km',
      'Instant push alerts & CSV lead export',
      'Direct chat, negotiation & masked calling',
    ],
  },
  {
    id: 'monthly',
    name: 'Monthly Plan',
    audience: 'Active local suppliers',
    priceMonthly: 799,
    billingLabel: 'month',
    durationDays: 30,
    leadLimit: 120,
    analyticsAccess: true,
    priorityRanking: true,
    verifiedBadge: true,
    features: [
      'Up to 120 buyer leads per month',
      'Operating radius up to 200 km',
      'Priority placement in buyer bid lists',
      'Full analytics charts & CSV exports',
    ],
  },
  {
    id: 'annual',
    name: 'Annual Plan',
    audience: 'Best value for year-round growth',
    priceMonthly: 5999,
    billingLabel: 'year',
    durationDays: 365,
    leadLimit: null,
    analyticsAccess: true,
    priorityRanking: true,
    verifiedBadge: true,
    features: [
      'Unlimited buyer leads for 12 months',
      'Extended operating radius up to 500 km',
      'Top priority supplier showcase ranking',
      'Full analytics suite & unlimited CSV exports',
    ],
  },
];

export const IMG = {
  hero: '/src/assets/images/hero_local_marketplace_1798026562812.jpg',
  steel: '/src/assets/images/shop_steel_hardware_1798026562749.jpg',
  textile: '/src/assets/images/shop_textile_loom_1798026562830.jpg',
  solar: '/src/assets/images/shop_solar_electrical_1798026564739.jpg',
  packaging: '/src/assets/images/shop_packaging_eco_1798026564012.jpg',
  agro: '/src/assets/images/shop_agro_spices_1798026564642.jpg',
};

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  return `+${digits}`;
}

export function timingSafeHashEqual(aHex: string, bHex: string): boolean {
  if (aHex.length !== bHex.length) return false;
  return crypto.timingSafeEqual(Buffer.from(aHex, 'hex'), Buffer.from(bHex, 'hex'));
}

export function calculateDistanceKm(a: GeoLocation, b: GeoLocation): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLng / 2);
  const x =
    s1 * s1 +
    Math.cos((a.lat * Math.PI) / 180) *
      Math.cos((b.lat * Math.PI) / 180) *
      s2 *
      s2;
  const c = 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
  return Math.round(R * c * 10) / 10;
}

export function sanitizeUser(u: StoredUser): User {
  const {
    passwordHash: _p,
    verificationCodeHash: _v,
    verificationCodeExpiresAt: _ve,
    lastVerificationPreviewCode: _vp,
    ...safe
  } = u;
  return safe;
}

export function csvCell(value: unknown): string {
  const str = String(value ?? '');
  const trimmed = str.replace(/\r?\n/g, ' ');
  // Guard against spreadsheet formula injection
  const safe = /^[=+\-@\t\r]/.test(trimmed) ? `'${trimmed}` : trimmed;
  return `"${safe.replace(/"/g, '""')}"`;
}

function makeDefaultPrefs(): NotificationPrefs {
  return {
    pushEnabled: true,
    emailEnabled: true,
    newLeads: true,
    messages: true,
    bidUpdates: true,
    subscriptionAlerts: true,
    minBudget: 0,
  };
}

function createSeedDatabase(): Database {
  const now = Date.now();
  const hoursAgo = (h: number) => new Date(now - h * 3600_000).toISOString();
  const daysAgo = (d: number) => new Date(now - d * 86400_000).toISOString();
  const daysAhead = (d: number) => new Date(now + d * 86400_000).toISOString();

  const buyerId = 'buyer-ananya';
  const sup1 = 'sup-sharma-steel';
  const sup2 = 'sup-kaveri-looms';
  const sup3 = 'sup-surya-electrical';
  const sup4 = 'sup-greenbox-pack';
  const sup5 = 'sup-deccan-spices';

  const randomPwd = () => hashPassword(crypto.randomBytes(24).toString('hex'));

  const users: StoredUser[] = [
    {
      id: buyerId,
      name: 'Ananya Deshmukh',
      email: 'ananya.buyer@vocallocal.example',
      phone: '+91 98450 22190',
      role: 'buyer',
      emailVerified: true,
      location: { city: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lng: 77.5946, address: 'Indiranagar 100ft Rd' },
      notificationPrefs: makeDefaultPrefs(),
      passwordHash: randomPwd(),
      createdAt: daysAgo(45),
    },
    {
      id: sup1,
      name: 'Rajesh Sharma',
      email: 'rajesh@sharmahardware.example',
      phone: '+91 98801 44512',
      role: 'supplier',
      emailVerified: true,
      location: { city: 'Bengaluru', state: 'Karnataka', lat: 12.9912, lng: 77.5521, address: 'Yeshwanthpur Industrial Hub' },
      notificationPrefs: makeDefaultPrefs(),
      passwordHash: randomPwd(),
      createdAt: daysAgo(120),
      supplierProfile: {
        businessName: 'Sharma Industrial & Plumbing',
        category: 'Industrial Hardware',
        gstNumber: '29AABCS1429B1ZS',
        description: 'Direct stockist of SS 304 pipes, brass valves, fasteners, and industrial plumbing assemblies for contractors and builders.',
        operatingRadiusKm: 40,
        shopImages: [IMG.steel, IMG.solar, IMG.hero],
        verified: true,
        subscriptionTier: 'monthly',
        subscriptionEndsAt: daysAhead(24),
        leadsUsed: 18,
        freeLeadLimit: 5,
        rating: 4.8,
        reviewCount: 34,
        completedOrders: 61,
        responseTimeMin: 12,
        allowDirectCalls: true,
        allowShopVisits: true,
      },
    },
    {
      id: sup2,
      name: 'Meenakshi Sundaram',
      email: 'meenakshi@kaverilooms.example',
      phone: '+91 99002 67811',
      role: 'supplier',
      emailVerified: true,
      location: { city: 'Bengaluru', state: 'Karnataka', lat: 12.9585, lng: 77.5754, address: 'Chickpet Wholesale Market' },
      notificationPrefs: makeDefaultPrefs(),
      passwordHash: randomPwd(),
      createdAt: daysAgo(90),
      supplierProfile: {
        businessName: 'Kaveri Cotton & Handloom House',
        category: 'Textiles & Handloom',
        gstNumber: '29AAFCK4821D1Z2',
        description: 'Wholesale bolts of organic cotton, indigo block prints, khadi linen, and unbleached muslin sourced from regional weaver clusters.',
        operatingRadiusKm: 50,
        shopImages: [IMG.textile, IMG.hero, IMG.packaging],
        verified: true,
        subscriptionTier: 'free',
        subscriptionEndsAt: null,
        leadsUsed: 3,
        freeLeadLimit: 5,
        rating: 4.9,
        reviewCount: 27,
        completedOrders: 42,
        responseTimeMin: 18,
        allowDirectCalls: true,
        allowShopVisits: true,
      },
    },
    {
      id: sup3,
      name: 'Vikram Patel',
      email: 'vikram@suryasolar.example',
      phone: '+91 97411 80932',
      role: 'supplier',
      emailVerified: true,
      location: { city: 'Bengaluru', state: 'Karnataka', lat: 12.9121, lng: 77.6446, address: 'HSR Layout Sector 2' },
      notificationPrefs: makeDefaultPrefs(),
      passwordHash: randomPwd(),
      createdAt: daysAgo(150),
      supplierProfile: {
        businessName: 'Surya Solar & Electrical Mart',
        category: 'Solar & Electrical',
        gstNumber: '29AAECS7741R1Z9',
        description: 'Rooftop solar panels, hybrid inverters, industrial copper cables, and high-bay LED lighting with same-day city dispatch.',
        operatingRadiusKm: 60,
        shopImages: [IMG.solar, IMG.steel, IMG.hero],
        verified: true,
        subscriptionTier: 'weekly',
        subscriptionEndsAt: daysAhead(6),
        leadsUsed: 11,
        freeLeadLimit: 5,
        rating: 4.7,
        reviewCount: 19,
        completedOrders: 33,
        responseTimeMin: 15,
        allowDirectCalls: true,
        allowShopVisits: true,
      },
    },
    {
      id: sup4,
      name: 'Rohan Kulkarni',
      email: 'rohan@greenboxpack.example',
      phone: '+91 98440 12870',
      role: 'supplier',
      emailVerified: true,
      location: { city: 'Bengaluru', state: 'Karnataka', lat: 13.0285, lng: 77.5192, address: 'Peenya Industrial Area Phase 2' },
      notificationPrefs: makeDefaultPrefs(),
      passwordHash: randomPwd(),
      createdAt: daysAgo(70),
      supplierProfile: {
        businessName: 'GreenBox Eco Packaging',
        category: 'Packaging & Paper',
        gstNumber: '29AABCG3310E1Z5',
        description: 'Custom-sized 3-ply and 5-ply corrugated kraft shipping cartons, retail paper bags, and biodegradable tape at factory rates.',
        operatingRadiusKm: 35,
        shopImages: [IMG.packaging, IMG.textile, IMG.hero],
        verified: true,
        subscriptionTier: 'free',
        subscriptionEndsAt: null,
        leadsUsed: 5,
        freeLeadLimit: 5,
        rating: 4.6,
        reviewCount: 14,
        completedOrders: 24,
        responseTimeMin: 22,
        allowDirectCalls: true,
        allowShopVisits: true,
      },
    },
    {
      id: sup5,
      name: 'Kavitha Nair',
      email: 'kavitha@deccanspices.example',
      phone: '+91 99804 51029',
      role: 'supplier',
      emailVerified: true,
      location: { city: 'Bengaluru', state: 'Karnataka', lat: 12.9308, lng: 77.5838, address: 'Jayanagar 4th Block' },
      notificationPrefs: makeDefaultPrefs(),
      passwordHash: randomPwd(),
      createdAt: daysAgo(110),
      supplierProfile: {
        businessName: 'Deccan Agro & Spice Traders',
        category: 'Agro & Spices',
        gstNumber: '29AAACD9182M1Z4',
        description: 'Farm-direct Lakadong turmeric, green cardamom, whole grains, and FSSAI-certified bulk spices for restaurants and retail stores.',
        operatingRadiusKm: 30,
        shopImages: [IMG.agro, IMG.packaging, IMG.hero],
        verified: true,
        subscriptionTier: 'annual',
        subscriptionEndsAt: daysAhead(300),
        leadsUsed: 42,
        freeLeadLimit: 5,
        rating: 4.9,
        reviewCount: 48,
        completedOrders: 95,
        responseTimeMin: 10,
        allowDirectCalls: true,
        allowShopVisits: true,
      },
    },
  ];

  const requests: ProductRequest[] = [
    {
      id: 'req-101',
      buyerId,
      buyerName: 'Ananya Deshmukh',
      title: '500 Corrugated Kraft Shipping Boxes (12×10×8 in)',
      category: 'Packaging & Paper',
      description: 'Need 5-ply heavy-duty brown kraft cartons for ceramic shipments. Plain exterior without branding, moisture-resistant liner preferred. Ready to finalize within 2 days.',
      quantity: '500 units',
      budgetMin: 18000,
      budgetMax: 24000,
      rangeKm: 25,
      location: { city: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lng: 77.5946, address: 'Indiranagar' },
      media: [{ url: IMG.packaging, type: 'image', name: 'carton-sample.jpg' }],
      sharePhoneDirectly: true,
      allowInAppCalls: true,
      buyerPhone: '+91 98450 22190',
      status: 'open',
      acceptedBidId: null,
      createdAt: hoursAgo(6),
    },
    {
      id: 'req-102',
      buyerId,
      buyerName: 'Ananya Deshmukh',
      title: '10kW Commercial Rooftop Solar Kit & Wiring',
      category: 'Solar & Electrical',
      description: 'Looking for a complete 10kW mono-PERC panel bundle with hybrid inverter, mounting rails, and 100m armored copper cable. Installation guidance appreciated.',
      quantity: '1 complete kit',
      budgetMin: 185000,
      budgetMax: 240000,
      rangeKm: 40,
      location: { city: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lng: 77.5946, address: 'Indiranagar' },
      media: [{ url: IMG.solar, type: 'image', name: 'roof-array-spec.jpg' }],
      sharePhoneDirectly: false,
      allowInAppCalls: true,
      buyerPhone: '+91 98450 22190',
      status: 'open',
      acceptedBidId: null,
      createdAt: hoursAgo(14),
    },
    {
      id: 'req-103',
      buyerId,
      buyerName: 'Ananya Deshmukh',
      title: 'Organic Indigo & Ivory Cotton Fabric (120 meters)',
      category: 'Textiles & Handloom',
      description: 'Boutique studio sourcing 180 GSM breathable handloom cotton in indigo dyed checks and natural ivory muslin for upcoming resort collection.',
      quantity: '120 meters',
      budgetMin: 32000,
      budgetMax: 42000,
      rangeKm: 25,
      location: { city: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lng: 77.5946, address: 'Indiranagar' },
      media: [{ url: IMG.textile, type: 'image', name: 'fabric-reference.jpg' }],
      sharePhoneDirectly: true,
      allowInAppCalls: true,
      buyerPhone: '+91 98450 22190',
      status: 'completed',
      acceptedBidId: 'bid-203',
      createdAt: daysAgo(9),
    },
    {
      id: 'req-104',
      buyerId,
      buyerName: 'Ananya Deshmukh',
      title: 'SS 304 Seamless Pipes & Brass Ball Valves',
      category: 'Industrial Hardware',
      description: 'Bulk plumbing retrofit for cafe kitchen: 25 lengths of 2-inch SS 304 pipe and 18 heavy brass ball valves with pressure rating certificates.',
      quantity: '43 pcs lot',
      budgetMin: 52000,
      budgetMax: 68000,
      rangeKm: 30,
      location: { city: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lng: 77.5946, address: 'Indiranagar' },
      media: [{ url: IMG.steel, type: 'image', name: 'plumbing-spec.jpg' }],
      sharePhoneDirectly: true,
      allowInAppCalls: true,
      buyerPhone: '+91 98450 22190',
      status: 'open',
      acceptedBidId: null,
      createdAt: hoursAgo(22),
    },
    {
      id: 'req-105',
      buyerId,
      buyerName: 'Ananya Deshmukh',
      title: 'Bulk Organic Turmeric & Green Cardamom',
      category: 'Agro & Spices',
      description: 'Monthly supply requirement for artisanal food kitchen: 40 kg high-curcumin turmeric powder and 10 kg bold 8mm green cardamom in airtight packs.',
      quantity: '50 kg total',
      budgetMin: 26000,
      budgetMax: 35000,
      rangeKm: 20,
      location: { city: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lng: 77.5946, address: 'Indiranagar' },
      media: [{ url: IMG.agro, type: 'image', name: 'spice-grade.jpg' }],
      sharePhoneDirectly: false,
      allowInAppCalls: true,
      buyerPhone: '+91 98450 22190',
      status: 'open',
      acceptedBidId: null,
      createdAt: daysAgo(2),
    },
  ];

  const bids: Bid[] = [
    {
      id: 'bid-201',
      requestId: 'req-101',
      supplierId: sup4,
      supplierName: 'Rohan Kulkarni',
      businessName: 'GreenBox Eco Packaging',
      supplierRating: 4.6,
      supplierReviewCount: 14,
      supplierVerified: true,
      supplierPhone: '+91 98440 12870',
      supplierAllowCalls: true,
      distanceKm: 10.3,
      amount: 20500,
      deliveryDays: 2,
      note: '180 GSM kraft outer, 5-ply burst-tested. Free flat-pack delivery within Indiranagar.',
      status: 'pending',
      createdAt: hoursAgo(4),
    },
    {
      id: 'bid-202',
      requestId: 'req-102',
      supplierId: sup3,
      supplierName: 'Vikram Patel',
      businessName: 'Surya Solar & Electrical Mart',
      supplierRating: 4.7,
      supplierReviewCount: 19,
      supplierVerified: true,
      supplierPhone: '+91 97411 80932',
      supplierAllowCalls: true,
      distanceKm: 8.5,
      amount: 212000,
      deliveryDays: 4,
      note: 'Includes 25-year panel performance warranty, BIS-certified hybrid inverter, and site inspection.',
      status: 'pending',
      createdAt: hoursAgo(9),
    },
    {
      id: 'bid-203',
      requestId: 'req-103',
      supplierId: sup2,
      supplierName: 'Meenakshi Sundaram',
      businessName: 'Kaveri Cotton & Handloom House',
      supplierRating: 4.9,
      supplierReviewCount: 27,
      supplierVerified: true,
      supplierPhone: '+91 99002 67811',
      supplierAllowCalls: true,
      distanceKm: 2.5,
      amount: 36800,
      deliveryDays: 2,
      note: 'Pre-washed 180 GSM handloom bolts ready in Chickpet warehouse. Swatch book included.',
      status: 'accepted',
      createdAt: daysAgo(8),
    },
    {
      id: 'bid-204',
      requestId: 'req-104',
      supplierId: sup1,
      supplierName: 'Rajesh Sharma',
      businessName: 'Sharma Industrial & Plumbing',
      supplierRating: 4.8,
      supplierReviewCount: 34,
      supplierVerified: true,
      supplierPhone: '+91 98801 44512',
      supplierAllowCalls: true,
      distanceKm: 5.1,
      amount: 58900,
      deliveryDays: 1,
      note: 'Jindal SS 304 pipes with mill test certificate and forged brass valves ready for same-day pickup.',
      status: 'pending',
      createdAt: hoursAgo(12),
    },
  ];

  const conversations: Conversation[] = [
    {
      id: 'conv-1',
      requestId: 'req-101',
      requestTitle: '500 Corrugated Kraft Shipping Boxes (12×10×8 in)',
      buyerId,
      buyerName: 'Ananya Deshmukh',
      buyerPhone: '+91 98450 22190',
      supplierId: sup4,
      supplierName: 'Rohan Kulkarni',
      businessName: 'GreenBox Eco Packaging',
      supplierPhone: '+91 98440 12870',
      contactShared: true,
      allowCalls: true,
      lastMessage: 'We can drop off 2 sample cartons tomorrow morning before bulk dispatch.',
      lastMessageAt: hoursAgo(3),
    },
    {
      id: 'conv-2',
      requestId: 'req-104',
      requestTitle: 'SS 304 Seamless Pipes & Brass Ball Valves',
      buyerId,
      buyerName: 'Ananya Deshmukh',
      buyerPhone: '+91 98450 22190',
      supplierId: sup1,
      supplierName: 'Rajesh Sharma',
      businessName: 'Sharma Industrial & Plumbing',
      supplierPhone: '+91 98801 44512',
      contactShared: true,
      allowCalls: true,
      lastMessage: 'Counter offer shared: ₹56,500 including tempo delivery.',
      lastMessageAt: hoursAgo(10),
    },
  ];

  const messages: ChatMessage[] = [
    {
      id: 'msg-1',
      conversationId: 'conv-1',
      senderId: sup4,
      senderName: 'Rohan Kulkarni',
      senderRole: 'supplier',
      text: 'Hi Ananya, we reviewed your photo specs. Our 5-ply cartons pass 14 kg/cm² burst strength.',
      type: 'text',
      createdAt: hoursAgo(4),
    },
    {
      id: 'msg-2',
      conversationId: 'conv-1',
      senderId: buyerId,
      senderName: 'Ananya Deshmukh',
      senderRole: 'buyer',
      text: 'Great! Can you share a sample box first and confirm GST invoice availability?',
      type: 'text',
      createdAt: hoursAgo(3.5),
    },
    {
      id: 'msg-3',
      conversationId: 'conv-1',
      senderId: sup4,
      senderName: 'Rohan Kulkarni',
      senderRole: 'supplier',
      text: 'We can drop off 2 sample cartons tomorrow morning before bulk dispatch.',
      type: 'text',
      createdAt: hoursAgo(3),
    },
    {
      id: 'msg-4',
      conversationId: 'conv-2',
      senderId: sup1,
      senderName: 'Rajesh Sharma',
      senderRole: 'supplier',
      text: 'Counter offer shared: ₹56,500 including tempo delivery.',
      type: 'offer',
      offerAmount: 56500,
      createdAt: hoursAgo(10),
    },
  ];

  const reviews: Review[] = [
    {
      id: 'rev-1',
      requestId: 'req-103',
      requestTitle: 'Organic Indigo & Ivory Cotton Fabric (120 meters)',
      fromUserId: buyerId,
      fromUserName: 'Ananya Deshmukh',
      fromRole: 'buyer',
      toUserId: sup2,
      toUserName: 'Kaveri Cotton & Handloom House',
      rating: 5,
      comment: 'Exceptional weave quality and zero color bleeding after wash testing. Delivered neatly rolled within 36 hours.',
      verifiedPurchase: true,
      createdAt: daysAgo(5),
    },
    {
      id: 'rev-2',
      requestId: 'req-103',
      requestTitle: 'Organic Indigo & Ivory Cotton Fabric (120 meters)',
      fromUserId: sup2,
      fromUserName: 'Meenakshi Sundaram',
      fromRole: 'supplier',
      toUserId: buyerId,
      toUserName: 'Ananya Deshmukh',
      rating: 5,
      comment: 'Clear fabric specifications and prompt payment on delivery. Pleasure doing local business together.',
      verifiedPurchase: true,
      createdAt: daysAgo(4),
    },
  ];

  const notifications: NotificationItem[] = [
    {
      id: 'not-1',
      userId: buyerId,
      title: 'New bid on Kraft Shipping Boxes',
      body: 'GreenBox Eco Packaging quoted ₹20,500 (10.3 km away, 2-day delivery).',
      type: 'bid',
      linkTab: 'requests',
      relatedId: 'req-101',
      read: false,
      createdAt: hoursAgo(4),
    },
    {
      id: 'not-2',
      userId: sup1,
      title: 'New nearby buyer lead (5.1 km)',
      body: 'SS 304 Seamless Pipes & Brass Ball Valves · Budget ₹52,000–₹68,000.',
      type: 'lead',
      linkTab: 'dashboard',
      relatedId: 'req-104',
      read: false,
      createdAt: hoursAgo(22),
    },
    {
      id: 'not-3',
      userId: sup4,
      title: 'Free lead limit reached (5/5 used)',
      body: 'Upgrade to Market Plus to unlock 40 monthly leads and analytics.',
      type: 'subscription',
      linkTab: 'dashboard',
      read: false,
      createdAt: hoursAgo(2),
    },
  ];

  const payments: PaymentRecord[] = [
    {
      id: 'pay-1',
      userId: sup1,
      orderId: 'ord_seed_1001',
      planId: 'monthly',
      amount: 799,
      currency: 'INR',
      method: 'upi',
      status: 'paid',
      createdAt: daysAgo(6),
    },
    {
      id: 'pay-2',
      userId: sup3,
      orderId: 'ord_seed_1002',
      planId: 'weekly',
      amount: 300,
      currency: 'INR',
      method: 'card',
      status: 'paid',
      createdAt: daysAgo(2),
    },
  ];

  return {
    users: users.map((u) => ({ ...u, phoneVerified: true })),
    sessions: [],
    phoneOtpChallenges: [],
    adSessions: [],
    adEvents: [],
    requests,
    bids,
    conversations,
    messages,
    reviews,
    notifications,
    payments,
    orders: [],
    siteConfig: createDefaultSiteConfig(),
    adminConfig: createDefaultAdminConfig(),
    auditLogs: [],
  };
}

let dbInstance: Database | null = null;

export function ensureDataDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

export function getDb(): Database {
  if (dbInstance) return dbInstance;
  ensureDataDirs();
  if (fs.existsSync(DB_PATH)) {
    try {
      const raw = fs.readFileSync(DB_PATH, 'utf8');
      dbInstance = JSON.parse(raw) as Database;
      // Migrate any legacy subscription tier IDs seamlessly
      const tierMap: Record<string, SubscriptionTier> = {
        starter: 'weekly',
        growth: 'monthly',
        enterprise: 'annual',
      };
      let migrated = false;
      if (!Array.isArray(dbInstance.phoneOtpChallenges)) {
        dbInstance.phoneOtpChallenges = [];
        migrated = true;
      }
      if (!Array.isArray(dbInstance.adSessions)) {
        dbInstance.adSessions = [];
        migrated = true;
      }
      if (!Array.isArray(dbInstance.adEvents)) {
        dbInstance.adEvents = [];
        migrated = true;
      }
      if (!dbInstance.siteConfig) {
        dbInstance.siteConfig = createDefaultSiteConfig();
        migrated = true;
      } else {
        // Ensure all new default categories (cabs, vacant car, e-commerce, stationery) are included
        const existing = Array.isArray(dbInstance.siteConfig.categories)
          ? dbInstance.siteConfig.categories
          : [];
        const merged = [...existing];
        for (const cat of DEFAULT_CATEGORIES) {
          if (!merged.includes(cat)) {
            merged.push(cat);
            migrated = true;
          }
        }
        dbInstance.siteConfig.categories = merged;
      }
      if (!dbInstance.adminConfig) {
        dbInstance.adminConfig = createDefaultAdminConfig();
        migrated = true;
      }
      if (!Array.isArray(dbInstance.auditLogs)) {
        dbInstance.auditLogs = [];
        migrated = true;
      }
      for (const u of dbInstance.users) {
        if (typeof u.phoneVerified !== 'boolean') {
          u.phoneVerified = true;
          migrated = true;
        }
        const sp = u.supplierProfile;
        if (sp && typeof sp.allowShopVisits !== 'boolean') {
          sp.allowShopVisits = true;
          migrated = true;
        }
        if (sp && tierMap[sp.subscriptionTier]) {
          sp.subscriptionTier = tierMap[sp.subscriptionTier];
          migrated = true;
        }
      }
      for (const p of dbInstance.payments) {
        if (tierMap[p.planId]) {
          p.planId = tierMap[p.planId];
          if (p.planId === 'weekly') p.amount = 300;
          if (p.planId === 'monthly') p.amount = 799;
          if (p.planId === 'annual') p.amount = 5999;
          migrated = true;
        }
      }
      if (migrated) saveDb();
      return dbInstance;
    } catch {
      // Fallback to fresh seed if JSON is corrupted
    }
  }
  dbInstance = createSeedDatabase();
  saveDb();
  return dbInstance;
}

export function saveDb(): void {
  if (!dbInstance) return;
  ensureDataDirs();
  const tmpPath = `${DB_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(dbInstance, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
}
