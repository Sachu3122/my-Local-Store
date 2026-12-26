import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, PlayCircle, Sparkles, VolumeX, X } from 'lucide-react';
import type { User } from '../types';
import { apiRequest } from '../lib/api';

interface RewardAdModalProps {
  open: boolean;
  purpose: 'supplier_lead' | 'post_video';
  contextLabel?: 'request' | 'video';
  onClose: () => void;
  onSuccess: (result: { user?: User; videoAdToken?: string }) => void;
}

const SPONSOR_SPOTS = [
  {
    brand: 'Bharat Steel & Fasteners',
    tagline: 'Direct mill pricing on SS 304 pipes, sheets & industrial hardware.',
    offer: 'Same-day local dispatch · GST invoice included',
    accent: '#0097B2',
  },
  {
    brand: 'Shakti Solar Solutions',
    tagline: 'Commercial rooftop solar kits and hybrid inverters built for Indian summers.',
    offer: '25-year performance warranty · Free site survey',
    accent: '#D97706',
  },
];

export const RewardAdModal: React.FC<RewardAdModalProps> = ({
  open,
  purpose,
  contextLabel = 'video',
  onClose,
  onSuccess,
}) => {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [durationSec, setDurationSec] = useState(8);
  const [remainingSec, setRemainingSec] = useState(8);
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState('');
  const [spotIndex] = useState(() => (Date.now() % SPONSOR_SPOTS.length));
  const startedRef = useRef(false);

  const spot = SPONSOR_SPOTS[spotIndex];

  useEffect(() => {
    if (!open) {
      startedRef.current = false;
      setSessionId(null);
      setError('');
      setClaiming(false);
      return;
    }
    if (startedRef.current) return;
    startedRef.current = true;

    apiRequest<{ sessionId: string; durationSeconds: number }>('/api/ads/start', {
      method: 'POST',
      body: JSON.stringify({ purpose }),
    })
      .then((res) => {
        setSessionId(res.sessionId);
        setDurationSec(res.durationSeconds);
        setRemainingSec(res.durationSeconds);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to start video ad.');
      });
  }, [open, purpose]);

  useEffect(() => {
    if (!open || !sessionId || remainingSec <= 0) return;
    const timer = setTimeout(() => {
      setRemainingSec((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [open, sessionId, remainingSec]);

  if (!open) return null;

  const progressPct = durationSec > 0 ? Math.min(100, Math.round(((durationSec - remainingSec) / durationSec) * 100)) : 0;
  const ready = Boolean(sessionId) && remainingSec === 0;

  const handleClaim = async () => {
    if (!sessionId || !ready) return;
    setClaiming(true);
    setError('');
    try {
      const res = await apiRequest<{
        ok: boolean;
        user?: User;
        videoAdToken?: string;
      }>('/api/ads/complete', {
        method: 'POST',
        body: JSON.stringify({ sessionId }),
      });
      onSuccess({ user: res.user, videoAdToken: res.videoAdToken });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not verify ad completion.');
    } finally {
      setClaiming(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reward-ad-title"
    >
      <div className="surface-card w-full max-w-md rounded-2xl overflow-hidden shadow-2xl">
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between gap-3"
          style={{ borderColor: 'var(--border-color)' }}
        >
          <div className="flex items-center gap-2">
            <PlayCircle className="w-4 h-4" style={{ color: 'var(--accent-text)' }} />
            <h2 id="reward-ad-title" className="text-sm font-semibold">
              {purpose === 'supplier_lead'
                ? 'Watch Video for +1 Free Lead'
                : contextLabel === 'request'
                ? 'Watch Sponsor Ad to Post Request'
                : 'Watch Ad to Approve Video Post'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close ad"
            className="p-1 rounded-lg hover:opacity-75"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Simulated Sponsor Video Canvas */}
        <div
          className="relative p-6 text-white flex flex-col justify-between min-h-[210px]"
          style={{
            background: `linear-gradient(135deg, ${spot.accent}, #0F172A)`,
          }}
        >
          <div className="flex items-center justify-between text-[11px] opacity-90">
            <span className="inline-flex items-center gap-1 font-semibold uppercase tracking-wide">
              <Sparkles className="w-3.5 h-3.5" />
              Sponsored Ad
            </span>
            <span className="inline-flex items-center gap-1 font-mono-num">
              <VolumeX className="w-3.5 h-3.5" />
              {ready ? 'Done' : `${remainingSec}s left`}
            </span>
          </div>

          <div className="space-y-2 py-4">
            <div className="text-xl font-bold tracking-tight">{spot.brand}</div>
            <p className="text-sm opacity-90 leading-relaxed">{spot.tagline}</p>
            <div className="text-xs font-medium opacity-85 pt-1">{spot.offer}</div>
          </div>

          <div className="space-y-1.5">
            <div className="w-full h-1.5 rounded-full bg-white/25 overflow-hidden">
              <div
                className="h-full rounded-full bg-white transition-all duration-1000 ease-linear"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div className="text-[11px] opacity-80">
              {ready
                ? 'Ad complete! Tap below to claim your reward.'
                : 'Keep this window open until the timer finishes.'}
            </div>
          </div>
        </div>

        <div className="p-5 space-y-3">
          {error && (
            <div
              className="px-3.5 py-2.5 rounded-lg text-xs border"
              style={{ backgroundColor: 'var(--danger-soft)', borderColor: 'var(--danger)', color: 'var(--danger)' }}
            >
              {error}
            </div>
          )}

          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {purpose === 'supplier_lead'
              ? 'Completing this short sponsor video grants +1 extra free lead immediately without upgrading.'
              : contextLabel === 'request'
              ? 'Completing this short sponsor ad keeps Vocal for Local Mart free and broadcasts your request immediately.'
              : 'Completing this short sponsor video approves your video attachment so you can broadcast your request.'}
          </p>

          <button
            type="button"
            disabled={!ready || claiming}
            onClick={handleClaim}
            className="btn-primary w-full min-h-[44px] rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-55"
          >
            <CheckCircle2 className="w-4 h-4" />
            {claiming
              ? 'Verifying...'
              : !ready
              ? `Please wait (${remainingSec}s)`
              : purpose === 'supplier_lead'
              ? 'Claim +1 Free Lead'
              : contextLabel === 'request'
              ? 'Post Request Now'
              : 'Approve Video & Continue'}
          </button>
        </div>
      </div>
    </div>
  );
};
