import React from 'react';
import { MapPinOff, RefreshCw, X } from 'lucide-react';

interface LocationPermissionModalProps {
  open: boolean;
  onRetry: () => void;
  onClose: () => void;
  retrying?: boolean;
}

export const LocationPermissionModal: React.FC<LocationPermissionModalProps> = ({
  open,
  onRetry,
  onClose,
  retrying = false,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="loc-perm-title"
      aria-describedby="loc-perm-desc"
    >
      <div className="surface-card w-full max-w-md rounded-2xl p-6 shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }}
            >
              <MapPinOff className="w-5 h-5" />
            </div>
            <div>
              <h2 id="loc-perm-title" className="text-base font-semibold">
                Allow Location Access
              </h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                Location permission is currently denied
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center hover:opacity-75"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p id="loc-perm-desc" className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          Please allow location access so Vocal for Local Mart can automatically detect your city and connect you with verified nearby suppliers and buyers.
        </p>

        <div
          className="rounded-xl p-4 space-y-2 text-xs leading-relaxed border"
          style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-color)', color: 'var(--text-secondary)' }}
        >
          <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
            How to enable location:
          </div>
          <p>
            <strong>Chrome / Edge (Desktop & Android):</strong> Tap the lock or settings icon next to the address bar → <strong>Site settings</strong> → set <strong>Location</strong> to <strong>Allow</strong>.
          </p>
          <p>
            <strong>Safari (iPhone / iPad):</strong> Open <strong>Settings</strong> → <strong>Privacy & Security</strong> → <strong>Location Services</strong> → <strong>Safari Websites</strong> → choose <strong>While Using the App</strong>.
          </p>
        </div>

        <div className="flex items-center gap-3 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl border text-xs font-medium flex-1"
            style={{ borderColor: 'var(--border-color)' }}
          >
            Enter Manually
          </button>
          <button
            type="button"
            onClick={onRetry}
            disabled={retrying}
            className="btn-primary min-h-[44px] px-5 rounded-xl text-xs font-semibold flex-1 inline-flex items-center justify-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${retrying ? 'animate-spin' : ''}`} />
            {retrying ? 'Checking...' : 'Allow & Try Again'}
          </button>
        </div>
      </div>
    </div>
  );
};
