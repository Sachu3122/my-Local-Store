import React, { useEffect, useState } from 'react';
import {
  MapPin,
  Star,
  ShieldCheck,
  Search,
  X,
  ChevronLeft,
  ChevronRight,
  Navigation,
  Building2,
  CheckCircle2,
  Globe,
} from 'lucide-react';
import type { PublicSupplier, Review, User } from '../types';
import { apiRequest } from '../lib/api';
import { CATEGORIES } from '../lib/themes';
import type { TranslationDict } from '../lib/i18n';

function getShopDirectionsUrl(lat?: number, lng?: number): string | null {
  if (typeof lat !== 'number' || typeof lng !== 'number') return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}`;
}

function getSafeWebsiteUrl(raw?: string): { href: string; label: string } | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return { href: parsed.toString(), label: parsed.hostname.replace(/^www\./i, '') };
  } catch {
    return null;
  }
}

interface SuppliersViewProps {
  user: User | null;
  categories?: string[];
  t: TranslationDict;
  onPostRequestToSupplier?: (category: string) => void;
}

export const SuppliersView: React.FC<SuppliersViewProps> = ({
  user,
  categories = CATEGORIES,
  t,
  onPostRequestToSupplier,
}) => {
  const [suppliers, setSuppliers] = useState<PublicSupplier[]>([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [rangeKm, setRangeKm] = useState(50);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<PublicSupplier | null>(null);
  const [galleryIdx, setGalleryIdx] = useState(0);
  const [reviews, setReviews] = useState<Review[]>([]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (category !== 'all') params.set('category', category);
        if (search.trim()) params.set('q', search.trim());
        params.set('rangeKm', String(rangeKm));
        if (user?.location) {
          params.set('lat', String(user.location.lat));
          params.set('lng', String(user.location.lng));
        }
        const res = await apiRequest<{ suppliers: PublicSupplier[] }>(`/api/suppliers?${params.toString()}`);
        if (active) setSuppliers(res.suppliers);
      } catch {
        if (active) setSuppliers([]);
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [category, search, rangeKm, user?.location]);

  const openSupplier = async (sup: PublicSupplier) => {
    setSelected(sup);
    setGalleryIdx(0);
    try {
      const res = await apiRequest<{ reviews: Review[] }>(`/api/reviews?userId=${encodeURIComponent(sup.id)}`);
      setReviews(res.reviews);
    } catch {
      setReviews([]);
    }
  };

  return (
    <div className="space-y-8">
      {/* Header + Filter Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">{t.verifiedSuppliers}</h1>
          <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>
            Browse local shops with verified storefront galleries and active delivery radius
          </p>
        </div>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="input-field w-full rounded-xl pl-9 pr-3 py-2.5 text-sm min-h-[42px]"
            />
          </div>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="input-field rounded-xl px-3 py-2.5 text-sm min-h-[42px]"
          >
            <option value="all">{t.allCategories}</option>
            {categories.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Interactive Radius Filter & Compact Radar Map */}
      <div className="surface-card rounded-2xl p-5 grid grid-cols-1 lg:grid-cols-3 gap-6 items-center">
        <div className="lg:col-span-2 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div className="text-sm font-semibold flex items-center gap-2">
              <MapPin className="w-4 h-4" style={{ color: 'var(--accent-text)' }} />
              <span>
                {t.rangeLabel} around {user?.location.city || 'Bengaluru'}
              </span>
            </div>
            <span className="font-mono-num text-sm font-semibold" style={{ color: 'var(--accent-text)' }}>
              {rangeKm} {t.radiusKm}
            </span>
          </div>
          <input
            type="range"
            min={5}
            max={200}
            step={5}
            value={rangeKm}
            onChange={(e) => setRangeKm(Number(e.target.value))}
            className="w-full accent-current"
            style={{ color: 'var(--accent)' }}
          />
          <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
            <span>Showing {suppliers.length} matching verified shop{suppliers.length === 1 ? '' : 's'}</span>
            <span className="font-mono-num">5–200 km</span>
          </div>
        </div>

        {/* Clean SVG Radius Visualization */}
        <div className="flex justify-center lg:justify-end">
          <svg viewBox="0 0 220 140" className="w-full max-w-[240px] h-auto rounded-xl surface-subtle" role="img" aria-label="Local supplier radius radar">
            <circle cx="110" cy="70" r="56" fill="none" stroke="var(--border-strong)" strokeDasharray="3 3" />
            <circle cx="110" cy="70" r="36" fill="none" stroke="var(--border-color)" />
            <circle cx="110" cy="70" r="18" fill="var(--accent-soft)" stroke="var(--accent)" strokeOpacity="0.45" />
            <circle cx="110" cy="70" r="4.5" fill="var(--accent)" />
            <text x="110" y="132" textAnchor="middle" fontSize="9" fill="var(--text-muted)">
              {rangeKm} km radius coverage
            </text>
            {suppliers.slice(0, 8).map((s, idx) => {
              const ratio = Math.min(1, (s.distanceKm ?? 10) / Math.max(rangeKm, 1));
              const angle = (idx * 2.39996) + 0.4;
              const r = 12 + ratio * 42;
              const px = 110 + Math.cos(angle) * r;
              const py = 70 + Math.sin(angle) * r;
              return (
                <g
                  key={s.id}
                  onClick={() => openSupplier(s)}
                  className="cursor-pointer"
                >
                  <circle cx={px} cy={py} r="5.5" fill="var(--bg-surface)" stroke="var(--accent)" strokeWidth="2" />
                  <title>{`${s.businessName} (${s.distanceKm} km)`}</title>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {/* Suppliers Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map((i) => (
            <div key={i} className="surface-card rounded-2xl overflow-hidden animate-pulse">
              <div className="aspect-[4/3] surface-subtle" />
              <div className="p-5 space-y-3">
                <div className="h-4 w-2/3 rounded surface-subtle" />
                <div className="h-3 w-full rounded surface-subtle" />
              </div>
            </div>
          ))}
        </div>
      ) : suppliers.length === 0 ? (
        <div className="surface-card rounded-2xl p-10 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
          No suppliers found within {rangeKm} km. Try widening your search radius.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {suppliers.map((sup) => {
            const directionsUrl = getShopDirectionsUrl(sup.location.lat, sup.location.lng);
            const websiteLink = getSafeWebsiteUrl(sup.website);
            const walkInAllowed = sup.allowShopVisits !== false;
            return (
              <div
                key={sup.id}
                role="button"
                tabIndex={0}
                onClick={() => openSupplier(sup)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openSupplier(sup);
                  }
                }}
                className="surface-card rounded-2xl overflow-hidden text-left transition hover:-translate-y-0.5 hover:shadow-md flex flex-col cursor-pointer"
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden surface-subtle">
                  <img
                    src={sup.shopImages[0]}
                    alt={sup.businessName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/65 to-transparent" />
                  <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-xs text-white font-medium">
                    <span>{sup.shopImages.length} shop photos</span>
                    <span className="font-mono-num">{sup.distanceKm} km away</span>
                  </div>
                </div>
                <div className="p-5 flex-1 flex flex-col space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                    <span className="truncate">
                      {sup.category}
                      {sup.subscriptionTier === 'annual' || sup.subscriptionTier === 'monthly' ? ' · Featured' : ''}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono-num font-medium shrink-0" style={{ color: 'var(--text-primary)' }}>
                      <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                      {sup.rating.toFixed(1)} ({sup.reviewCount})
                    </span>
                  </div>
                  <h3 className="text-base font-semibold leading-snug">{sup.businessName}</h3>
                  <p className="text-sm line-clamp-2" style={{ color: 'var(--text-secondary)' }}>
                    {sup.description}
                  </p>

                  <div className="flex items-start gap-1.5 text-xs pt-1" style={{ color: 'var(--text-secondary)' }}>
                    <MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
                    <span className="line-clamp-1">
                      {sup.location.address ? `${sup.location.address}, ${sup.location.city}` : `${sup.location.city}, ${sup.location.state}`}
                    </span>
                  </div>

                  {websiteLink && (
                    <a
                      href={websiteLink.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-1.5 text-xs hover:underline w-fit max-w-full"
                      style={{ color: 'var(--accent-text)' }}
                    >
                      <Globe className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{websiteLink.label}</span>
                    </a>
                  )}

                  {walkInAllowed && (
                    <div className="flex items-center gap-1.5 text-[11px] font-medium" style={{ color: 'var(--success)' }}>
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Direct shop visits welcome</span>
                    </div>
                  )}

                  <div className="pt-3 mt-auto border-t flex items-center justify-between gap-2 text-xs" style={{ borderColor: 'var(--border-color)' }}>
                    <span className="inline-flex items-center gap-1" style={{ color: sup.verified ? 'var(--success)' : 'var(--text-muted)' }}>
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {sup.verified ? 'Verified' : 'Pending'}
                    </span>
                    {directionsUrl && (
                      <a
                        href={directionsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold border transition hover:opacity-85"
                        style={{
                          borderColor: 'var(--accent)',
                          backgroundColor: 'var(--accent-soft)',
                          color: 'var(--accent-text)',
                        }}
                      >
                        <Navigation className="w-3 h-3" />
                        <span>Navigate</span>
                      </a>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Supplier Storefront Detail Modal */}
      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="surface-card w-full sm:max-w-2xl max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 border-b" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}>
              <div>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{selected.category} · {selected.location.city}</div>
                <h2 className="text-lg font-semibold">{selected.businessName}</h2>
              </div>
              <button onClick={() => setSelected(null)} className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:opacity-75" aria-label="Close">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-6">
              {/* 3+ Shop Image Gallery Carousel */}
              <div className="space-y-2.5">
                <div className="relative aspect-[16/10] rounded-xl overflow-hidden surface-subtle">
                  <img
                    src={selected.shopImages[galleryIdx] || selected.shopImages[0]}
                    alt={`${selected.businessName} photo ${galleryIdx + 1}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  {selected.shopImages.length > 1 && (
                    <>
                      <button
                        onClick={() => setGalleryIdx((i) => (i - 1 + selected.shopImages.length) % selected.shopImages.length)}
                        className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/60 text-white flex items-center justify-center"
                        aria-label="Previous shop photo"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => setGalleryIdx((i) => (i + 1) % selected.shopImages.length)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/60 text-white flex items-center justify-center"
                        aria-label="Next shop photo"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {selected.shopImages.map((img, i) => (
                    <button
                      key={i}
                      onClick={() => setGalleryIdx(i)}
                      className="aspect-[4/3] rounded-lg overflow-hidden border-2 transition"
                      style={{ borderColor: galleryIdx === i ? 'var(--accent)' : 'transparent' }}
                    >
                      <img src={img} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-4 py-4 border-y text-center sm:text-left" style={{ borderColor: 'var(--border-color)' }}>
                <div>
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>Rating</div>
                  <div className="font-mono-num text-base font-semibold mt-0.5">{selected.rating.toFixed(1)} / 5 ({selected.reviewCount})</div>
                </div>
                <div>
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>Orders Done</div>
                  <div className="font-mono-num text-base font-semibold mt-0.5">{selected.completedOrders}</div>
                </div>
                <div>
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>Service Radius</div>
                  <div className="font-mono-num text-base font-semibold mt-0.5">{selected.operatingRadiusKm} km</div>
                </div>
              </div>

              <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {selected.description}
              </p>

              {/* Company Details & Direct Shop Navigation */}
              <div className="p-4 rounded-xl border space-y-3" style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold flex items-center gap-1.5">
                    <Building2 className="w-4 h-4" style={{ color: 'var(--accent-text)' }} />
                    <span>Company Details &amp; Location</span>
                  </h3>
                  {selected.allowShopVisits !== false ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold" style={{ color: 'var(--success)' }}>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Walk-in purchases welcome
                    </span>
                  ) : (
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Contact before visiting
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <div style={{ color: 'var(--text-muted)' }}>Business / Contact</div>
                    <div className="font-semibold mt-0.5">{selected.businessName}</div>
                    <div style={{ color: 'var(--text-secondary)' }}>Owner: {selected.name}</div>
                  </div>
                  <div>
                    <div style={{ color: 'var(--text-muted)' }}>Category &amp; GST</div>
                    <div className="font-semibold mt-0.5">{selected.category}</div>
                    <div className="font-mono-num" style={{ color: 'var(--text-secondary)' }}>
                      {selected.gstNumber ? `GST: ${selected.gstNumber}` : 'GST not listed'}
                    </div>
                  </div>
                </div>

                <div className="flex items-start gap-2 text-xs pt-2 border-t" style={{ borderColor: 'var(--border-color)' }}>
                  <MapPin className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
                  <div className="min-w-0 flex-1">
                    <div className="font-medium break-words">
                      {selected.location.address ? `${selected.location.address}, ` : ''}
                      {selected.location.city}, {selected.location.state}
                    </div>
                    {Number.isFinite(selected.location.lat) && Number.isFinite(selected.location.lng) && (
                      <div className="font-mono-num text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        GPS: {selected.location.lat.toFixed(4)}, {selected.location.lng.toFixed(4)}
                        {typeof selected.distanceKm === 'number' ? ` · ${selected.distanceKm} km away` : ''}
                      </div>
                    )}
                  </div>
                </div>

                {(() => {
                  const directionsUrl = getShopDirectionsUrl(selected.location.lat, selected.location.lng);
                  const websiteLink = getSafeWebsiteUrl(selected.website);
                  if (!directionsUrl && !websiteLink) return null;
                  return (
                    <div className={`grid grid-cols-1 ${directionsUrl && websiteLink ? 'sm:grid-cols-2' : ''} gap-2.5`}>
                      {directionsUrl && (
                        <a
                          href={directionsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-primary w-full min-h-[44px] rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2"
                        >
                          <Navigation className="w-4 h-4" />
                          <span>Navigate to Shop</span>
                        </a>
                      )}
                      {websiteLink && (
                        <a
                          href={websiteLink.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full min-h-[44px] rounded-xl text-xs sm:text-sm font-semibold border inline-flex items-center justify-center gap-2 transition hover:opacity-85"
                          style={{
                            borderColor: 'var(--accent)',
                            backgroundColor: 'var(--bg-surface)',
                            color: 'var(--accent-text)',
                          }}
                        >
                          <Globe className="w-4 h-4" />
                          <span className="truncate">Visit Website</span>
                        </a>
                      )}
                    </div>
                  );
                })()}
              </div>

              <div className="space-y-3">
                <h3 className="text-sm font-semibold">Verified Customer Reviews ({reviews.length})</h3>
                {reviews.length === 0 ? (
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>No completed purchase reviews yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {reviews.map((rev) => (
                      <div key={rev.id} className="p-4 rounded-xl surface-subtle space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold">{rev.fromUserName} · Verified Purchase</span>
                          <span className="inline-flex items-center gap-1 font-mono-num">
                            <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                            {rev.rating}/5
                          </span>
                        </div>
                        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>{rev.comment}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {onPostRequestToSupplier && (
                <button
                  onClick={() => {
                    const cat = selected.category;
                    setSelected(null);
                    onPostRequestToSupplier(cat);
                  }}
                  className="w-full min-h-[44px] rounded-xl text-sm font-semibold border transition hover:opacity-85"
                  style={{
                    borderColor: 'var(--border-strong)',
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                  }}
                >
                  Request Quotes in {selected.category}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
