import React, { useState } from 'react';
import {
  Sun,
  Moon,
  Globe,
  Bell,
  Download,
  Upload,
  Trash2,
  Check,
  MapPin,
  Navigation,
  ShieldCheck,
  Building2,
  ExternalLink,
} from 'lucide-react';
import type { GeoLocation, LanguageCode, ThemeId, User } from '../types';
import { CATEGORIES, LANGUAGES, THEMES } from '../lib/themes';
import { isPermissionDeniedError, requestCurrentLocation, reverseGeocodeCoords } from '../lib/location';
import { apiRequest, fileToDataUrl } from '../lib/api';
import { requestMobileNotificationPermission, showMobileNotification } from '../lib/notifications';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { TranslationDict } from '../lib/i18n';
import { LocationPermissionModal } from './LocationPermissionModal';
import { LocationMapPicker } from './LocationMapPicker';
import { DownloadAppSection } from './DownloadAppSection';

interface SettingsViewProps {
  user: User | null;
  categories?: string[];
  darkMode: boolean;
  theme: ThemeId;
  language: LanguageCode;
  t: TranslationDict;
  onToggleDark: (dark: boolean) => void;
  onSelectTheme: (theme: ThemeId) => void;
  onSelectLanguage: (lang: LanguageCode) => void;
  onUserUpdate: (u: User) => void;
  onOpenAdmin?: () => void;
  onToast: (title: string, body: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  user,
  categories = CATEGORIES,
  darkMode,
  theme,
  language,
  t,
  onToggleDark,
  onSelectTheme,
  onSelectLanguage,
  onUserUpdate,
  onOpenAdmin,
  onToast,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  const [radiusKm, setRadiusKm] = useState(user?.supplierProfile?.operatingRadiusKm ?? 25);
  const [location, setLocation] = useState<GeoLocation>(
    user?.location || { city: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lng: 77.5946 }
  );
  const [locating, setLocating] = useState(false);
  const [permDeniedOpen, setPermDeniedOpen] = useState(false);
  const [businessName, setBusinessName] = useState(user?.supplierProfile?.businessName || '');
  const [category, setCategory] = useState(user?.supplierProfile?.category || CATEGORIES[0]);
  const [gstNumber, setGstNumber] = useState(user?.supplierProfile?.gstNumber || '');
  const [website, setWebsite] = useState(user?.supplierProfile?.website || '');
  const [description, setDescription] = useState(user?.supplierProfile?.description || '');
  const [shopImages, setShopImages] = useState<string[]>(user?.supplierProfile?.shopImages || []);
  const [allowDirectCalls, setAllowDirectCalls] = useState(user?.supplierProfile?.allowDirectCalls ?? true);
  const [allowShopVisits, setAllowShopVisits] = useState(user?.supplierProfile?.allowShopVisits !== false);

  const [prefs, setPrefs] = useState(
    user?.notificationPrefs || {
      pushEnabled: true,
      emailEnabled: true,
      newLeads: true,
      messages: true,
      bidUpdates: true,
      subscriptionAlerts: true,
      minBudget: 0,
    }
  );
  const [saving, setSaving] = useState(false);

  const handleRequestPushPermission = async () => {
    const permission = await requestMobileNotificationPermission();
    if (permission === 'unsupported') {
      onToast('Push Alerts', 'In-app real-time alerts are enabled. Browser notifications are unavailable here.');
      return;
    }
    if (permission === 'granted') {
      setPrefs((p) => ({ ...p, pushEnabled: true }));
      onToast('Mobile Notifications Active', 'You will receive instant alerts for new requests and messages.');
      await showMobileNotification({
        title: 'Vocal for Local Mart',
        body: 'Mobile notifications are now enabled for new requests and messages.',
        linkTab: 'requests',
      });
    } else {
      onToast('Permission Blocked', 'Notifications blocked in browser settings. In-app alerts remain active.');
    }
  };

  const handleAddShopImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    for (const file of files) {
      if (!file.type.startsWith('image/') || file.size > 3.5 * 1024 * 1024) continue;
      const dataUrl = await fileToDataUrl(file);
      setShopImages((prev) => [...prev, dataUrl].slice(0, 8));
    }
    e.target.value = '';
  };

  const handleSave = async () => {
    if (!user) return;
    if (user.role === 'supplier' && shopImages.length < 3) {
      onToast('Images Required', 'Suppliers must keep at least 3 shop images uploaded.');
      return;
    }
    setSaving(true);
    try {
      const res = await apiRequest<{ user: User }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          location: {
            city: location.city.trim() || 'Bengaluru',
            state: location.state.trim() || 'Karnataka',
            lat: location.lat,
            lng: location.lng,
            address: location.address?.trim() || '',
          },
          notificationPrefs: prefs,
          ...(user.role === 'supplier'
            ? {
                supplierUpdate: {
                  businessName,
                  category,
                  gstNumber,
                  website: website.trim(),
                  description,
                  operatingRadiusKm: radiusKm,
                  allowDirectCalls,
                  allowShopVisits,
                  shopImages,
                },
              }
            : {}),
        }),
      });
      onUserUpdate(res.user);
      onToast('Preferences Saved', 'Your radius, shop profile, and alert settings have been updated.');
    } catch (err) {
      onToast('Save Failed', err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">{t.navSettings}</h1>
        <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>
          Customize language, light/dark mode, theme colors, notifications, and business radius
        </p>
      </div>

      {/* Light / Dark Mode + 5 Curated Themes */}
      <section className="surface-card rounded-2xl p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold">{t.chooseTheme}</h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Switch between light and dark mode and pick from 5 tailored themes
            </p>
          </div>
          <div className="inline-flex p-1 rounded-xl surface-subtle shrink-0">
            <button
              type="button"
              onClick={() => onToggleDark(false)}
              className={`min-h-[38px] px-4 rounded-lg text-xs font-medium flex items-center gap-1.5 transition ${
                !darkMode ? 'shadow-sm' : 'opacity-70'
              }`}
              style={!darkMode ? { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' } : undefined}
            >
              <Sun className="w-3.5 h-3.5" />
              {t.lightMode}
            </button>
            <button
              type="button"
              onClick={() => onToggleDark(true)}
              className={`min-h-[38px] px-4 rounded-lg text-xs font-medium flex items-center gap-1.5 transition ${
                darkMode ? 'shadow-sm' : 'opacity-70'
              }`}
              style={darkMode ? { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' } : undefined}
            >
              <Moon className="w-3.5 h-3.5" />
              {t.darkMode}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {THEMES.map((th) => {
            const active = theme === th.id;
            return (
              <button
                key={th.id}
                type="button"
                onClick={() => onSelectTheme(th.id)}
                className="text-left p-3.5 rounded-xl border transition space-y-2.5"
                style={{
                  borderColor: active ? 'var(--accent)' : 'var(--border-color)',
                  backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                }}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center -space-x-1.5">
                    {th.swatches.map((hex, i) => (
                      <span
                        key={i}
                        className="w-6 h-6 rounded-full border-2"
                        style={{ backgroundColor: hex, borderColor: 'var(--bg-surface)' }}
                      />
                    ))}
                  </div>
                  {active && <Check className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-text)' }} />}
                </div>
                <div>
                  <div className="text-xs font-semibold">{th.name}</div>
                  <div className="text-[11px] leading-snug mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    {th.subtitle}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Multi-Language Selector */}
      <section className="surface-card rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Globe className="w-4 h-4" style={{ color: 'var(--accent-text)' }} />
          <h2 className="text-base font-semibold">{t.language}</h2>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {LANGUAGES.map((lang) => {
            const active = language === lang.code;
            return (
              <button
                key={lang.code}
                type="button"
                onClick={() => onSelectLanguage(lang.code)}
                className="min-h-[48px] px-4 py-2.5 rounded-xl border text-left transition flex items-center justify-between"
                style={{
                  borderColor: active ? 'var(--accent)' : 'var(--border-color)',
                  backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                }}
              >
                <div>
                  <div className="text-sm font-semibold">{lang.native}</div>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{lang.label}</div>
                </div>
                {active && <Check className="w-4 h-4" style={{ color: 'var(--accent-text)' }} />}
              </button>
            );
          })}
        </div>
      </section>

      {/* Mobile App Download (Android & iOS) */}
      <DownloadAppSection />

      {/* Admin Control Panel Access */}
      {onOpenAdmin && (
        <section className="surface-card rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' }}
            >
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold">Admin Control Panel</h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                Manage site maintenance mode, user access, supplier verification, categories, Google Sheets ad tracking, and broadcast notifications
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenAdmin}
            className="btn-primary min-h-[40px] px-4 rounded-xl text-xs font-semibold shrink-0"
          >
            {user?.isAdmin ? 'Open Admin Panel' : 'Admin Sign In'}
          </button>
        </section>
      )}

      {/* Account Preferences: Notifications + Operating Radius + Shop Images */}
      {user && (
        <section className="surface-card rounded-2xl p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4" style={{ color: 'var(--accent-text)' }} />
              <h2 className="text-base font-semibold">{t.notifications} & Radius</h2>
            </div>
            <button
              type="button"
              onClick={handleRequestPushPermission}
              className="min-h-[38px] px-3.5 rounded-lg border text-xs font-medium"
              style={{ borderColor: 'var(--border-color)' }}
            >
              {t.enablePush}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              { key: 'newLeads', label: 'Instant new lead alerts in my radius' },
              { key: 'messages', label: 'Direct chat messages & offers' },
              { key: 'bidUpdates', label: 'Bid acceptances & updates' },
              { key: 'subscriptionAlerts', label: 'Free lead limit & renewal reminders' },
              { key: 'emailEnabled', label: 'Email digest summaries' },
            ].map((item) => (
              <label
                key={item.key}
                className="flex items-center gap-3 p-3.5 rounded-xl border cursor-pointer"
                style={{ borderColor: 'var(--border-color)' }}
              >
                <input
                  type="checkbox"
                  checked={Boolean(prefs[item.key as keyof typeof prefs])}
                  onChange={(e) => setPrefs((p) => ({ ...p, [item.key]: e.target.checked }))}
                  className="w-4 h-4 accent-current"
                  style={{ color: 'var(--accent)' }}
                />
                <span className="text-xs font-medium">{item.label}</span>
              </label>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t" style={{ borderColor: 'var(--border-color)' }}>
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Detected City / Location
                </label>
                <button
                  type="button"
                  disabled={locating}
                  onClick={async () => {
                    setLocating(true);
                    try {
                      const geo = await requestCurrentLocation();
                      setLocation(geo);
                      setPermDeniedOpen(false);
                      onToast('Location Detected', `${geo.city}, ${geo.state}`);
                    } catch (err) {
                      if (isPermissionDeniedError(err)) {
                        setPermDeniedOpen(true);
                      } else {
                        onToast('Location Error', err instanceof Error ? err.message : 'Unable to detect location.');
                      }
                    } finally {
                      setLocating(false);
                    }
                  }}
                  className="text-xs font-medium inline-flex items-center gap-1 hover:underline"
                  style={{ color: 'var(--accent-text)' }}
                >
                  <Navigation className="w-3 h-3" />
                  {locating ? 'Detecting...' : 'Auto Detect'}
                </button>
              </div>
              <input
                value={location.city}
                onChange={(e) => setLocation((prev) => ({ ...prev, city: e.target.value }))}
                placeholder="Auto-detected city"
                className="input-field w-full rounded-lg px-3.5 py-2.5 text-sm min-h-[42px]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                Minimum Lead Budget Alert (₹)
              </label>
              <input
                type="number"
                min={0}
                value={prefs.minBudget || 0}
                onChange={(e) => setPrefs((p) => ({ ...p, minBudget: Number(e.target.value) || 0 }))}
                className="input-field w-full rounded-lg px-3.5 py-2.5 text-sm font-mono-num min-h-[42px]"
              />
            </div>
          </div>

          {user.role === 'supplier' && user.supplierProfile && (
            <div className="space-y-4 pt-4 border-t" style={{ borderColor: 'var(--border-color)' }}>
              <div className="flex items-center gap-2 text-sm font-semibold">
                <MapPin className="w-4 h-4" style={{ color: 'var(--accent-text)' }} />
                <span>{t.operatingRadius}: <span className="font-mono-num">{radiusKm} km</span></span>
              </div>
              <input
                type="range"
                min={5}
                max={300}
                step={5}
                value={radiusKm}
                onChange={(e) => setRadiusKm(Number(e.target.value))}
                className="w-full accent-current"
                style={{ color: 'var(--accent)' }}
              />

              <div className="flex items-center gap-2 text-sm font-semibold pt-2">
                <Building2 className="w-4 h-4" style={{ color: 'var(--accent-text)' }} />
                <span>Company Details &amp; Shop Location</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="Business / Shop Name"
                  className="input-field rounded-lg px-3.5 py-2.5 text-sm min-h-[42px]"
                />
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="input-field rounded-lg px-3 py-2.5 text-sm min-h-[42px]"
                >
                  {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  value={gstNumber}
                  onChange={(e) => setGstNumber(e.target.value)}
                  placeholder="GST Number (optional)"
                  className="input-field rounded-lg px-3.5 py-2.5 text-sm min-h-[42px]"
                />
                <input
                  value={location.address || ''}
                  onChange={(e) => setLocation((prev) => ({ ...prev, address: e.target.value }))}
                  placeholder="Exact Shop Address / Landmark"
                  className="input-field rounded-lg px-3.5 py-2.5 text-sm min-h-[42px]"
                />
              </div>

              <input
                type="text"
                inputMode="url"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="Website (optional) — e.g. https://yourshop.com"
                className="input-field w-full rounded-lg px-3.5 py-2.5 text-sm min-h-[42px]"
              />

              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe your company, products, hours, or wholesale strengths..."
                className="input-field w-full rounded-lg px-3.5 py-2.5 text-sm"
              />

              <div className="p-3.5 rounded-xl border space-y-2.5" style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5" style={{ color: 'var(--accent-text)' }} />
                    Exact Shop Map Pin (for Direct Navigation)
                  </span>
                  {Number.isFinite(location.lat) && Number.isFinite(location.lng) && (
                    <a
                      href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${location.lat},${location.lng}`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] font-medium inline-flex items-center gap-1 hover:underline"
                      style={{ color: 'var(--accent-text)' }}
                    >
                      <ExternalLink className="w-3 h-3" />
                      Test in Google Maps
                    </a>
                  )}
                </div>
                <LocationMapPicker
                  lat={location.lat}
                  lng={location.lng}
                  rangeKm={radiusKm}
                  onSelect={async (newLat, newLng) => {
                    setLocation((prev) => ({ ...prev, lat: newLat, lng: newLng }));
                    const geo = await reverseGeocodeCoords(newLat, newLng);
                    setLocation((prev) => ({
                      ...prev,
                      lat: newLat,
                      lng: newLng,
                      city: geo.city || prev.city,
                      state: geo.state || prev.state,
                      address: prev.address || geo.address || '',
                    }));
                  }}
                />
              </div>

              <div className="space-y-2.5">
                <label className="flex items-start gap-3 cursor-pointer text-xs">
                  <input
                    type="checkbox"
                    checked={allowShopVisits}
                    onChange={(e) => setAllowShopVisits(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-current shrink-0"
                    style={{ color: 'var(--accent)' }}
                  />
                  <span>
                    <strong>Allow buyers to visit my shop directly to purchase</strong> (shows my exact shop location and navigation link to nearby buyers)
                  </span>
                </label>

                <label className="flex items-center gap-3 cursor-pointer text-xs">
                  <input
                    type="checkbox"
                    checked={allowDirectCalls}
                    onChange={(e) => setAllowDirectCalls(e.target.checked)}
                    className="w-4 h-4 accent-current shrink-0"
                    style={{ color: 'var(--accent)' }}
                  />
                  <span>Allow buyers to call directly after quote submission</span>
                </label>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold">{t.shopImagesMin}</span>
                  <span className="text-xs font-mono-num" style={{ color: shopImages.length >= 3 ? 'var(--success)' : 'var(--danger)' }}>
                    {shopImages.length} uploaded
                  </span>
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                  {shopImages.map((img, i) => (
                    <div key={i} className="relative aspect-[4/3] rounded-lg overflow-hidden border" style={{ borderColor: 'var(--border-color)' }}>
                      <img src={img} alt={`Shop ${i + 1}`} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                      {shopImages.length > 3 && (
                        <button
                          type="button"
                          onClick={() => setShopImages((prev) => prev.filter((_, idx) => idx !== i))}
                          className="absolute top-1 right-1 p-1 rounded bg-black/70 text-white"
                          aria-label="Remove shop photo"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                  <label className="aspect-[4/3] rounded-lg border-2 border-dashed flex flex-col items-center justify-center cursor-pointer text-[11px] gap-1" style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-subtle)' }}>
                    <Upload className="w-4 h-4" />
                    Add Photo
                    <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={handleAddShopImage} className="hidden" />
                  </label>
                </div>
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="btn-primary min-h-[44px] px-6 rounded-xl text-sm font-semibold"
          >
            {saving ? 'Saving...' : t.savePreferences}
          </button>
        </section>
      )}

      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4" role="dialog" aria-modal="true">
          <div className="surface-card w-full max-w-sm rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-semibold">Install on iPhone / iPad</h3>
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              Tap the <strong>Share</strong> button in Safari, then choose <strong>Add to Home Screen</strong>.
            </p>
            <button onClick={() => setShowIOSGuide(false)} className="btn-primary w-full min-h-[42px] rounded-xl text-sm font-semibold">
              Close
            </button>
          </div>
        </div>
      )}

      <LocationPermissionModal
        open={permDeniedOpen}
        retrying={locating}
        onRetry={async () => {
          setLocating(true);
          try {
            const geo = await requestCurrentLocation();
            setLocation(geo);
            setPermDeniedOpen(false);
            onToast('Location Detected', `${geo.city}, ${geo.state}`);
          } catch (err) {
            if (!isPermissionDeniedError(err)) {
              setPermDeniedOpen(false);
              onToast('Location Error', err instanceof Error ? err.message : 'Unable to detect location.');
            }
          } finally {
            setLocating(false);
          }
        }}
        onClose={() => setPermDeniedOpen(false)}
      />
    </div>
  );
};
