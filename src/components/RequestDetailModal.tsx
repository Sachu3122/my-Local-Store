import React, { useEffect, useState } from 'react';
import {
  X,
  MapPin,
  Phone,
  MessageSquare,
  CheckCircle2,
  Star,
  Clock,
  ShieldCheck,
  AlertTriangle,
  SlidersHorizontal,
  ShoppingBag,
  PlayCircle,
} from 'lucide-react';
import type { Bid, ProductRequest, Review, User } from '../types';
import { apiRequest } from '../lib/api';
import { formatBudgetRange, formatINR, timeAgo } from '../lib/themes';
import type { TranslationDict } from '../lib/i18n';
import { RewardAdModal } from './RewardAdModal';

interface RequestDetailModalProps {
  requestId: string | null;
  user: User | null;
  t: TranslationDict;
  onClose: () => void;
  onNeedAuth: () => void;
  onNeedUpgrade: () => void;
  onOpenChat: (requestId: string, supplierId: string) => void;
  onUserUpdate?: (u: User) => void;
  onChanged: () => void;
}

export const RequestDetailModal: React.FC<RequestDetailModalProps> = ({
  requestId,
  user,
  t,
  onClose,
  onNeedAuth,
  onNeedUpgrade,
  onOpenChat,
  onUserUpdate,
  onChanged,
}) => {
  const [request, setRequest] = useState<ProductRequest | null>(null);
  const [bids, setBids] = useState<Bid[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Bid form
  const [bidAmount, setBidAmount] = useState('');
  const [deliveryDays, setDeliveryDays] = useState('3');
  const [bidNote, setBidNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Review form
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);

  // Edit range & Mark as Bought states
  const [editingRange, setEditingRange] = useState(false);
  const [newRangeKm, setNewRangeKm] = useState(25);
  const [savingRange, setSavingRange] = useState(false);
  const [confirmBought, setConfirmBought] = useState(false);
  const [markingBought, setMarkingBought] = useState(false);
  const [showAdModal, setShowAdModal] = useState(false);

  const loadDetail = React.useCallback(async () => {
    if (!requestId) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<{ request: ProductRequest; bids: Bid[] }>(`/api/requests/${requestId}`);
      setRequest(res.request);
      setBids(res.bids);
      const revRes = await apiRequest<{ reviews: Review[] }>('/api/reviews');
      setReviews(revRes.reviews.filter((r) => r.requestId === requestId));
      const hasBudget =
        typeof res.request.budgetMin === 'number' && typeof res.request.budgetMax === 'number' && res.request.budgetMax > 0;
      const midBudget = hasBudget
        ? Math.round(((res.request.budgetMin || 0) + (res.request.budgetMax || 0)) / 2)
        : '';
      const myBid = user ? res.bids.find((b) => b.supplierId === user.id) : null;
      setBidAmount(myBid ? String(myBid.amount) : String(midBudget));
      setDeliveryDays(String(myBid ? myBid.deliveryDays : 3));
      setBidNote(myBid ? myBid.note : '');
      setNewRangeKm(res.request.rangeKm);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load request.');
    } finally {
      setLoading(false);
    }
  }, [requestId, user]);

  useEffect(() => {
    if (requestId) {
      setSuccessMsg('');
      setEditingRange(false);
      setConfirmBought(false);
      loadDetail();
    }
  }, [requestId, loadDetail]);

  if (!requestId) return null;

  const isOwner = Boolean(user && request && user.id === request.buyerId);
  const isSupplier = user?.role === 'supplier' && Boolean(user.supplierProfile);
  const myBid = user ? bids.find((b) => b.supplierId === user.id) : null;
  const acceptedBid = bids.find((b) => b.status === 'accepted');
  const isParticipant = isOwner || (user && acceptedBid && acceptedBid.supplierId === user.id);
  const hasReviewed = Boolean(user && reviews.some((r) => r.fromUserId === user.id));

  const freeQuotaExhausted = Boolean(
    isSupplier &&
      user?.supplierProfile?.subscriptionTier === 'free' &&
      user.supplierProfile.leadsUsed >= user.supplierProfile.freeLeadLimit &&
      !myBid
  );

  const handleSubmitBid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onNeedAuth();
      return;
    }
    setSubmitting(true);
    setError('');
    setSuccessMsg('');
    try {
      await apiRequest(`/api/requests/${requestId}/bids`, {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(bidAmount),
          deliveryDays: Number(deliveryDays),
          note: bidNote,
        }),
      });
      setSuccessMsg(myBid ? 'Bid updated successfully.' : 'Competitive bid submitted to buyer.');
      await loadDetail();
      onChanged();
    } catch (err: any) {
      setError(err.message || 'Could not submit bid.');
      if (err.status === 402) {
        onNeedUpgrade();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleAcceptBid = async (bidId: string) => {
    setError('');
    try {
      await apiRequest(`/api/bids/${bidId}/accept`, { method: 'POST' });
      setSuccessMsg('Bid accepted! Direct contact and negotiation chat unlocked.');
      await loadDetail();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to accept bid.');
    }
  };

  const handleToggleContact = async () => {
    if (!request) return;
    try {
      await apiRequest(`/api/requests/${request.id}/contact`, {
        method: 'PATCH',
        body: JSON.stringify({ sharePhoneDirectly: !request.sharePhoneDirectly }),
      });
      await loadDetail();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update contact sharing.');
    }
  };

  const handleComplete = async () => {
    if (!request) return;
    try {
      await apiRequest(`/api/requests/${request.id}/complete`, { method: 'POST' });
      setSuccessMsg('Transaction marked completed! You can now leave a verified purchase review.');
      await loadDetail();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not complete order.');
    }
  };

  const handleSaveRange = async (e?: React.FormEvent, overrideRange?: number) => {
    e?.preventDefault();
    if (!request) return;
    const targetRange = Math.max(1, Math.min(500, Math.round(overrideRange ?? newRangeKm)));
    setSavingRange(true);
    setError('');
    setSuccessMsg('');
    try {
      const res = await apiRequest<{ request: ProductRequest; previousRangeKm: number; notifiedSuppliers: number }>(
        `/api/requests/${request.id}/range`,
        {
          method: 'PATCH',
          body: JSON.stringify({ rangeKm: targetRange }),
        }
      );
      setEditingRange(false);
      setNewRangeKm(res.request.rangeKm);
      if (targetRange > res.previousRangeKm) {
        setSuccessMsg(
          `Range updated to ${targetRange} km! Notified ${res.notifiedSuppliers} additional nearby supplier${res.notifiedSuppliers === 1 ? '' : 's'}.`
        );
      } else {
        setSuccessMsg(`Search range updated to ${targetRange} km.`);
      }
      await loadDetail();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update search range.');
    } finally {
      setSavingRange(false);
    }
  };

  const handleMarkBought = async () => {
    if (!request) return;
    setMarkingBought(true);
    setError('');
    setSuccessMsg('');
    try {
      await apiRequest(`/api/requests/${request.id}/mark-bought`, { method: 'POST' });
      setConfirmBought(false);
      setEditingRange(false);
      setSuccessMsg('Marked as bought. This post is now disabled for 24 hours and will be automatically deleted afterward.');
      await loadDetail();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not mark post as bought.');
    } finally {
      setMarkingBought(false);
    }
  };

  const formatTimeRemaining = (deleteAfter?: string | null): string => {
    if (!deleteAfter) return '24h';
    const diffMs = Math.max(0, new Date(deleteAfter).getTime() - Date.now());
    const hrs = Math.floor(diffMs / 3600_000);
    const mins = Math.floor((diffMs % 3600_000) / 60_000);
    if (hrs <= 0 && mins <= 0) return 'less than a minute';
    if (hrs === 0) return `${mins}m`;
    return `${hrs}h ${mins}m`;
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!request) return;
    setReviewBusy(true);
    setError('');
    try {
      await apiRequest('/api/reviews', {
        method: 'POST',
        body: JSON.stringify({
          requestId: request.id,
          rating: reviewRating,
          comment: reviewComment,
        }),
      });
      setReviewComment('');
      setSuccessMsg('Verified review submitted!');
      await loadDetail();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit review.');
    } finally {
      setReviewBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="surface-card w-full sm:max-w-3xl max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl shadow-2xl">
        <div
          className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 border-b"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}
        >
          <div className="min-w-0 pr-4">
            <div className="text-xs font-medium flex items-center gap-2" style={{ color: 'var(--text-muted)' }}>
              <span>{request?.category || 'Product Request'}</span>
              {request && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="capitalize">{request.status}</span>
                </>
              )}
            </div>
            <h2 className="text-lg font-semibold truncate mt-0.5">
              {request?.title || 'Loading request...'}
            </h2>
          </div>
          <button onClick={onClose} className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:opacity-75" aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        {loading && !request ? (
          <div className="p-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
            Loading request details...
          </div>
        ) : request ? (
          <div className="p-6 space-y-6">
            {error && (
              <div className="px-4 py-3 rounded-lg text-sm border" style={{ backgroundColor: 'var(--danger-soft)', borderColor: 'var(--danger)', color: 'var(--danger)' }}>
                {error}
              </div>
            )}
            {successMsg && (
              <div className="px-4 py-3 rounded-lg text-sm border" style={{ backgroundColor: 'var(--success-soft)', borderColor: 'var(--success)', color: 'var(--success)' }}>
                {successMsg}
              </div>
            )}

            {request.status === 'bought' && (
              <div
                className="p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                style={{ backgroundColor: 'var(--warning-soft)', borderColor: 'var(--warning)', color: 'var(--warning)' }}
              >
                <div className="flex items-start gap-2.5 text-sm font-medium">
                  <ShoppingBag className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <div>Marked as Bought — This post is disabled for 1 day</div>
                    <div className="text-xs font-normal opacity-90 mt-0.5">
                      No new bids, edits, or messages can be placed. It will be automatically deleted in{' '}
                      <span className="font-mono-num font-semibold">{formatTimeRemaining(request.deleteAfter)}</span>.
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Media Gallery (Photos & Videos) */}
            {request.media.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {request.media.map((m, i) => (
                  <div
                    key={i}
                    className="aspect-[4/3] rounded-xl overflow-hidden border surface-subtle"
                    style={{ borderColor: 'var(--border-color)' }}
                  >
                    {m.type === 'video' ? (
                      <video src={m.url} controls className="w-full h-full object-cover" />
                    ) : (
                      <img
                        src={m.url}
                        alt={m.name || request.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Core Specs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4 border-y" style={{ borderColor: 'var(--border-color)' }}>
              <div>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>Quotes / Budget</div>
                <div className="text-sm font-semibold font-mono-num mt-1">
                  {formatBudgetRange(request.budgetMin, request.budgetMax) || 'Open to quotes'}
                </div>
              </div>
              <div>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>Quantity</div>
                <div className="text-sm font-semibold mt-1">{request.quantity || 'Not specified'}</div>
              </div>
              <div>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>Search Range</div>
                <div className="text-sm font-semibold font-mono-num mt-1">
                  {request.rangeKm} km
                </div>
              </div>
              <div>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>Posted By</div>
                <div className="text-sm font-semibold mt-1 truncate">{request.buyerName}</div>
              </div>
            </div>

            <div className="space-y-2">
              {request.description ? (
                <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {request.description}
                </p>
              ) : (
                <p className="text-sm italic" style={{ color: 'var(--text-muted)' }}>
                  No additional description provided.
                </p>
              )}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" />
                  {request.location.address ? `${request.location.address}, ` : ''}{request.location.city}
                  {request.distanceKm !== undefined ? ` (${request.distanceKm} km away)` : ''}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  {timeAgo(request.createdAt)}
                </span>
                {request.buyerPhone && (
                  <a
                    href={`tel:${request.buyerPhone.replace(/\s+/g, '')}`}
                    className="inline-flex items-center gap-1 font-medium underline"
                    style={{ color: 'var(--accent-text)' }}
                  >
                    <Phone className="w-3.5 h-3.5" />
                    {request.buyerPhone}
                  </a>
                )}
              </div>
            </div>

            {/* Owner contact, Edit Range & Mark as Bought controls */}
            {isOwner && (
              <div
                className={`p-4 rounded-xl surface-subtle space-y-3 ${request.status === 'bought' ? 'opacity-60 pointer-events-none' : ''}`}
                aria-disabled={request.status === 'bought'}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs">
                    <div className="font-semibold text-sm">Owner Post Controls</div>
                    <div style={{ color: 'var(--text-muted)' }}>
                      {request.status === 'bought'
                        ? 'Post disabled after being marked as bought.'
                        : `Range: ${request.rangeKm} km · Direct phone sharing is ${request.sharePhoneDirectly ? 'enabled' : 'hidden until accepted'}.`}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {request.status === 'open' && (
                      <button
                        type="button"
                        onClick={() => {
                          setNewRangeKm(request.rangeKm);
                          setEditingRange((v) => !v);
                        }}
                        className="min-h-[40px] px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5"
                        style={{
                          borderColor: editingRange ? 'var(--accent)' : 'var(--border-color)',
                          backgroundColor: editingRange ? 'var(--accent-soft)' : 'var(--bg-surface)',
                          color: editingRange ? 'var(--accent-text)' : 'var(--text-primary)',
                        }}
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        Edit Range
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleToggleContact}
                      disabled={request.status === 'bought'}
                      className="min-h-[40px] px-3.5 rounded-lg border text-xs font-medium"
                      style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-surface)' }}
                    >
                      {request.sharePhoneDirectly ? 'Hide Phone Number' : t.sharePhone}
                    </button>
                    {request.status === 'awarded' && (
                      <button
                        type="button"
                        onClick={handleComplete}
                        className="btn-primary min-h-[40px] px-4 rounded-lg text-xs font-semibold flex items-center gap-1.5"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        {t.markComplete}
                      </button>
                    )}
                    {request.status !== 'bought' && (
                      <button
                        type="button"
                        onClick={() => setConfirmBought((v) => !v)}
                        className="min-h-[40px] px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5"
                        style={{
                          borderColor: 'var(--warning)',
                          backgroundColor: 'var(--warning-soft)',
                          color: 'var(--warning)',
                        }}
                      >
                        <ShoppingBag className="w-3.5 h-3.5" />
                        Mark as Bought
                      </button>
                    )}
                  </div>
                </div>

                {/* Inline Edit Range Editor */}
                {editingRange && request.status === 'open' && (
                  <form
                    onSubmit={(e) => handleSaveRange(e)}
                    className="pt-3 border-t space-y-3"
                    style={{ borderColor: 'var(--border-color)' }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-semibold">
                        Increase / Edit Supplier Search Range (km)
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={1}
                          max={500}
                          value={newRangeKm}
                          onChange={(e) => {
                            const n = Number(e.target.value);
                            if (Number.isFinite(n)) setNewRangeKm(Math.max(1, Math.min(500, Math.round(n))));
                          }}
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
                      value={Math.min(250, newRangeKm)}
                      onChange={(e) => setNewRangeKm(Number(e.target.value))}
                      className="w-full accent-current"
                      style={{ color: 'var(--accent)' }}
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {[10, 25, 50].map((bump) => (
                          <button
                            key={bump}
                            type="button"
                            onClick={() => setNewRangeKm((prev) => Math.min(500, prev + bump))}
                            className="min-h-[32px] px-2.5 rounded-lg border text-xs font-medium"
                            style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-surface)' }}
                          >
                            +{bump} km
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingRange(false)}
                          className="min-h-[36px] px-3 rounded-lg border text-xs font-medium"
                          style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-surface)' }}
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={savingRange}
                          className="btn-primary min-h-[36px] px-4 rounded-lg text-xs font-semibold"
                        >
                          {savingRange ? 'Updating...' : 'Save & Notify Suppliers'}
                        </button>
                      </div>
                    </div>
                  </form>
                )}

                {/* Inline Confirm Mark as Bought */}
                {confirmBought && request.status !== 'bought' && (
                  <div
                    className="p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    style={{ borderColor: 'var(--warning)', backgroundColor: 'var(--bg-surface)' }}
                  >
                    <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      Marking this post as bought will immediately <strong>disable it for 24 hours</strong> and <strong>automatically delete it after 24 hours</strong>. Continue?
                    </p>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setConfirmBought(false)}
                        className="min-h-[36px] px-3 rounded-lg border text-xs font-medium"
                        style={{ borderColor: 'var(--border-color)' }}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={markingBought}
                        onClick={handleMarkBought}
                        className="min-h-[36px] px-4 rounded-lg text-xs font-semibold text-white"
                        style={{ backgroundColor: 'var(--warning)' }}
                      >
                        {markingBought ? 'Updating...' : 'Confirm Bought'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Supplier Bid Submission Panel */}
            {isSupplier && request.status === 'open' && (
              <div className="p-5 rounded-xl border space-y-4" style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">
                    {myBid ? 'Update Your Competitive Bid' : t.submitBid}
                  </h3>
                  {user?.supplierProfile?.subscriptionTier === 'free' && (
                    <span className="text-xs font-mono-num" style={{ color: freeQuotaExhausted ? 'var(--danger)' : 'var(--text-muted)' }}>
                      Free leads: {user.supplierProfile.leadsUsed}/{user.supplierProfile.freeLeadLimit} used
                    </span>
                  )}
                </div>

                {freeQuotaExhausted ? (
                  <div className="flex flex-col gap-3 p-4 rounded-lg border" style={{ backgroundColor: 'var(--warning-soft)', borderColor: 'var(--warning)' }}>
                    <div className="flex items-start gap-2.5 text-xs" style={{ color: 'var(--warning)' }}>
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        You have used all {user?.supplierProfile?.freeLeadLimit ?? 5} free leads. Subscribe for unlimited access or watch a short sponsor video to unlock <strong>+1 more free lead</strong>.
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => setShowAdModal(true)}
                        className="min-h-[40px] px-4 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                        style={{
                          borderColor: 'var(--accent)',
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--accent-text)',
                        }}
                      >
                        <PlayCircle className="w-4 h-4" />
                        Watch Video (+1 Free Lead)
                      </button>
                      <button
                        type="button"
                        onClick={() => { onClose(); onNeedUpgrade(); }}
                        className="btn-primary min-h-[40px] px-4 rounded-lg text-xs font-semibold whitespace-nowrap"
                      >
                        {t.upgradePlan}
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleSubmitBid} className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs mb-1" style={{ color: 'var(--text-secondary)' }}>Your Quote Amount (₹)</label>
                        <input
                          required
                          type="number"
                          min={1}
                          value={bidAmount}
                          onChange={(e) => setBidAmount(e.target.value)}
                          className="input-field w-full rounded-lg px-3.5 py-2 text-sm font-mono-num min-h-[42px]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs mb-1" style={{ color: 'var(--text-secondary)' }}>Delivery Time (days)</label>
                        <input
                          required
                          type="number"
                          min={1}
                          max={365}
                          value={deliveryDays}
                          onChange={(e) => setDeliveryDays(e.target.value)}
                          className="input-field w-full rounded-lg px-3.5 py-2 text-sm font-mono-num min-h-[42px]"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs mb-1" style={{ color: 'var(--text-secondary)' }}>Quote Note & Terms</label>
                      <textarea
                        required
                        minLength={4}
                        rows={2}
                        value={bidNote}
                        onChange={(e) => setBidNote(e.target.value)}
                        placeholder="Mention brand, GST inclusion, transport charges, or sample availability..."
                        className="input-field w-full rounded-lg px-3.5 py-2 text-sm"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onOpenChat(request.id, user!.id)}
                        className="min-h-[40px] px-4 rounded-lg border text-xs font-medium flex items-center gap-1.5"
                        style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-surface)' }}
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        {t.chatNow}
                      </button>
                      <button
                        type="submit"
                        disabled={submitting}
                        className="btn-primary min-h-[42px] px-5 rounded-lg text-sm font-semibold"
                      >
                        {submitting ? 'Submitting...' : myBid ? 'Update Bid' : t.submitBid}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {/* Competitive Bids List */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold">
                  {t.competitiveBids} ({bids.length})
                </h3>
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Sorted lowest price first</span>
              </div>

              {bids.length === 0 ? (
                <div
                  className="py-7 px-4 text-center text-sm rounded-xl border border-dashed space-y-3"
                  style={{ borderColor: 'var(--border-color)', color: 'var(--text-muted)' }}
                >
                  <div>
                    {request.status === 'bought'
                      ? 'This post was marked as bought before any bids were submitted.'
                      : `No supplier bids yet within ${request.rangeKm} km.`}
                  </div>
                  {isOwner && request.status === 'open' && (
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSaveRange(undefined, Math.min(500, request.rangeKm + 15))}
                        disabled={savingRange || request.rangeKm >= 500}
                        className="btn-primary min-h-[38px] px-4 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        Increase Range to {Math.min(500, request.rangeKm + 15)} km
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setNewRangeKm(request.rangeKm);
                          setEditingRange(true);
                        }}
                        className="min-h-[38px] px-3.5 rounded-lg border text-xs font-medium"
                        style={{ borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}
                      >
                        Custom Edit Range
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="divide-y rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border-color)' }}>
                  {bids.map((bid) => (
                    <div
                      key={bid.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
                      style={{
                        backgroundColor: bid.status === 'accepted' ? 'var(--success-soft)' : 'var(--bg-surface)',
                        borderColor: 'var(--border-color)',
                      }}
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-semibold text-sm">{bid.businessName}</span>
                          {bid.supplierVerified && (
                            <span className="inline-flex items-center gap-1 text-xs font-medium" style={{ color: 'var(--success)' }}>
                              <ShieldCheck className="w-3.5 h-3.5" />
                              Verified
                            </span>
                          )}
                          {bid.status === 'accepted' && (
                            <span className="text-xs font-semibold" style={{ color: 'var(--success)' }}>
                              · Accepted
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                          <span className="inline-flex items-center gap-1">
                            <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                            <span className="font-mono-num">{bid.supplierRating.toFixed(1)}</span> ({bid.supplierReviewCount})
                          </span>
                          <span>·</span>
                          <span className="font-mono-num">{bid.distanceKm} km away</span>
                          <span>·</span>
                          <span className="font-mono-num">{bid.deliveryDays} day delivery</span>
                        </div>
                        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>{bid.note}</p>
                        {bid.supplierPhone && (
                          <a
                            href={`tel:${bid.supplierPhone.replace(/\s+/g, '')}`}
                            className="inline-flex items-center gap-1 text-xs font-medium underline"
                            style={{ color: 'var(--accent-text)' }}
                          >
                            <Phone className="w-3.5 h-3.5" />
                            {bid.supplierPhone}
                          </a>
                        )}
                      </div>

                      <div className="sm:text-right shrink-0 space-y-2.5">
                        <div className="font-mono-num text-xl font-bold">
                          {formatINR(bid.amount)}
                        </div>
                        <div className="flex flex-wrap sm:justify-end gap-2">
                          {(isOwner || (user && user.id === bid.supplierId)) && request.status !== 'bought' && (
                            <button
                              onClick={() => onOpenChat(request.id, bid.supplierId)}
                              className="min-h-[38px] px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5"
                              style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-surface)' }}
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                              Chat
                            </button>
                          )}
                          {isOwner && request.status === 'open' && (
                            <button
                              onClick={() => handleAcceptBid(bid.id)}
                              className="btn-primary min-h-[38px] px-3.5 rounded-lg text-xs font-semibold"
                            >
                              {t.acceptBid}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Verified Purchase Reviews */}
            {request.status === 'completed' && (
              <div className="pt-4 border-t space-y-4" style={{ borderColor: 'var(--border-color)' }}>
                <h3 className="text-base font-semibold">Verified Purchase Reviews</h3>

                {reviews.length > 0 && (
                  <div className="space-y-2.5">
                    {reviews.map((rev) => (
                      <div key={rev.id} className="p-4 rounded-xl surface-subtle space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold">{rev.fromUserName} → {rev.toUserName}</span>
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

                {isParticipant && !hasReviewed && (
                  <form onSubmit={handleSubmitReview} className="p-4 rounded-xl border space-y-3" style={{ borderColor: 'var(--border-color)' }}>
                    <div className="text-sm font-semibold">{t.leaveReview}</div>
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setReviewRating(n)}
                          aria-label={`Rate ${n} stars`}
                          className="p-1"
                        >
                          <Star
                            className={`w-6 h-6 transition ${
                              n <= reviewRating ? 'fill-amber-500 text-amber-500' : 'opacity-30'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                    <textarea
                      required
                      minLength={5}
                      rows={2}
                      value={reviewComment}
                      onChange={(e) => setReviewComment(e.target.value)}
                      placeholder="Share feedback on quality, delivery speed, and communication..."
                      className="input-field w-full rounded-lg px-3.5 py-2 text-sm"
                    />
                    <button
                      type="submit"
                      disabled={reviewBusy}
                      className="btn-primary min-h-[40px] px-5 rounded-lg text-xs font-semibold"
                    >
                      {reviewBusy ? 'Submitting...' : 'Post Verified Review'}
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        ) : null}
      </div>

      <RewardAdModal
        open={showAdModal}
        purpose="supplier_lead"
        onClose={() => setShowAdModal(false)}
        onSuccess={({ user: updatedUser }) => {
          if (updatedUser) {
            onUserUpdate?.(updatedUser);
            setSuccessMsg('+1 free lead unlocked! You can now submit your bid below.');
          }
        }}
      />
    </div>
  );
};
