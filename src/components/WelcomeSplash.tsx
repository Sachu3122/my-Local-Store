import React, { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';

const BRAND_LOGO = '/assets/aistudio/image_cf8f03e6.png';

interface WelcomeSplashProps {
  open: boolean;
  onDismiss: () => void;
}

export const WelcomeSplash: React.FC<WelcomeSplashProps> = ({ open, onDismiss }) => {
  const [paused, setPaused] = useState(false);
  const [visible, setVisible] = useState(open);

  useEffect(() => {
    setVisible(open);
  }, [open]);

  useEffect(() => {
    if (!open || paused) return;
    const timer = setTimeout(() => {
      onDismiss();
    }, 3500);
    return () => clearTimeout(timer);
  }, [open, paused, onDismiss]);

  if (!visible) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-4 backdrop-blur-md transition-opacity duration-300"
      style={{ backgroundColor: 'color-mix(in srgb, var(--bg-canvas) 88%, rgba(0,0,0,0.45))' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-splash-title"
      onClick={onDismiss}
    >
      <div
        className="surface-card w-full max-w-md rounded-3xl p-8 sm:p-10 text-center shadow-2xl space-y-6 border"
        style={{ borderColor: 'var(--border-color)' }}
        onClick={(e) => e.stopPropagation()}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
      >
        <div className="flex justify-center">
          <div
            className="inline-flex items-center justify-center bg-white rounded-full p-2.5 shadow-md border transition-transform duration-300 ease-out hover:scale-115 hover:shadow-xl cursor-pointer"
            style={{ borderColor: 'var(--border-color)' }}
          >
            <img
              src={BRAND_LOGO}
              alt="Vocal for Local Mart"
              className="w-36 h-36 sm:w-44 sm:h-44 object-contain select-none"
            />
          </div>
        </div>

        <div className="space-y-2">
          <h1
            id="welcome-splash-title"
            className="text-2xl sm:text-3xl font-bold tracking-tight text-balance"
          >
            Welcome to Vocal for Local Mart
          </h1>
          <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            Connecting buyers directly with verified nearby suppliers across India.
          </p>
        </div>

        <button
          type="button"
          onClick={onDismiss}
          className="btn-primary min-h-[46px] px-7 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 mx-auto"
        >
          <span>Continue</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
