import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

const BRAND_LOGO = '/assets/aistudio/image_cf8f03e6.png';

interface DownloadAppSectionProps {
  compact?: boolean;
}

export const DownloadAppSection: React.FC<DownloadAppSectionProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, install } = usePWAInstall();
  const [guide, setGuide] = useState<'android' | 'ios' | null>(null);

  if (isInstalled) return null;

  const handleAndroidClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) return;
    }
    setGuide('android');
  };

  return (
    <>
      <section
        className={`surface-card rounded-2xl flex flex-col ${
          compact ? 'p-4 gap-3' : 'p-5 sm:p-6 sm:flex-row sm:items-center justify-between gap-4'
        }`}
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <img
            src={BRAND_LOGO}
            alt="Vocal for Local Mart"
            className={`${
              compact ? 'w-11 h-11' : 'w-14 h-14'
            } rounded-full object-contain bg-white p-1 border shadow-sm shrink-0 transition-transform duration-300 ease-out hover:scale-120`}
            style={{ borderColor: 'var(--border-color)' }}
          />
          <div className="min-w-0">
            <h2 className={`${compact ? 'text-sm' : 'text-base'} font-semibold`}>
              Download Vocal for Local Mart App
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Get instant lead alerts and one-tap access on Android & iOS.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleAndroidClick}
            className="btn-primary min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
          >
            <Download className="w-4 h-4" />
            <span>Android App</span>
          </button>
          <button
            type="button"
            onClick={() => setGuide('ios')}
            className="min-h-[42px] px-4 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center gap-2 hover:opacity-85 transition"
            style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-surface)' }}
          >
            <Smartphone className="w-4 h-4" style={{ color: 'var(--accent-text)' }} />
            <span>iOS App</span>
          </button>
        </div>
      </section>

      {guide && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="surface-card w-full max-w-sm rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src={BRAND_LOGO}
                  alt="Vocal for Local Mart"
                  className="w-12 h-12 rounded-full object-contain bg-white p-0.5 border"
                  style={{ borderColor: 'var(--border-color)' }}
                />
                <div>
                  <h3 className="text-base font-semibold">
                    {guide === 'android' ? 'Install on Android' : 'Install on iPhone / iPad'}
                  </h3>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    Vocal for Local Mart Mobile App
                  </p>
                </div>
              </div>
              <button onClick={() => setGuide(null)} aria-label="Close" className="p-1 rounded-lg hover:opacity-75">
                <X className="w-4 h-4" />
              </button>
            </div>

            {guide === 'android' ? (
              <ol className="text-sm space-y-2 list-decimal pl-5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                <li>Open this site in <strong>Google Chrome</strong> on Android.</li>
                <li>Tap the <strong>⋮ Menu</strong> icon in the top-right corner.</li>
                <li>Choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
                <li>Tap <strong>Install</strong> to place the app icon on your phone.</li>
              </ol>
            ) : (
              <ol className="text-sm space-y-2 list-decimal pl-5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                <li>Open this site in <strong>Safari</strong> on your iPhone or iPad.</li>
                <li>Tap the <strong>Share</strong> button at the bottom toolbar.</li>
                <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                <li>Tap <strong>Add</strong> to launch it like a native app.</li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setGuide(null)}
              className="btn-primary w-full min-h-[42px] rounded-xl text-sm font-semibold"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};
