import React, { useState } from 'react';
import { MailCheck, RefreshCw, X } from 'lucide-react';
import type { User } from '../types';
import { apiRequest } from '../lib/api';
import type { TranslationDict } from '../lib/i18n';

interface EmailVerificationModalProps {
  user: User;
  previewCode: string | null;
  t: TranslationDict;
  onVerified: (user: User) => void;
  onUpdatePreviewCode: (code: string | null) => void;
  onClose?: () => void;
}

export const EmailVerificationModal: React.FC<EmailVerificationModalProps> = ({
  user,
  previewCode,
  t,
  onVerified,
  onUpdatePreviewCode,
  onClose,
}) => {
  const [code, setCode] = useState(previewCode || '');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  React.useEffect(() => {
    if (previewCode && !code) {
      setCode(previewCode);
    }
  }, [previewCode, code]);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<{ user: User }>('/api/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ code: code.trim() }),
      });
      onVerified(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    setResending(true);
    setError('');
    setNotice('');
    try {
      const res = await apiRequest<{ verificationCodePreview?: string }>('/api/auth/resend-verification', {
        method: 'POST',
      });
      if (res.verificationCodePreview) {
        onUpdatePreviewCode(res.verificationCodePreview);
        setCode(res.verificationCodePreview);
      }
      setNotice('A fresh 6-digit verification code has been issued.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resend code.');
    } finally {
      setResending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="surface-card w-full max-w-md rounded-2xl p-6 shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' }}
            >
              <MailCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold">{t.verifyEmailTitle}</h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                {user.email}
              </p>
            </div>
          </div>
          {onClose && (
            <button onClick={onClose} className="p-1.5 rounded-lg hover:opacity-75" aria-label="Close">
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          {t.verifyEmailDesc}
        </p>

        {previewCode && (
          <div
            className="px-4 py-3 rounded-xl border text-xs"
            style={{ backgroundColor: 'var(--accent-soft)', borderColor: 'var(--accent)' }}
          >
            <div style={{ color: 'var(--text-secondary)' }}>
              Verification code (no live email server connected — auto-filled below):
            </div>
            <div className="font-mono-num text-xl font-bold tracking-[0.28em] mt-1" style={{ color: 'var(--accent-text)' }}>
              {previewCode}
            </div>
          </div>
        )}

        {error && (
          <div className="px-3.5 py-2.5 rounded-lg text-xs border" style={{ backgroundColor: 'var(--danger-soft)', borderColor: 'var(--danger)', color: 'var(--danger)' }}>
            {error}
          </div>
        )}
        {notice && (
          <div className="px-3.5 py-2.5 rounded-lg text-xs border" style={{ backgroundColor: 'var(--success-soft)', borderColor: 'var(--success)', color: 'var(--success)' }}>
            {notice}
          </div>
        )}

        <form onSubmit={handleVerify} className="space-y-4">
          <input
            type="text"
            inputMode="numeric"
            maxLength={6}
            required
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="000000"
            className="input-field w-full rounded-xl px-4 py-3 text-center text-2xl font-mono-num tracking-[0.35em]"
          />

          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={resending}
              onClick={handleResend}
              className="min-h-[44px] px-4 rounded-xl border text-xs font-medium flex items-center gap-1.5 hover:opacity-85 transition shrink-0"
              style={{ borderColor: 'var(--border-color)' }}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`} />
              {t.resendCode}
            </button>
            <button
              type="submit"
              disabled={loading || code.length !== 6}
              className="btn-primary flex-1 min-h-[44px] rounded-xl text-sm font-semibold"
            >
              {loading ? 'Verifying...' : t.verifyCodeBtn}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
