import React, { useState } from 'react';
import {
  X,
  Store,
  ShoppingBag,
  Upload,
  Trash2,
  Navigation,
  ArrowRight,
  CheckCircle2,
  Smartphone,
  ShieldCheck,
  MapPin,
} from 'lucide-react';
import type { GeoLocation, User, UserRole } from '../types';
import { CATEGORIES, INDIAN_CITIES } from '../lib/themes';
import { isPermissionDeniedError, requestCurrentLocation, reverseGeocodeCoords } from '../lib/location';
import { apiRequest, fileToDataUrl } from '../lib/api';
import type { TranslationDict } from '../lib/i18n';
import { LocationPermissionModal } from './LocationPermissionModal';
import { LocationMapPicker } from './LocationMapPicker';

const BRAND_LOGO = '/assets/aistudio/image_cf8f03e6.png';

interface AuthModalProps {
  open: boolean;
  variant?: 'modal' | 'page';
  initialMode?: 'login' | 'register';
  initialRole?: UserRole;
  categories?: string[];
  requirePhoneOtp?: boolean;
  t: TranslationDict;
  onClose?: () => void;
  onSuccess: (payload: {
    token: string;
    user: User;
    verificationRequired: boolean;
    verificationCodePreview?: string;
  }) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  variant = 'modal',
  initialMode = 'login',
  initialRole = 'buyer',
  categories = CATEGORIES,
  requirePhoneOtp = true,
  t,
  onClose,
  onSuccess,
}) => {
  const isPage = variant === 'page';
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [role, setRole] = useState<UserRole>(initialRole);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phoneDigits, setPhoneDigits] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [showTermsModal, setShowTermsModal] = useState(false);

  // Phone OTP verification state
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpPreview, setOtpPreview] = useState<string | null>(null);
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [phoneVerifiedToken, setPhoneVerifiedToken] = useState<string | null>(null);
  const [verifiedPhoneLabel, setVerifiedPhoneLabel] = useState<string | null>(null);
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [otpMessage, setOtpMessage] = useState('');

  const [location, setLocation] = useState<GeoLocation>({
    city: INDIAN_CITIES[0].city,
    state: INDIAN_CITIES[0].state,
    lat: INDIAN_CITIES[0].lat,
    lng: INDIAN_CITIES[0].lng,
  });
  const [address, setAddress] = useState('');
  const [locating, setLocating] = useState(false);
  const [locNotice, setLocNotice] = useState('');
  const [permDeniedOpen, setPermDeniedOpen] = useState(false);

  // Supplier fields
  const [businessName, setBusinessName] = useState('');
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [gstNumber, setGstNumber] = useState('');
  const [website, setWebsite] = useState('');
  const [description, setDescription] = useState('');
  const [operatingRadiusKm, setOperatingRadiusKm] = useState(25);
  const [allowShopVisits, setAllowShopVisits] = useState(false);
  const [shopImages, setShopImages] = useState<Array<{ dataUrl: string; name: string }>>([]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showDemoOptions, setShowDemoOptions] = useState(false);

  const hasAutoDetectedRef = React.useRef(false);

  const autoDetectLocation = React.useCallback(async (silent = false) => {
    setLocating(true);
    if (!silent) setLocNotice('Requesting location access...');
    try {
      const geo = await requestCurrentLocation();
      setLocation(geo);
      if (geo.address) {
        setAddress((prev) => prev || geo.address || '');
      }
      setLocNotice(`Detected: ${geo.city}, ${geo.state}`);
      setPermDeniedOpen(false);
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        setPermDeniedOpen(true);
      }
      setLocNotice(
        err instanceof Error
          ? err.message
          : 'Could not detect location. Please enter your city manually.'
      );
    } finally {
      setLocating(false);
    }
  }, []);

  React.useEffect(() => {
    if (otpCooldown <= 0) return;
    const timer = setTimeout(() => setOtpCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(timer);
  }, [otpCooldown]);

  React.useEffect(() => {
    if (open) {
      setMode(initialMode);
      setRole(initialRole);
      setError('');
    } else {
      hasAutoDetectedRef.current = false;
      setShowDemoOptions(false);
    }
  }, [open, initialMode, initialRole]);

  React.useEffect(() => {
    if (open && mode === 'register' && !hasAutoDetectedRef.current) {
      hasAutoDetectedRef.current = true;
      autoDetectLocation(true);
    }
  }, [open, mode, autoDetectLocation]);

  if (!open) return null;

  const extractTenDigits = (raw: string): string => {
    let digits = raw.replace(/\D/g, '');
    if (digits.length > 10 && digits.startsWith('91')) {
      digits = digits.slice(2);
    }
    return digits.slice(0, 10);
  };

  const fullPhone = `+91${phoneDigits}`;
  const canSendOtp = phoneDigits.length === 10 && !otpSending && otpCooldown === 0;

  const handlePhoneChange = (nextVal: string) => {
    const cleaned = extractTenDigits(nextVal);
    setPhoneDigits(cleaned);
    if (phoneVerifiedToken || otpSent) {
      setPhoneVerifiedToken(null);
      setVerifiedPhoneLabel(null);
      setOtpSent(false);
      setOtpCode('');
      setOtpPreview(null);
      setOtpMessage('');
    }
  };

  const handleSendPhoneOtp = async () => {
    setError('');
    setOtpMessage('');
    if (phoneDigits.length !== 10) {
      setError('Enter a valid 10-digit mobile number to receive an OTP.');
      return;
    }
    setOtpSending(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        normalizedPhone: string;
        deliveryMode?: 'sms' | 'preview';
        otpPreview?: string;
      }>('/api/auth/send-phone-otp', {
        method: 'POST',
        body: JSON.stringify({ phone: fullPhone }),
      });
      setOtpSent(true);
      setOtpCooldown(15);
      if (res.otpPreview) {
        setOtpPreview(res.otpPreview);
        setOtpCode(res.otpPreview);
        setOtpMessage(
          `SMS gateway is not connected in this environment. Use your verification code below for ${res.normalizedPhone}.`
        );
      } else {
        setOtpPreview(null);
        setOtpMessage(`OTP sent via SMS to ${res.normalizedPhone}.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send OTP.');
    } finally {
      setOtpSending(false);
    }
  };

  const handleVerifyPhoneOtp = async () => {
    setError('');
    setOtpMessage('');
    if (!/^\d{6}$/.test(otpCode.trim())) {
      setError('Enter the 6-digit OTP code.');
      return;
    }
    setOtpVerifying(true);
    try {
      const res = await apiRequest<{
        verified: boolean;
        normalizedPhone: string;
        phoneVerificationToken: string;
      }>('/api/auth/verify-phone-otp', {
        method: 'POST',
        body: JSON.stringify({ phone: fullPhone, code: otpCode.trim() }),
      });
      setPhoneVerifiedToken(res.phoneVerificationToken);
      setVerifiedPhoneLabel(res.normalizedPhone);
      setPhoneDigits(extractTenDigits(res.normalizedPhone));
      setOtpSent(false);
      setOtpPreview(null);
      setOtpMessage('Mobile number verified.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid OTP code.');
    } finally {
      setOtpVerifying(false);
    }
  };

  const handleShopImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setError('');
    try {
      const additions: Array<{ dataUrl: string; name: string }> = [];
      for (const file of files) {
        if (!file.type.startsWith('image/')) {
          setError('Please select image files (JPG, PNG, or WebP).');
          continue;
        }
        if (file.size > 3.5 * 1024 * 1024) {
          setError('Each shop image must be under 3.5 MB.');
          continue;
        }
        const dataUrl = await fileToDataUrl(file);
        additions.push({ dataUrl, name: file.name });
      }
      setShopImages((prev) => [...prev, ...additions].slice(0, 8));
    } catch {
      setError('Could not load selected image.');
    }
    e.target.value = '';
  };

  const handleUseLocation = () => {
    autoDetectLocation(false);
  };

  const handleDemoLogin = async (demoRole: UserRole, supplierIndex = 0) => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest('/api/auth/demo-login', {
        method: 'POST',
        body: JSON.stringify({ role: demoRole, supplierIndex }),
      });
      onSuccess(res);
      onClose?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  };

  const saveToPasswordManager = async (userEmail: string, userPassword: string, displayName?: string) => {
    try {
      const w = window as unknown as {
        PasswordCredential?: new (data: { id: string; password: string; name?: string }) => Credential;
      };
      if (rememberMe && w.PasswordCredential && navigator.credentials?.store) {
        const cred = new w.PasswordCredential({
          id: userEmail,
          password: userPassword,
          name: displayName || userEmail,
        });
        await navigator.credentials.store(cred);
      }
    } catch {
      // Optional browser password manager prompt
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (mode === 'register' && requirePhoneOtp && !phoneVerifiedToken) {
      setError('Please verify your mobile number with OTP before creating your account.');
      return;
    }

    if (mode === 'register' && role === 'supplier' && address.trim().length < 4) {
      setError('Please enter your exact shop street address or landmark so buyers can navigate directly.');
      return;
    }

    if (mode === 'register' && role === 'supplier' && !allowShopVisits) {
      setError('Please agree that buyers can visit your shop directly to purchase.');
      return;
    }

    if (mode === 'register' && role === 'supplier' && shopImages.length < 3) {
      setError('Please upload at least 3 images of your shop to register as a supplier.');
      return;
    }

    if (mode === 'register' && !acceptedTerms) {
      setError('Please accept the Terms & Conditions to create your account.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await apiRequest('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password, rememberMe }),
        });
        await saveToPasswordManager(email, password, res.user?.name);
        onSuccess(res);
        onClose?.();
      } else {
        const res = await apiRequest('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            name,
            email,
            phone: fullPhone,
            ...(phoneVerifiedToken ? { phoneVerificationToken: phoneVerifiedToken } : {}),
            password,
            role,
            rememberMe,
            acceptedTerms: true,
            location: {
              city: location.city.trim() || 'Bengaluru',
              state: location.state.trim() || 'Karnataka',
              lat: location.lat,
              lng: location.lng,
              address,
            },
            ...(role === 'supplier'
              ? {
                  businessName,
                  category,
                  gstNumber,
                  website: website.trim(),
                  description,
                  operatingRadiusKm,
                  allowShopVisits: true,
                  shopImages: shopImages.map((img) => img.dataUrl),
                }
              : {}),
          }),
        });
        await saveToPasswordManager(email, password, name);
        onSuccess(res);
        onClose?.();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const innerCard = (
    <div
      className={
        isPage
          ? 'surface-card w-full max-w-lg mx-auto rounded-2xl shadow-lg overflow-hidden'
          : 'surface-card w-full sm:max-w-xl max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl shadow-2xl'
      }
    >
      {!isPage ? (
        <div
          className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 border-b"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        >
          <div className="flex items-center gap-3.5">
            <img
              src={BRAND_LOGO}
              alt="Vocal for Local Mart"
              className="relative z-20 w-16 h-16 rounded-full object-contain bg-white p-1 border shadow-sm shrink-0 transition-transform duration-300 ease-out hover:scale-125 hover:shadow-lg cursor-pointer"
              style={{ borderColor: 'var(--border-color)' }}
            />
            <div>
              <h2 id="auth-modal-title" className="text-lg font-semibold">
                {mode === 'login' ? t.signIn : t.createAccount}
              </h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                {mode === 'login' ? 'Access your Vocal for Local Mart account' : 'Choose Buyer or Supplier to get started'}
              </p>
            </div>
          </div>
          {onClose && (
            <button
              onClick={onClose}
              aria-label="Close"
              className="min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center hover:opacity-75 transition"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      ) : (
        <div className="px-6 pt-7 pb-3 text-center space-y-3">
          <div
            className="inline-flex items-center justify-center bg-white rounded-full p-2 shadow-md border transition-transform duration-300 ease-out hover:scale-115 hover:shadow-xl cursor-pointer"
            style={{ borderColor: 'var(--border-color)' }}
          >
            <img
              src={BRAND_LOGO}
              alt="Vocal for Local Mart"
              className="w-36 h-36 sm:w-40 sm:h-40 object-contain"
            />
          </div>
          <div>
            <h1 id="auth-modal-title" className="text-xl font-bold tracking-tight">
              {mode === 'login' ? t.signIn : t.createAccount}
            </h1>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Welcome to Vocal for Local Mart · Verified local buyers & suppliers
            </p>
          </div>
        </div>
      )}

      <div className="p-5 sm:p-6 space-y-5">
        {/* Segmented Login / Register switcher */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl surface-subtle">
          <button
            type="button"
            onClick={() => { setMode('login'); setError(''); }}
            className={`min-h-[40px] rounded-lg text-sm font-medium transition ${
              mode === 'login' ? 'shadow-sm' : 'opacity-70 hover:opacity-100'
            }`}
            style={mode === 'login' ? { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' } : undefined}
          >
            {t.signIn}
          </button>
          <button
            type="button"
            onClick={() => { setMode('register'); setError(''); }}
            className={`min-h-[40px] rounded-lg text-sm font-medium transition ${
              mode === 'register' ? 'shadow-sm' : 'opacity-70 hover:opacity-100'
            }`}
            style={mode === 'register' ? { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' } : undefined}
          >
            {t.createAccount}
          </button>
        </div>

        {/* 2-option Role Selector (Buyer vs Supplier) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setRole('buyer')}
            className="text-left p-4 rounded-xl border transition min-h-[44px]"
            style={{
              borderColor: role === 'buyer' ? 'var(--accent)' : 'var(--border-color)',
              backgroundColor: role === 'buyer' ? 'var(--accent-soft)' : 'var(--bg-surface)',
            }}
          >
            <div className="flex items-center gap-2 font-semibold text-sm">
              <ShoppingBag className="w-4 h-4" style={{ color: 'var(--accent-text)' }} />
              <span>{t.buyerOption}</span>
            </div>
            <p className="text-xs mt-1.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {t.buyerOptionDesc}
            </p>
          </button>
          <button
            type="button"
            onClick={() => setRole('supplier')}
            className="text-left p-4 rounded-xl border transition min-h-[44px]"
            style={{
              borderColor: role === 'supplier' ? 'var(--accent)' : 'var(--border-color)',
              backgroundColor: role === 'supplier' ? 'var(--accent-soft)' : 'var(--bg-surface)',
            }}
          >
            <div className="flex items-center gap-2 font-semibold text-sm">
              <Store className="w-4 h-4" style={{ color: 'var(--accent-text)' }} />
              <span>{t.supplierOption}</span>
            </div>
            <p className="text-xs mt-1.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {t.supplierOptionDesc}
            </p>
          </button>
        </div>

        {error && (
          <div
            className="px-4 py-3 rounded-lg text-sm border"
            style={{ backgroundColor: 'var(--danger-soft)', borderColor: 'var(--danger)', color: 'var(--danger)' }}
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} method="post" autoComplete="on" className="space-y-4">
          {mode === 'register' && (
            <>
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                  Full Name
                </label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Priya Verma"
                  className="input-field w-full rounded-lg px-3.5 py-2.5 text-sm min-h-[44px]"
                />
              </div>

              {/* Mobile Number with OTP Validation */}
              <div className="p-3.5 rounded-xl surface-subtle space-y-3 overflow-hidden min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold flex items-center gap-1.5 min-w-0">
                    <Smartphone className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
                    <span>Mobile Number (OTP Required)</span>
                  </label>
                  {phoneVerifiedToken ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold shrink-0" style={{ color: 'var(--success)' }}>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Verified
                    </span>
                  ) : (
                    <span
                      className="text-[11px] font-mono-num shrink-0"
                      style={{ color: phoneDigits.length === 10 ? 'var(--success)' : 'var(--text-muted)' }}
                    >
                      {phoneDigits.length}/10 digits
                    </span>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row gap-2 min-w-0">
                  <div
                    className="input-field flex items-center rounded-lg min-w-0 flex-1 overflow-hidden focus-within:ring-2"
                    style={{ opacity: phoneVerifiedToken ? 0.75 : 1 }}
                  >
                    <span
                      className="px-3 py-2.5 text-sm font-medium border-r select-none shrink-0"
                      style={{ borderColor: 'var(--border-color)', color: 'var(--text-secondary)', backgroundColor: 'var(--bg-subtle)' }}
                    >
                      +91
                    </span>
                    <input
                      required
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      pattern="[0-9]{10}"
                      autoComplete="tel-national"
                      disabled={Boolean(phoneVerifiedToken)}
                      value={phoneDigits}
                      onChange={(e) => handlePhoneChange(e.target.value)}
                      placeholder="9876543210"
                      aria-label="10-digit mobile number"
                      className="bg-transparent border-0 outline-none focus:ring-0 w-full min-w-0 px-3 py-2.5 text-sm min-h-[44px] font-mono-num tracking-wide"
                    />
                  </div>
                  {phoneVerifiedToken ? (
                    <button
                      type="button"
                      onClick={() => handlePhoneChange('')}
                      className="min-h-[44px] w-full sm:w-auto px-3.5 rounded-lg border text-xs font-medium shrink-0 whitespace-nowrap"
                      style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-surface)' }}
                    >
                      Change
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleSendPhoneOtp}
                      disabled={!canSendOtp}
                      className="btn-primary min-h-[44px] w-full sm:w-auto px-4 rounded-lg text-xs font-semibold shrink-0 whitespace-nowrap disabled:opacity-50"
                    >
                      {otpSending
                        ? 'Sending...'
                        : otpCooldown > 0
                        ? `Resend (${otpCooldown}s)`
                        : otpSent
                        ? 'Resend OTP'
                        : 'Send OTP'}
                    </button>
                  )}
                </div>

                {otpSent && !phoneVerifiedToken && (
                  <div className="space-y-2.5 pt-1 min-w-0">
                    {otpPreview && (
                      <div
                        className="px-3.5 py-2.5 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 min-w-0"
                        style={{ backgroundColor: 'var(--accent-soft)', borderColor: 'var(--accent)' }}
                      >
                        <div className="min-w-0" style={{ color: 'var(--text-secondary)' }}>
                          <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>Verification OTP</div>
                          <div className="text-[11px]">No SMS gateway active — auto-filled below</div>
                        </div>
                        <span className="font-mono-num text-base sm:text-lg font-bold tracking-[0.16em] sm:tracking-[0.22em] shrink-0" style={{ color: 'var(--accent-text)' }}>
                          {otpPreview}
                        </span>
                      </div>
                    )}
                    <div className="flex flex-col sm:flex-row gap-2 min-w-0">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="Enter 6-digit OTP"
                        className="input-field w-full sm:flex-1 min-w-0 rounded-lg px-3.5 py-2.5 text-sm font-mono-num tracking-[0.22em] text-center min-h-[44px]"
                      />
                      <button
                        type="button"
                        onClick={handleVerifyPhoneOtp}
                        disabled={otpVerifying || otpCode.length !== 6}
                        className="min-h-[44px] w-full sm:w-auto justify-center px-4 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap disabled:opacity-50"
                        style={{
                          borderColor: 'var(--accent)',
                          backgroundColor: 'var(--accent-soft)',
                          color: 'var(--accent-text)',
                        }}
                      >
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                        {otpVerifying ? 'Checking...' : 'Verify OTP'}
                      </button>
                    </div>
                  </div>
                )}

                {otpMessage && (
                  <p
                    className="text-[11px] font-medium break-words"
                    style={{ color: phoneVerifiedToken ? 'var(--success)' : 'var(--text-secondary)' }}
                  >
                    {phoneVerifiedToken && verifiedPhoneLabel
                      ? `${verifiedPhoneLabel} verified via OTP.`
                      : otpMessage}
                  </p>
                )}
              </div>
            </>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                Email Address
              </label>
              <input
                id="auth-email"
                name="email"
                required
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@business.com"
                className="input-field w-full rounded-lg px-3.5 py-2.5 text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label htmlFor="auth-password" className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                Password
              </label>
              <input
                id="auth-password"
                name="password"
                required
                type="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="input-field w-full rounded-lg px-3.5 py-2.5 text-sm min-h-[44px]"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs cursor-pointer select-none" style={{ color: 'var(--text-secondary)' }}>
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              className="w-4 h-4 rounded accent-current"
              style={{ color: 'var(--accent)' }}
            />
            <span>Remember me &amp; stay logged in on this device (30 days)</span>
          </label>

          {mode === 'register' && (
            <>
              <div className="p-3.5 rounded-xl space-y-3 surface-subtle">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold">Auto-Detected Location</span>
                  <button
                    type="button"
                    onClick={handleUseLocation}
                    disabled={locating}
                    className="text-xs font-medium inline-flex items-center gap-1 hover:underline"
                    style={{ color: 'var(--accent-text)' }}
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    {locating ? 'Detecting...' : 'Detect Current Location'}
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                      Detected City
                    </label>
                    <input
                      required
                      value={location.city}
                      onChange={(e) => setLocation((prev) => ({ ...prev, city: e.target.value }))}
                      placeholder="Auto-detected city"
                      className="input-field w-full rounded-lg px-3.5 py-2 text-sm min-h-[42px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                      {role === 'supplier' ? 'Exact Shop Address / Landmark *' : 'Street / Area'}
                    </label>
                    <input
                      required={role === 'supplier'}
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder={role === 'supplier' ? 'Shop No., Road, Market / Landmark' : 'Industrial Area / Market'}
                      className="input-field w-full rounded-lg px-3.5 py-2 text-sm min-h-[42px]"
                    />
                  </div>
                </div>
                {locNotice && (
                  <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {locNotice}
                  </p>
                )}
              </div>

              {role === 'supplier' && (
                <div className="pt-3 border-t space-y-4" style={{ borderColor: 'var(--border-color)' }}>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                        Business / Shop Name
                      </label>
                      <input
                        required
                        value={businessName}
                        onChange={(e) => setBusinessName(e.target.value)}
                        placeholder="Patel Hardware & Tools"
                        className="input-field w-full rounded-lg px-3.5 py-2.5 text-sm min-h-[44px]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                        Primary Category
                      </label>
                      <select
                        value={category}
                        onChange={(e) => setCategory(e.target.value)}
                        className="input-field w-full rounded-lg px-3 py-2.5 text-sm min-h-[44px]"
                      >
                        {categories.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                        GST Number (optional)
                      </label>
                      <input
                        value={gstNumber}
                        onChange={(e) => setGstNumber(e.target.value)}
                        placeholder="29ABCDE1234F1Z5"
                        className="input-field w-full rounded-lg px-3.5 py-2.5 text-sm min-h-[44px]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                        {t.operatingRadius}: <span className="font-mono-num">{operatingRadiusKm} km</span>
                      </label>
                      <input
                        type="range"
                        min={5}
                        max={250}
                        step={5}
                        value={operatingRadiusKm}
                        onChange={(e) => setOperatingRadiusKm(Number(e.target.value))}
                        className="w-full mt-2 accent-current"
                        style={{ color: 'var(--accent)' }}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                      Website (optional)
                    </label>
                    <input
                      type="text"
                      inputMode="url"
                      value={website}
                      onChange={(e) => setWebsite(e.target.value)}
                      placeholder="https://yourshop.com"
                      className="input-field w-full rounded-lg px-3.5 py-2.5 text-sm min-h-[44px]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                      Business Description
                    </label>
                    <textarea
                      rows={2}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Describe your products, wholesale MOQ, and delivery strengths..."
                      className="input-field w-full rounded-lg px-3.5 py-2.5 text-sm"
                    />
                  </div>

                  {/* Exact Shop Map Pin & Direct Navigation Sharing */}
                  <div className="p-3.5 rounded-xl border space-y-2.5" style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5" style={{ color: 'var(--accent-text)' }} />
                        Share Exact Shop Location for Buyer Navigation *
                      </span>
                      <button
                        type="button"
                        onClick={handleUseLocation}
                        disabled={locating}
                        className="text-[11px] font-medium inline-flex items-center gap-1 hover:underline"
                        style={{ color: 'var(--accent-text)' }}
                      >
                        <Navigation className="w-3 h-3" />
                        {locating ? 'Locating...' : 'Use GPS Pin'}
                      </button>
                    </div>
                    <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      Pin your shop entrance on the map so nearby buyers can get direct Google Maps directions to visit and purchase.
                    </p>
                    <LocationMapPicker
                      lat={location.lat}
                      lng={location.lng}
                      rangeKm={operatingRadiusKm}
                      onSelect={async (newLat, newLng) => {
                        setLocation((prev) => ({ ...prev, lat: newLat, lng: newLng }));
                        const geo = await reverseGeocodeCoords(newLat, newLng);
                        setLocation((prev) => ({
                          ...prev,
                          lat: newLat,
                          lng: newLng,
                          city: geo.city || prev.city,
                          state: geo.state || prev.state,
                        }));
                        if (geo.address) {
                          setAddress((prev) => prev || geo.address || '');
                        }
                        setLocNotice(`Shop pin set: ${geo.city}, ${geo.state}`);
                      }}
                    />
                  </div>

                  {/* Mandatory Supplier Walk-in Purchase Agreement */}
                  <label
                    className="flex items-start gap-2.5 p-3 rounded-xl border text-xs leading-relaxed cursor-pointer select-none"
                    style={{
                      borderColor: allowShopVisits ? 'var(--accent)' : 'var(--border-color)',
                      backgroundColor: allowShopVisits ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <input
                      type="checkbox"
                      required
                      checked={allowShopVisits}
                      onChange={(e) => setAllowShopVisits(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded accent-current shrink-0"
                      style={{ color: 'var(--accent)' }}
                    />
                    <span>
                      <strong style={{ color: 'var(--text-primary)' }}>Direct Shop Visit Agreement:</strong>{' '}
                      I agree to share my exact shop location and confirm that buyers can visit my shop directly to inspect and purchase products.
                    </span>
                  </label>

                  {/* Mandatory Minimum 3 Shop Images Upload */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {t.shopImagesMin}
                      </label>
                      <span
                        className="text-xs font-mono-num font-medium"
                        style={{ color: shopImages.length >= 3 ? 'var(--success)' : 'var(--warning)' }}
                      >
                        {shopImages.length} / 3 minimum
                      </span>
                    </div>

                    <label
                      className="flex flex-col items-center justify-center border-2 border-dashed rounded-xl py-4 px-4 cursor-pointer transition hover:opacity-90"
                      style={{ borderColor: shopImages.length >= 3 ? 'var(--success)' : 'var(--border-strong)', backgroundColor: 'var(--bg-subtle)' }}
                    >
                      <Upload className="w-5 h-5 mb-1.5" style={{ color: 'var(--accent-text)' }} />
                      <span className="text-xs font-medium">Upload storefront, inventory & counter photos</span>
                      <span className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        JPG, PNG, or WebP · Max 3.5 MB each
                      </span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        multiple
                        onChange={handleShopImageSelect}
                        className="hidden"
                      />
                    </label>

                    {shopImages.length > 0 && (
                      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 mt-3">
                        {shopImages.map((img, i) => (
                          <div key={i} className="relative aspect-[4/3] rounded-lg overflow-hidden border" style={{ borderColor: 'var(--border-color)' }}>
                            <img src={img.dataUrl} alt={img.name} className="w-full h-full object-cover" />
                            <button
                              type="button"
                              onClick={() => setShopImages((prev) => prev.filter((_, idx) => idx !== i))}
                              aria-label="Remove image"
                              className="absolute top-1 right-1 p-1 rounded-md bg-black/70 text-white hover:bg-black"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {mode === 'register' && (
            <label
              className="flex items-start gap-2.5 p-3 rounded-xl border text-xs leading-relaxed cursor-pointer select-none"
              style={{
                borderColor: acceptedTerms ? 'var(--accent)' : 'var(--border-color)',
                backgroundColor: acceptedTerms ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <input
                type="checkbox"
                required
                checked={acceptedTerms}
                onChange={(e) => setAcceptedTerms(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded accent-current shrink-0"
                style={{ color: 'var(--accent)' }}
              />
              <span>
                I agree to the{' '}
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    setShowTermsModal(true);
                  }}
                  className="font-semibold underline hover:opacity-80"
                  style={{ color: 'var(--accent-text)' }}
                >
                  Terms &amp; Conditions
                </button>{' '}
                and{' '}
                <a
                  href="/privacy-policy"
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="font-semibold underline hover:opacity-80"
                  style={{ color: 'var(--accent-text)' }}
                >
                  Privacy Policy
                </a>{' '}
                of Vocal for Local Mart.
              </span>
            </label>
          )}

          {mode === 'register' && requirePhoneOtp && !phoneVerifiedToken && (
            <p className="text-[11px] text-center" style={{ color: 'var(--text-muted)' }}>
              Tap <strong>Send OTP</strong> and <strong>Verify OTP</strong> above to enable account creation.
            </p>
          )}

          <button
            type="submit"
            disabled={
              loading ||
              (mode === 'register' &&
                ((requirePhoneOtp && !phoneVerifiedToken) ||
                  !acceptedTerms ||
                  (role === 'supplier' && !allowShopVisits)))
            }
            className="btn-primary w-full min-h-[46px] rounded-xl text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <span>{loading ? 'Please wait...' : mode === 'login' ? t.signIn : t.createAccount}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        {/* Single Demo Mode Entry -> Expands 3 Role Options on Click */}
        <div className="pt-4 border-t" style={{ borderColor: 'var(--border-color)' }}>
          {!showDemoOptions ? (
            <button
              type="button"
              disabled={loading}
              onClick={() => setShowDemoOptions(true)}
              className="w-full min-h-[44px] px-4 rounded-xl border text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-90 transition"
              style={{
                borderColor: 'var(--border-strong)',
                backgroundColor: 'var(--bg-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <span>Try Demo Mode</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                  How would you like to continue?
                </p>
                <button
                  type="button"
                  onClick={() => setShowDemoOptions(false)}
                  className="text-xs hover:underline"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleDemoLogin('buyer')}
                  className="min-h-[44px] px-3 py-2.5 rounded-lg border text-xs font-medium text-left hover:opacity-90 transition"
                  style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}
                >
                  <div className="font-semibold">Demo Buyer</div>
                  <div className="opacity-70">Ananya Deshmukh</div>
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleDemoLogin('supplier', 0)}
                  className="min-h-[44px] px-3 py-2.5 rounded-lg border text-xs font-medium text-left hover:opacity-90 transition"
                  style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}
                >
                  <div className="font-semibold">Pro Supplier</div>
                  <div className="opacity-70">Sharma Industrial</div>
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleDemoLogin('supplier', 1)}
                  className="min-h-[44px] px-3 py-2.5 rounded-lg border text-xs font-medium text-left hover:opacity-90 transition"
                  style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}
                >
                  <div className="font-semibold">Free Trial Shop</div>
                  <div className="opacity-70">Kaveri (3/5 leads)</div>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {isPage ? (
        innerCard
      ) : (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="auth-modal-title"
        >
          {innerCard}
        </div>
      )}

      <LocationPermissionModal
        open={permDeniedOpen}
        retrying={locating}
        onRetry={() => autoDetectLocation(false)}
        onClose={() => setPermDeniedOpen(false)}
      />

      {showTermsModal && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="terms-modal-title"
        >
          <div className="surface-card w-full max-w-lg max-h-[85dvh] rounded-2xl shadow-2xl overflow-hidden flex flex-col">
            <div
              className="px-5 py-4 border-b flex items-center justify-between gap-3"
              style={{ borderColor: 'var(--border-color)' }}
            >
              <h2 id="terms-modal-title" className="text-base font-bold">
                Terms &amp; Conditions
              </h2>
              <button
                type="button"
                onClick={() => setShowTermsModal(false)}
                aria-label="Close terms"
                className="p-1.5 rounded-lg hover:opacity-75"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-3 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              <p>
                Welcome to <strong style={{ color: 'var(--text-primary)' }}>Vocal for Local Mart</strong>. By creating an account, you agree to the following terms:
              </p>
              <p>
                <strong style={{ color: 'var(--text-primary)' }}>1. Accurate Account Information:</strong> You agree to provide accurate contact details (including a valid mobile number and email address) and to upload genuine shop images if registering as a supplier.
              </p>
              <p>
                <strong style={{ color: 'var(--text-primary)' }}>2. Marketplace Conduct:</strong> Buyers and suppliers must communicate respectfully, submit honest bids and requests, and avoid spam, fraud, or prohibited listings across all categories (including goods, services, cabs, and co-passenger rides).
              </p>
              <p>
                <strong style={{ color: 'var(--text-primary)' }}>3. Direct Contact &amp; Safety:</strong> Sharing your phone number directly is optional. Vocal for Local Mart connects local parties but is not a party to off-platform transactions, deliveries, or travel arrangements. Please verify details independently before paying or travelling.
              </p>
              <p>
                <strong style={{ color: 'var(--text-primary)' }}>4. Subscriptions, Leads &amp; Ads:</strong> Suppliers receive free trial leads and can watch sponsor videos for bonus leads or upgrade to paid plans. Buyer requests may display a short sponsor ad before broadcasting to keep the platform accessible.
              </p>
              <p>
                <strong style={{ color: 'var(--text-primary)' }}>5. Moderation &amp; Privacy:</strong> Administrators may suspend accounts or remove posts that violate these rules. Your data is handled as described in our Privacy Policy.
              </p>
            </div>
            <div className="px-5 py-3.5 border-t flex items-center justify-end gap-2" style={{ borderColor: 'var(--border-color)' }}>
              <button
                type="button"
                onClick={() => setShowTermsModal(false)}
                className="min-h-[38px] px-4 rounded-xl border text-xs font-medium"
                style={{ borderColor: 'var(--border-color)' }}
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  setAcceptedTerms(true);
                  setShowTermsModal(false);
                }}
                className="btn-primary min-h-[38px] px-4 rounded-xl text-xs font-semibold"
              >
                I Accept
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
