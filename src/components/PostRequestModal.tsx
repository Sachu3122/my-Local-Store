import React, { useEffect, useState } from 'react';
import {
  X,
  Image as ImageIcon,
  Video,
  Trash2,
  MapPin,
  Phone,
  ShieldCheck,
  Navigation,
  PlayCircle,
  CheckCircle2,
} from 'lucide-react';
import type { MediaAttachment, ProductRequest, User } from '../types';
import { CATEGORIES, RIDE_CATEGORIES } from '../lib/themes';
import { isPermissionDeniedError, requestCurrentLocation, reverseGeocodeCoords } from '../lib/location';
import { apiRequest, fileToDataUrl } from '../lib/api';
import { requestMobileNotificationPermission, showMobileNotification } from '../lib/notifications';
import type { TranslationDict } from '../lib/i18n';
import { LocationMapPicker } from './LocationMapPicker';
import { LocationPermissionModal } from './LocationPermissionModal';
import { RewardAdModal } from './RewardAdModal';

interface PostRequestModalProps {
  open: boolean;
  user: User;
  categories?: string[];
  requireVideoAdApproval?: boolean;
  t: TranslationDict;
  onClose: () => void;
  onCreated: (request: ProductRequest, notifiedSuppliers: number) => void;
}

export const PostRequestModal: React.FC<PostRequestModalProps> = ({
  open,
  user,
  categories = CATEGORIES,
  requireVideoAdApproval = true,
  t,
  onClose,
  onCreated,
}) => {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Others');
  const [description, setDescription] = useState('');
  const [quantity, setQuantity] = useState('');
  // Optional Cab / Vacant Car / Co-Passenger Ride fields
  const [rideFrom, setRideFrom] = useState('');
  const [rideTo, setRideTo] = useState('');
  const [rideDateTime, setRideDateTime] = useState('');
  const [rideSeats, setRideSeats] = useState('');
  const [rideVehicle, setRideVehicle] = useState('');
  const [rangeKm, setRangeKm] = useState(25);
  const [city, setCity] = useState(user.location.city || 'Bengaluru');
  const [stateName, setStateName] = useState(user.location.state || 'Karnataka');
  const [lat, setLat] = useState(user.location.lat ?? 12.9716);
  const [lng, setLng] = useState(user.location.lng ?? 77.5946);
  const [address, setAddress] = useState(user.location.address || '');
  const [locStatus, setLocStatus] = useState('');
  const [locating, setLocating] = useState(false);
  const [permDeniedOpen, setPermDeniedOpen] = useState(false);

  const [sharePhoneDirectly, setSharePhoneDirectly] = useState(false);
  const [allowInAppCalls, setAllowInAppCalls] = useState(true);

  // Separate Photo and Video upload states
  const [photos, setPhotos] = useState<MediaAttachment[]>([]);
  const [videos, setVideos] = useState<MediaAttachment[]>([]);
  const [videoAdToken, setVideoAdToken] = useState<string | null>(null);
  const [showAdModal, setShowAdModal] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const detectCurrentLocation = React.useCallback(async (silent = false) => {
    setLocating(true);
    if (!silent) setLocStatus('Requesting location permission...');
    try {
      const geo = await requestCurrentLocation();
      setLat(geo.lat);
      setLng(geo.lng);
      setCity(geo.city);
      setStateName(geo.state);
      if (geo.address) setAddress(geo.address);
      setLocStatus(`Current location detected: ${geo.city}, ${geo.state}.`);
      setPermDeniedOpen(false);
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        setPermDeniedOpen(true);
      }
      setLocStatus(
        err instanceof Error
          ? `${err.message} Tap the map to pin your exact location.`
          : 'Tap the map to pick your location.'
      );
    } finally {
      setLocating(false);
    }
  }, []);

  // Automatically ask for current location when modal opens
  useEffect(() => {
    if (open) {
      setError('');
      detectCurrentLocation(true);
    }
  }, [open, detectCurrentLocation]);

  if (!open) return null;

  const handleMapSelect = async (newLat: number, newLng: number) => {
    setLat(newLat);
    setLng(newLng);
    setLocStatus('Updating pinned city...');
    const geo = await reverseGeocodeCoords(newLat, newLng);
    setCity(geo.city);
    setStateName(geo.state);
    if (geo.address) setAddress(geo.address);
    setLocStatus(`Pinned on map: ${geo.city}, ${geo.state}.`);
  };

  const handleRangeInputChange = (raw: string) => {
    const n = Number(raw);
    if (!Number.isFinite(n)) return;
    setRangeKm(Math.max(1, Math.min(500, Math.round(n))));
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    setError('');
    try {
      const additions: MediaAttachment[] = [];
      for (const file of files) {
        if (!file.type.startsWith('image/')) {
          setError('Photos field accepts JPG, PNG, or WebP images only.');
          continue;
        }
        if (file.size > 3.5 * 1024 * 1024) {
          setError('Each photo must be under 3.5 MB.');
          continue;
        }
        const dataUrl = await fileToDataUrl(file);
        additions.push({ url: dataUrl, type: 'image', name: file.name });
      }
      setPhotos((prev) => [...prev, ...additions].slice(0, 6));
    } catch {
      setError('Failed to read selected photo.');
    }
    e.target.value = '';
  };

  const handleVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    setError('');
    try {
      const additions: MediaAttachment[] = [];
      for (const file of files) {
        if (!file.type.startsWith('video/')) {
          setError('Videos field accepts MP4 or WebM video files only.');
          continue;
        }
        if (file.size > 9 * 1024 * 1024) {
          setError('Each video must be under 9 MB.');
          continue;
        }
        const dataUrl = await fileToDataUrl(file);
        additions.push({ url: dataUrl, type: 'video', name: file.name });
      }
      if (additions.length > 0) {
        setVideos((prev) => [...prev, ...additions].slice(0, 4));
        setVideoAdToken(null);
      }
    } catch {
      setError('Failed to read selected video.');
    }
    e.target.value = '';
  };

  const pendingAutoSubmitRef = React.useRef(false);

  const submitRequest = async (adToken?: string | null) => {
    const resolvedCity = city.trim() || user.location.city || 'Bengaluru';
    const resolvedState = stateName.trim() || user.location.state || 'Karnataka';
    // Append structured ride/vacant-car details when a cab/co-passenger category is chosen
    const rideLines: string[] = [];
    if (RIDE_CATEGORIES.has(category)) {
      if (rideFrom.trim() || rideTo.trim()) {
        rideLines.push(`Route: ${rideFrom.trim() || 'Pickup TBD'} → ${rideTo.trim() || 'Drop TBD'}`);
      }
      if (rideDateTime.trim()) rideLines.push(`Departure: ${rideDateTime.replace('T', ' ')}`);
      if (rideSeats.trim()) rideLines.push(`Vacant Seats: ${rideSeats.trim()}`);
      if (rideVehicle.trim()) rideLines.push(`Vehicle: ${rideVehicle.trim()}`);
    }
    const fullDescription = [description.trim(), rideLines.join(' | ')].filter(Boolean).join('\n');
    const tokenToSend = adToken ?? videoAdToken;

    setLoading(true);
    try {
      // Request mobile OS notification permission when posting so the user receives instant bid alerts
      await requestMobileNotificationPermission();

      const res = await apiRequest<{ request: ProductRequest; notifiedSuppliers: number }>('/api/requests', {
        method: 'POST',
        body: JSON.stringify({
          title,
          category: category || 'Others',
          description: fullDescription,
          quantity: quantity.trim() || (rideSeats.trim() ? `${rideSeats.trim()} seat(s)` : ''),
          rangeKm,
          location: {
            city: resolvedCity,
            state: resolvedState,
            lat,
            lng,
            address,
          },
          media: [...photos, ...videos],
          sharePhoneDirectly,
          allowInAppCalls,
          ...(tokenToSend ? { videoAdToken: tokenToSend } : {}),
        }),
      });
      await showMobileNotification({
        title: 'Request posted & broadcast',
        body: `"${res.request.title}" sent to ${res.notifiedSuppliers} nearby supplier${res.notifiedSuppliers === 1 ? '' : 's'}.`,
        linkTab: 'requests',
        relatedId: res.request.id,
      });
      setTitle('');
      setCategory('Others');
      setDescription('');
      setQuantity('');
      setRideFrom('');
      setRideTo('');
      setRideDateTime('');
      setRideSeats('');
      setRideVehicle('');
      setPhotos([]);
      setVideos([]);
      setVideoAdToken(null);
      onCreated(res.request, res.notifiedSuppliers);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to post request.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (requireVideoAdApproval && !videoAdToken) {
      pendingAutoSubmitRef.current = true;
      setShowAdModal(true);
      return;
    }
    await submitRequest();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="surface-card w-full sm:max-w-2xl max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl shadow-2xl">
        <div
          className="sticky top-0 z-20 flex items-center justify-between px-6 py-4 border-b"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        >
          <div>
            <h2 className="text-lg font-semibold">{t.postRequest}</h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Verified suppliers inside your selected radius receive instant alerts
            </p>
          </div>
          <button
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:opacity-75"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {error && (
            <div
              className="px-4 py-3 rounded-lg text-sm border"
              style={{ backgroundColor: 'var(--danger-soft)', borderColor: 'var(--danger)', color: 'var(--danger)' }}
            >
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              Product / Requirement Title
            </label>
            <input
              required
              minLength={3}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., 200 Custom Printed Cotton Tote Bags"
              className="input-field w-full rounded-lg px-3.5 py-2.5 text-sm min-h-[44px]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                Category <span style={{ color: 'var(--text-muted)' }}>(optional, defaults to Others)</span>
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
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                Quantity / Volume <span style={{ color: 'var(--text-muted)' }}>(optional)</span>
              </label>
              <input
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder="e.g., 200 units, 50 kg, 100 m"
                className="input-field w-full rounded-lg px-3.5 py-2.5 text-sm min-h-[44px]"
              />
            </div>
          </div>

          {/* Dedicated optional fields for Cabs / Car Taxi / Vacant Car Co-Passenger Rides */}
          {RIDE_CATEGORIES.has(category) && (
            <div className="p-4 rounded-xl surface-subtle space-y-3 border" style={{ borderColor: 'var(--accent)' }}>
              <div className="text-xs font-semibold" style={{ color: 'var(--accent-text)' }}>
                Trip / Vacant Car Co-Passenger Details (optional)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  value={rideFrom}
                  onChange={(e) => setRideFrom(e.target.value)}
                  placeholder="From / Pickup Location"
                  className="input-field w-full rounded-lg px-3 py-2 text-sm min-h-[40px]"
                />
                <input
                  value={rideTo}
                  onChange={(e) => setRideTo(e.target.value)}
                  placeholder="To / Drop Destination"
                  className="input-field w-full rounded-lg px-3 py-2 text-sm min-h-[40px]"
                />
                <input
                  type="datetime-local"
                  value={rideDateTime}
                  onChange={(e) => setRideDateTime(e.target.value)}
                  aria-label="Departure date and time"
                  className="input-field w-full rounded-lg px-3 py-2 text-sm min-h-[40px]"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={rideSeats}
                    onChange={(e) => setRideSeats(e.target.value)}
                    placeholder="Seats"
                    className="input-field w-full rounded-lg px-3 py-2 text-sm min-h-[40px]"
                  />
                  <input
                    value={rideVehicle}
                    onChange={(e) => setRideVehicle(e.target.value)}
                    placeholder="Car / SUV / Cab"
                    className="input-field w-full rounded-lg px-3 py-2 text-sm min-h-[40px]"
                  />
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              Description & Specifications <span style={{ color: 'var(--text-muted)' }}>(optional)</span>
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Share dimensions, materials, brand preference, or delivery deadline..."
              className="input-field w-full rounded-lg px-3.5 py-2.5 text-sm"
            />
          </div>

          {/* Supplier Search Range (Slider + Direct Numeric Input) */}
          <div className="p-4 rounded-xl space-y-4 surface-subtle">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <MapPin className="w-4 h-4" style={{ color: 'var(--accent-text)' }} />
                <span>Supplier Search Range</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={rangeKm}
                  onChange={(e) => handleRangeInputChange(e.target.value)}
                  aria-label="Supplier search range in kilometers"
                  className="input-field w-20 rounded-lg px-2.5 py-1.5 text-sm font-mono-num text-right min-h-[36px]"
                />
                <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>km</span>
              </div>
            </div>

            <input
              type="range"
              min={1}
              max={250}
              step={1}
              value={Math.min(250, rangeKm)}
              onChange={(e) => setRangeKm(Number(e.target.value))}
              className="w-full accent-current"
              style={{ color: 'var(--accent)' }}
            />
            <div className="flex justify-between text-[11px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
              <span>1 km</span>
              <span>25 km</span>
              <span>100 km</span>
              <span>250+ km</span>
            </div>

            {/* Auto Location + City Select + Interactive Map Picker */}
            <div className="pt-2 border-t space-y-3" style={{ borderColor: 'var(--border-color)' }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold">Delivery / Search Location</span>
                <button
                  type="button"
                  onClick={() => detectCurrentLocation(false)}
                  disabled={locating}
                  className="min-h-[34px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-85 transition"
                  style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-surface)', color: 'var(--accent-text)' }}
                >
                  <Navigation className="w-3.5 h-3.5" />
                  {locating ? 'Locating...' : 'Use Current Location'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                    Detected City
                  </label>
                  <input
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Auto-detected city"
                    className="input-field w-full rounded-lg px-3 py-2 text-sm min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                    Street / Area / Landmark (optional)
                  </label>
                  <input
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Neighborhood or landmark"
                    className="input-field w-full rounded-lg px-3 py-2 text-sm min-h-[40px]"
                  />
                </div>
              </div>

              {locStatus && (
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {locStatus}
                </p>
              )}

              <LocationMapPicker
                lat={lat}
                lng={lng}
                rangeKm={rangeKm}
                onSelect={handleMapSelect}
              />
            </div>
          </div>

          {/* Separate Photos Upload Field */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-semibold flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5" style={{ color: 'var(--accent-text)' }} />
                Product Photos <span className="font-normal" style={{ color: 'var(--text-muted)' }}>(optional, up to 6)</span>
              </label>
              <span className="text-xs font-mono-num" style={{ color: 'var(--text-muted)' }}>{photos.length}/6</span>
            </div>
            <label
              className="flex flex-col items-center justify-center border-2 border-dashed rounded-xl py-4 px-4 cursor-pointer hover:opacity-90 transition"
              style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-subtle)' }}
            >
              <ImageIcon className="w-5 h-5 mb-1" style={{ color: 'var(--accent-text)' }} />
              <span className="text-xs font-medium">Upload reference photos</span>
              <span className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                JPG, PNG, or WebP · Max 3.5 MB each
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                onChange={handlePhotoUpload}
                className="hidden"
              />
            </label>
            {photos.length > 0 && (
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 mt-3">
                {photos.map((item, idx) => (
                  <div key={idx} className="relative aspect-[4/3] rounded-lg overflow-hidden border" style={{ borderColor: 'var(--border-color)' }}>
                    <img src={item.url} alt={item.name} className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute top-1 right-1 p-1 rounded-md bg-black/70 text-white"
                      aria-label="Remove photo"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Separate Videos Upload Field */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-semibold flex items-center gap-1.5">
                <Video className="w-3.5 h-3.5" style={{ color: 'var(--accent-text)' }} />
                Product Videos <span className="font-normal" style={{ color: 'var(--text-muted)' }}>(optional, up to 4)</span>
              </label>
              <span className="text-xs font-mono-num" style={{ color: 'var(--text-muted)' }}>{videos.length}/4</span>
            </div>
            <label
              className="flex flex-col items-center justify-center border-2 border-dashed rounded-xl py-4 px-4 cursor-pointer hover:opacity-90 transition"
              style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-subtle)' }}
            >
              <Video className="w-5 h-5 mb-1" style={{ color: 'var(--accent-text)' }} />
              <span className="text-xs font-medium">Upload short product videos</span>
              <span className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                MP4 or WebM · Max 9 MB each
              </span>
              <input
                type="file"
                accept="video/mp4,video/webm"
                multiple
                onChange={handleVideoUpload}
                className="hidden"
              />
            </label>
            {videos.length > 0 && (
              <div className="space-y-3 mt-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {videos.map((item, idx) => (
                    <div key={idx} className="relative rounded-lg overflow-hidden border bg-black" style={{ borderColor: 'var(--border-color)' }}>
                      <video src={item.url} controls className="w-full h-36 object-cover" />
                      <button
                        type="button"
                        onClick={() => {
                          setVideos((prev) => {
                            const next = prev.filter((_, i) => i !== idx);
                            if (next.length === 0) setVideoAdToken(null);
                            return next;
                          });
                        }}
                        className="absolute top-1.5 right-1.5 p-1.5 rounded-md bg-black/75 text-white"
                        aria-label="Remove video"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                {/* Video Posting Ad Approval Banner */}
                {requireVideoAdApproval && (videoAdToken ? (
                  <div
                    className="p-3.5 rounded-xl border flex items-center gap-2.5 text-xs font-medium"
                    style={{ backgroundColor: 'var(--success-soft)', borderColor: 'var(--success)', color: 'var(--success)' }}
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Sponsor ad completed — your video upload is approved to post!</span>
                  </div>
                ) : (
                  <div
                    className="p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    style={{ backgroundColor: 'var(--warning-soft)', borderColor: 'var(--warning)' }}
                  >
                    <div className="text-xs leading-relaxed" style={{ color: 'var(--warning)' }}>
                      <div className="font-semibold">Video Approval Required</div>
                      <div>Watch a short sponsor ad (8s) to approve posting your video.</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowAdModal(true)}
                      className="btn-primary min-h-[38px] px-4 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0"
                    >
                      <PlayCircle className="w-3.5 h-3.5" />
                      Watch Ad to Approve
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Privacy & Contact Controls */}
          <div className="space-y-2.5 pt-2 border-t" style={{ borderColor: 'var(--border-color)' }}>
            <label className="flex items-start gap-3 cursor-pointer p-3 rounded-xl border" style={{ borderColor: 'var(--border-color)' }}>
              <input
                type="checkbox"
                checked={sharePhoneDirectly}
                onChange={(e) => setSharePhoneDirectly(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-current"
                style={{ color: 'var(--accent)' }}
              />
              <div>
                <div className="text-sm font-medium flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5" style={{ color: 'var(--accent-text)' }} />
                  {t.sharePhone}
                </div>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Allow verified nearby suppliers to view your phone number for direct calls.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-3 cursor-pointer p-3 rounded-xl border" style={{ borderColor: 'var(--border-color)' }}>
              <input
                type="checkbox"
                checked={allowInAppCalls}
                onChange={(e) => setAllowInAppCalls(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-current"
                style={{ color: 'var(--accent)' }}
              />
              <div>
                <div className="text-sm font-medium flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5" style={{ color: 'var(--success)' }} />
                  Allow secure in-app calling
                </div>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Suppliers can reach you inside the platform without exposing your private number.
                </p>
              </div>
            </label>
          </div>

          {requireVideoAdApproval && !videoAdToken && (
            <p className="text-[11px] text-center" style={{ color: 'var(--text-muted)' }}>
              A short 8-second sponsor ad will play before your request is broadcast.
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-5 rounded-xl border text-sm font-medium"
              style={{ borderColor: 'var(--border-color)' }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="btn-primary min-h-[44px] px-6 rounded-xl text-sm font-semibold"
            >
              {loading
                ? 'Broadcasting...'
                : requireVideoAdApproval && !videoAdToken
                ? `Watch Ad & Post (${rangeKm} km)`
                : `Broadcast within ${rangeKm} km`}
            </button>
          </div>
        </form>
      </div>

      <LocationPermissionModal
        open={permDeniedOpen}
        retrying={locating}
        onRetry={() => detectCurrentLocation(false)}
        onClose={() => setPermDeniedOpen(false)}
      />

      <RewardAdModal
        open={showAdModal}
        purpose="post_video"
        contextLabel={videos.length > 0 ? 'video' : 'request'}
        onClose={() => {
          pendingAutoSubmitRef.current = false;
          setShowAdModal(false);
        }}
        onSuccess={({ videoAdToken: token }) => {
          if (token) setVideoAdToken(token);
          if (pendingAutoSubmitRef.current) {
            pendingAutoSubmitRef.current = false;
            submitRequest(token);
          }
        }}
      />
    </div>
  );
};
