/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  Bell,
  Search,
  MapPin,
  MessageSquare,
  Store,
  LayoutDashboard,
  Settings as SettingsIcon,
  Home,
  ClipboardList,
  Plus,
  Moon,
  Sun,
  Globe,
  ShieldCheck,
  LogOut,
  CheckCheck,
  X,
  ArrowRight,
  Star,
  AlertTriangle,
  Megaphone,
} from 'lucide-react';
import type {
  ChatMessage,
  LanguageCode,
  NotificationItem,
  ProductRequest,
  PublicSupplier,
  SiteConfig,
  ThemeId,
  User,
  UserRole,
} from './types';
import { TRANSLATIONS } from './lib/i18n';
import { CATEGORIES, LANGUAGES, formatBudgetRange, normalizeThemeId, timeAgo } from './lib/themes';
import { apiRequest, setAuthToken } from './lib/api';
import { showMobileNotification } from './lib/notifications';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { AuthModal } from './components/AuthModal';
import { EmailVerificationModal } from './components/EmailVerificationModal';
import { PostRequestModal } from './components/PostRequestModal';
import { RequestDetailModal } from './components/RequestDetailModal';
import { SuppliersView } from './components/SuppliersView';
import { VendorDashboard } from './components/VendorDashboard';
import { MessagesView } from './components/MessagesView';
import { SettingsView } from './components/SettingsView';
import { WelcomeSplash } from './components/WelcomeSplash';
import { DownloadAppSection } from './components/DownloadAppSection';
import { AdminDashboard } from './components/AdminDashboard';

type TabId = 'home' | 'requests' | 'suppliers' | 'dashboard' | 'messages' | 'settings' | 'admin';

const HERO_IMG = '/src/assets/images/hero_local_marketplace_1798026562812.jpg';
const BRAND_LOGO = '/assets/aistudio/image_cf8f03e6.png';

function detectMobileApp(): boolean {
  if (typeof window === 'undefined') return false;
  const isNarrow = window.matchMedia('(max-width: 767px)').matches;
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  const isMobileUA = /android|iphone|ipad|ipod|mobile/i.test(window.navigator.userAgent);
  return isNarrow || isStandalone || isMobileUA;
}

function readPref<T extends string>(key: string, fallback: T): T {
  try {
    return (localStorage.getItem(key) as T) || fallback;
  } catch {
    return fallback;
  }
}

function formatDeleteCountdown(deleteAfter?: string | null): string {
  if (!deleteAfter) return '24h';
  const diffMs = Math.max(0, new Date(deleteAfter).getTime() - Date.now());
  const hrs = Math.floor(diffMs / 3600_000);
  const mins = Math.floor((diffMs % 3600_000) / 60_000);
  if (hrs <= 0 && mins <= 0) return '<1m';
  if (hrs === 0) return `${mins}m`;
  return `${hrs}h ${mins}m`;
}

export default function App() {
  const isOnline = useOnlineStatus();

  // UI Preferences (persisted in localStorage)
  const [darkMode, setDarkMode] = useState<boolean>(() => readPref<'light' | 'dark'>('vfl_mode', 'light') === 'dark');
  const [theme, setTheme] = useState<ThemeId>(() => normalizeThemeId(readPref('vfl_theme', 'clean')));
  const [language, setLanguage] = useState<LanguageCode>(() => readPref<LanguageCode>('vfl_lang', 'en'));
  const t = TRANSLATIONS[language] || TRANSLATIONS.en;

  // Navigation & Auth
  const [tab, setTab] = useState<TabId>('home');
  const [user, setUser] = useState<User | null>(null);
  const [authChecking, setAuthChecking] = useState<boolean>(true);
  const [siteConfig, setSiteConfig] = useState<SiteConfig | null>(null);
  const [isMobileApp, setIsMobileApp] = useState<boolean>(() => detectMobileApp());
  const [showWelcome, setShowWelcome] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('vfl_welcomed') !== '1';
    } catch {
      return true;
    }
  });
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const dismissWelcome = React.useCallback(() => {
    setShowWelcome(false);
    try {
      sessionStorage.setItem('vfl_welcomed', '1');
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const update = () => setIsMobileApp(detectMobileApp());
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, []);
  // Restore persistent HttpOnly cookie session & site configuration on load/reload
  useEffect(() => {
    let active = true;
    const bootstrap = async () => {
      try {
        const [cfgRes, meRes] = await Promise.allSettled([
          apiRequest<{ siteConfig: SiteConfig }>('/api/site-config'),
          apiRequest<{ user: User; verificationRequired: boolean }>('/api/auth/me'),
        ]);
        if (!active) return;
        if (cfgRes.status === 'fulfilled' && cfgRes.value?.siteConfig) {
          setSiteConfig(cfgRes.value.siteConfig);
        }
        if (meRes.status === 'fulfilled' && meRes.value?.user) {
          setUser(meRes.value.user);
        }
      } finally {
        if (active) setAuthChecking(false);
      }
    };
    bootstrap();

    // Support notification deep-links via URL params or Service Worker postMessage
    const params = new URLSearchParams(window.location.search);
    const paramTab = params.get('tab') as TabId | null;
    const paramId = params.get('id');
    if (paramTab && ['home', 'requests', 'suppliers', 'dashboard', 'messages', 'settings', 'admin'].includes(paramTab)) {
      setTab(paramTab);
      if (paramTab === 'requests' && paramId) setSelectedRequestId(paramId);
      if (paramTab === 'messages' && paramId) setActiveConversationId(paramId);
    }

    const onSwMessage = (ev: MessageEvent) => {
      if (ev.data?.type === 'vfl-notification-click' && ev.data?.data) {
        const { linkTab, relatedId } = ev.data.data as { linkTab?: TabId; relatedId?: string };
        if (linkTab) setTab(linkTab);
        if (linkTab === 'requests' && relatedId) setSelectedRequestId(relatedId);
        if (linkTab === 'messages' && relatedId) setActiveConversationId(relatedId);
      }
    };
    navigator.serviceWorker?.addEventListener('message', onSwMessage);

    return () => {
      active = false;
      navigator.serviceWorker?.removeEventListener('message', onSwMessage);
    };
  }, []);

  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'register'>('login');
  const [authInitialRole, setAuthInitialRole] = useState<UserRole>('buyer');
  const [verifyPreviewCode, setVerifyPreviewCode] = useState<string | null>(null);
  const [showVerifyModal, setShowVerifyModal] = useState(false);

  // Marketplace Data
  const [requests, setRequests] = useState<ProductRequest[]>([]);
  const [featuredSuppliers, setFeaturedSuppliers] = useState<PublicSupplier[]>([]);
  const [reqSearch, setReqSearch] = useState('');
  const [reqCategory, setReqCategory] = useState('all');
  const [reqScope, setReqScope] = useState<'all' | 'mine' | 'radius'>('all');
  const [loadingRequests, setLoadingRequests] = useState(true);

  // Modals & Deep Links
  const [postModalOpen, setPostModalOpen] = useState(false);
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);

  // Real-Time Notifications & Chat Events
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);
  const [liveMessage, setLiveMessage] = useState<ChatMessage | null>(null);
  const [toast, setToast] = useState<{ title: string; body: string } | null>(null);

  const showToast = React.useCallback((title: string, body: string) => {
    setToast({ title, body });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  // Apply Dark Mode & Theme to <html>
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', darkMode);
    root.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('vfl_mode', darkMode ? 'dark' : 'light');
      localStorage.setItem('vfl_theme', theme);
      localStorage.setItem('vfl_lang', language);
    } catch {
      // ignore storage quota errors
    }
  }, [darkMode, theme, language]);

  // Load Public Requests & Featured Suppliers
  const loadRequests = React.useCallback(async () => {
    setLoadingRequests(true);
    try {
      const params = new URLSearchParams();
      if (reqCategory !== 'all') params.set('category', reqCategory);
      if (reqSearch.trim()) params.set('q', reqSearch.trim());
      if (reqScope === 'mine' && user) params.set('mine', 'true');
      if (reqScope === 'radius' && user?.role === 'supplier') params.set('withinRadius', 'true');
      const res = await apiRequest<{ requests: ProductRequest[] }>(`/api/requests?${params.toString()}`);
      setRequests(res.requests);
    } catch {
      setRequests([]);
    } finally {
      setLoadingRequests(false);
    }
  }, [reqCategory, reqSearch, reqScope, user]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  useEffect(() => {
    apiRequest<{ suppliers: PublicSupplier[] }>('/api/suppliers?rangeKm=100')
      .then((res) => setFeaturedSuppliers(res.suppliers.slice(0, 3)))
      .catch(() => setFeaturedSuppliers([]));
  }, []);

  // Load Notifications & Subscribe to SSE Stream when Signed In (works with both cookie & bearer auth)
  const loadNotifications = React.useCallback(async () => {
    if (!user) return;
    try {
      const res = await apiRequest<{ notifications: NotificationItem[]; unreadCount: number }>('/api/notifications');
      setNotifications(res.notifications);
      setUnreadCount(res.unreadCount);
    } catch {
      // ignore
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    loadNotifications();

    let es: EventSource | null = null;
    let cancelled = false;

    apiRequest<{ ticket: string }>('/api/events/ticket', { method: 'POST' })
      .then(({ ticket }) => {
        if (cancelled) return;
        es = new EventSource(`/api/events?ticket=${encodeURIComponent(ticket)}`);
        es.addEventListener('notification', (ev: MessageEvent) => {
          try {
            const item = JSON.parse(ev.data) as NotificationItem;
            setNotifications((prev) => [item, ...prev.slice(0, 49)]);
            setUnreadCount((c) => c + 1);
            showToast(item.title, item.body);
            showMobileNotification({
              title: item.title,
              body: item.body,
              linkTab: item.linkTab,
              relatedId: item.relatedId,
            });
          } catch {
            // ignore malformed event
          }
        });
        es.addEventListener('message', (ev: MessageEvent) => {
          try {
            const msg = JSON.parse(ev.data) as ChatMessage;
            setLiveMessage(msg);
          } catch {
            // ignore malformed event
          }
        });
      })
      .catch(() => {
        // SSE optional fallback: notifications remain loaded via REST
      });

    return () => {
      cancelled = true;
      es?.close();
    };
  }, [user, loadNotifications, showToast]);

  const handleAuthSuccess = (payload: {
    token: string;
    user: User;
    verificationRequired: boolean;
    verificationCodePreview?: string;
  }) => {
    setAuthToken(payload.token);
    setUser(payload.user);
    if (payload.verificationRequired) {
      setVerifyPreviewCode(payload.verificationCodePreview || null);
      setShowVerifyModal(true);
    } else {
      setVerifyPreviewCode(null);
      setShowVerifyModal(false);
    }
    showToast(`Welcome, ${payload.user.name}`, payload.user.role === 'supplier' ? 'Supplier dashboard ready.' : 'Post a product request to get local bids.');
    if (payload.user.role === 'supplier') {
      setTab('dashboard');
    } else {
      setTab('requests');
    }
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    setNotifications([]);
    setUnreadCount(0);
    setTab('home');
    showToast('Signed Out', 'You have safely signed out.');
  };

  const openAuth = (mode: 'login' | 'register', role: UserRole = 'buyer') => {
    setAuthInitialMode(mode);
    setAuthInitialRole(role);
    setAuthModalOpen(true);
  };

  const handleOpenChat = async (requestId: string, supplierId: string) => {
    if (!user) {
      openAuth('login', 'buyer');
      return;
    }
    try {
      const res = await apiRequest<{ conversation: { id: string } }>('/api/conversations', {
        method: 'POST',
        body: JSON.stringify({ requestId, supplierId }),
      });
      setSelectedRequestId(null);
      setActiveConversationId(res.conversation.id);
      setTab('messages');
    } catch (err) {
      showToast('Chat Unavailable', err instanceof Error ? err.message : 'Unable to open chat.');
    }
  };

  const handleMarkAllRead = async () => {
    await apiRequest('/api/notifications/read-all', { method: 'POST' }).catch(() => {});
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    setUnreadCount(0);
  };

  const handleNotificationClick = (n: NotificationItem) => {
    apiRequest(`/api/notifications/${n.id}/read`, { method: 'POST' }).catch(() => {});
    setNotifications((prev) => prev.map((item) => (item.id === n.id ? { ...item, read: true } : item)));
    setUnreadCount((c) => Math.max(0, c - (n.read ? 0 : 1)));
    setNotifOpen(false);
    if (n.linkTab === 'requests') {
      setTab('requests');
      if (n.relatedId) setSelectedRequestId(n.relatedId);
    } else if (n.linkTab === 'messages') {
      if (n.relatedId) setActiveConversationId(n.relatedId);
      setTab('messages');
    } else if (n.linkTab === 'dashboard') {
      setTab('dashboard');
    } else if (n.linkTab === 'suppliers') {
      setTab('suppliers');
    }
  };

  const primaryHeaderAction = () => {
    if (!user) {
      openAuth('login', 'buyer');
      return;
    }
    if (user.role === 'buyer') {
      if (!user.emailVerified) {
        setShowVerifyModal(true);
        return;
      }
      setPostModalOpen(true);
    } else {
      setTab('dashboard');
    }
  };

  const navItems: Array<{ id: TabId; label: string }> = [
    { id: 'home', label: t.navHome },
    { id: 'requests', label: t.navRequests },
    { id: 'suppliers', label: t.navSuppliers },
    { id: user?.role === 'supplier' ? 'dashboard' : 'messages', label: user?.role === 'supplier' ? t.navDashboard : t.navMessages },
    { id: 'settings', label: t.navSettings },
  ];

  const mobileTabs: Array<{ id: TabId; label: string; Icon: React.ElementType }> = [
    { id: 'home', label: t.navHome, Icon: Home },
    { id: 'requests', label: t.navRequests, Icon: ClipboardList },
    { id: 'suppliers', label: t.navSuppliers, Icon: Store },
    user?.role === 'supplier'
      ? { id: 'dashboard', label: t.navDashboard, Icon: LayoutDashboard }
      : { id: 'messages', label: t.navMessages, Icon: MessageSquare },
    { id: 'settings', label: t.navSettings, Icon: SettingsIcon },
  ];

  const activeCategories =
    siteConfig?.categories && siteConfig.categories.length > 0 ? siteConfig.categories : CATEGORIES;

  if (authChecking) {
    return (
      <div
        className="min-h-dvh flex flex-col items-center justify-center gap-3 px-6"
        style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
      >
        <img
          src={BRAND_LOGO}
          alt="Vocal for Local Mart"
          className="w-24 h-24 rounded-full object-contain bg-white p-1.5 border shadow-md"
          style={{ borderColor: 'var(--border-color)' }}
        />
        <p className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
          Restoring your session...
        </p>
      </div>
    );
  }

  // Site Maintenance Gate (Admins can still access / sign in to disable maintenance)
  if (siteConfig?.maintenanceMode && !user?.isAdmin && tab !== 'admin') {
    return (
      <div
        className="min-h-dvh flex flex-col items-center justify-center p-6 text-center gap-5"
        style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
      >
        <div className="surface-card rounded-2xl max-w-md w-full p-8 space-y-4 shadow-lg">
          <div
            className="w-12 h-12 mx-auto rounded-2xl flex items-center justify-center"
            style={{ backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }}
          >
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold">Under Maintenance</h1>
          <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {siteConfig.maintenanceMessage || 'We are performing scheduled maintenance. Please check back shortly.'}
          </p>
          <button
            onClick={() => setTab('admin')}
            className="min-h-[40px] px-4 rounded-xl border text-xs font-semibold hover:opacity-85 transition"
            style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}
          >
            Administrator Sign In
          </button>
        </div>
      </div>
    );
  }

  if (!user && (isMobileApp || siteConfig?.allowGuestBrowsing === false) && tab !== 'admin') {
    return (
      <div
        className="min-h-dvh flex flex-col px-4 py-5 pb-10"
        style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
      >
        <div className="max-w-lg w-full mx-auto flex items-center justify-end gap-2 mb-3">
          <label className="sr-only" htmlFor="mobile-gate-lang">{t.language}</label>
          <div className="relative flex items-center">
            <Globe className="w-3.5 h-3.5 absolute left-2.5 pointer-events-none opacity-60" />
            <select
              id="mobile-gate-lang"
              value={language}
              onChange={(e) => setLanguage(e.target.value as LanguageCode)}
              className="input-field rounded-lg pl-7 pr-2 py-1.5 text-xs min-h-[36px]"
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>{l.native}</option>
              ))}
            </select>
          </div>
          <button
            onClick={() => setDarkMode((d) => !d)}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="min-h-[36px] min-w-[36px] rounded-lg border flex items-center justify-center hover:opacity-80 transition"
            style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-surface)' }}
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        <div className="flex-1 flex flex-col items-center justify-start sm:justify-center gap-4">
          <AuthModal
            open={true}
            variant="page"
            initialMode={authInitialMode}
            initialRole={authInitialRole}
            categories={activeCategories}
            requirePhoneOtp={siteConfig?.requirePhoneOtp ?? true}
            t={t}
            onSuccess={handleAuthSuccess}
          />
          <button
            onClick={() => setTab('admin')}
            className="text-xs font-medium underline opacity-75 hover:opacity-100"
            style={{ color: 'var(--text-secondary)' }}
          >
            Site Administrator Panel
          </button>
          <div className="w-full max-w-lg mx-auto">
            <DownloadAppSection compact />
          </div>
        </div>

        {toast && (
          <div
            className="fixed bottom-4 right-4 left-4 z-50 surface-card rounded-2xl p-4 shadow-2xl border flex items-start justify-between gap-3"
            style={{ borderColor: 'var(--accent)' }}
            role="status"
          >
            <div className="min-w-0">
              <div className="text-sm font-semibold">{toast.title}</div>
              <div className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>{toast.body}</div>
            </div>
            <button onClick={() => setToast(null)} className="p-1 opacity-70 hover:opacity-100" aria-label="Dismiss notification">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <WelcomeSplash open={showWelcome} onDismiss={dismissWelcome} />
      </div>
    );
  }

  return (
    <div className="min-h-dvh flex flex-col" style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}>
      {/* Clean 3-Zone Top Bar (Desktop) & Compact Header (Mobile) */}
      <header
        className="sticky top-0 z-30 border-b backdrop-blur-md"
        style={{ backgroundColor: 'color-mix(in srgb, var(--bg-surface) 92%, transparent)', borderColor: 'var(--border-color)' }}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 sm:h-20 flex items-center justify-between gap-6">
          {/* Zone 1: Uploaded Brand Logo */}
          <button
            onClick={() => setTab('home')}
            className="group relative z-40 flex items-center gap-2.5 whitespace-nowrap shrink-0 focus:outline-none"
            aria-label="Vocal for Local Mart"
          >
            <img
              src={BRAND_LOGO}
              alt="Vocal for Local Mart"
              className="h-14 w-14 sm:h-[68px] sm:w-[68px] rounded-full object-contain bg-white p-1 border shadow-sm transition-transform duration-300 ease-out origin-top-left group-hover:scale-125 group-hover:shadow-xl"
              style={{ borderColor: 'var(--border-color)' }}
            />
            <span className="sr-only">Vocal for Local Mart</span>
          </button>

          {/* Zone 2: 5 concise single-line nav links (Desktop) */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium" aria-label="Primary navigation">
            {navItems.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className="py-1 whitespace-nowrap shrink-0 transition border-b-2"
                  style={{
                    borderColor: active ? 'var(--accent)' : 'transparent',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary CTA */}
          <button
            onClick={primaryHeaderAction}
            className="btn-primary min-h-[38px] sm:min-h-[40px] px-4 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
          >
            {user?.role === 'buyer' && <Plus className="w-4 h-4" />}
            {!user ? t.signIn : user.role === 'buyer' ? t.postRequest : t.navDashboard}
          </button>
        </div>
      </header>

      {/* Main Content Canvas */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 pb-24 md:pb-12 space-y-6">
        {/* Compact Workspace Utility Bar (Outside header: quick language, theme mode, alerts, profile) */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b" style={{ borderColor: 'var(--border-color)' }}>
          <div className="flex items-center gap-3 text-xs" style={{ color: 'var(--text-secondary)' }}>
            {user ? (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{user.name}</span>
                <span aria-hidden="true">·</span>
                <span className="capitalize">{user.role}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" />
                  {user.location.city}
                </span>
                {!user.emailVerified && (
                  <button
                    onClick={() => setShowVerifyModal(true)}
                    className="ml-1 font-semibold underline"
                    style={{ color: 'var(--warning)' }}
                  >
                    Verify email
                  </button>
                )}
              </div>
            ) : (
              <span>Hyperlocal B2B & retail marketplace across India</span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Quick Language Select */}
            <label className="sr-only" htmlFor="quick-lang">{t.language}</label>
            <div className="relative flex items-center">
              <Globe className="w-3.5 h-3.5 absolute left-2.5 pointer-events-none opacity-60" />
              <select
                id="quick-lang"
                value={language}
                onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                className="input-field rounded-lg pl-7 pr-2 py-1.5 text-xs min-h-[34px]"
              >
                {LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>{l.native}</option>
                ))}
              </select>
            </div>

            {/* Quick Dark/Light Toggle */}
            <button
              onClick={() => setDarkMode((d) => !d)}
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              className="min-h-[34px] min-w-[34px] rounded-lg border flex items-center justify-center hover:opacity-80 transition"
              style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-surface)' }}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Quick Chat Link for Suppliers (since Dashboard occupies their 4th nav slot) */}
            {user?.role === 'supplier' && (
              <button
                onClick={() => setTab('messages')}
                aria-label="Messages"
                className="min-h-[34px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-80"
                style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-surface)' }}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t.navMessages}</span>
              </button>
            )}

            {/* Notifications Drawer Trigger */}
            {user && (
              <div className="relative">
                <button
                  onClick={() => setNotifOpen((o) => !o)}
                  aria-label="Notifications"
                  className="min-h-[34px] min-w-[34px] px-2 rounded-lg border flex items-center justify-center gap-1 hover:opacity-80 transition"
                  style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-surface)' }}
                >
                  <Bell className="w-4 h-4" />
                  {unreadCount > 0 && (
                    <span className="font-mono-num text-[11px] font-bold" style={{ color: 'var(--accent-text)' }}>
                      {unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-40 bg-black/25 sm:hidden"
                      onClick={() => setNotifOpen(false)}
                      aria-hidden="true"
                    />
                    <div
                      className="fixed inset-x-3 top-20 z-50 sm:absolute sm:inset-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-80 sm:max-w-[calc(100vw-2rem)] sm:z-40 surface-card rounded-2xl shadow-2xl border overflow-hidden"
                      style={{ borderColor: 'var(--border-color)' }}
                      role="region"
                      aria-label="Notifications"
                    >
                      <div className="px-4 py-3 border-b flex items-center justify-between gap-2" style={{ borderColor: 'var(--border-color)' }}>
                        <span className="text-sm font-semibold truncate">{t.notifications}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          {unreadCount > 0 && (
                            <button onClick={handleMarkAllRead} className="text-xs flex items-center gap-1 hover:underline" style={{ color: 'var(--accent-text)' }}>
                              <CheckCheck className="w-3.5 h-3.5" />
                              Clear
                            </button>
                          )}
                          <button onClick={() => setNotifOpen(false)} className="p-1 rounded-md hover:opacity-75" aria-label="Close notifications">
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                      <div className="max-h-[65dvh] sm:max-h-80 overflow-y-auto divide-y" style={{ borderColor: 'var(--border-color)' }}>
                        {notifications.length === 0 ? (
                          <div className="p-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                            No alerts yet.
                          </div>
                        ) : (
                          notifications.map((n) => (
                            <button
                              key={n.id}
                              onClick={() => handleNotificationClick(n)}
                              className="w-full text-left px-4 py-3 hover:opacity-85 transition block"
                              style={{ backgroundColor: n.read ? 'transparent' : 'var(--accent-soft)' }}
                            >
                              <div className="flex items-start justify-between gap-2 min-w-0">
                                <span className="text-xs font-semibold break-words min-w-0 flex-1">{n.title}</span>
                                <span className="text-[10px] shrink-0 whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>{timeAgo(n.createdAt)}</span>
                              </div>
                              <p className="text-xs mt-0.5 break-words leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{n.body}</p>
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            <button
              onClick={() => setTab('admin')}
              title="Admin Control Panel"
              aria-label="Admin Control Panel"
              className="min-h-[34px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-80 transition"
              style={{
                borderColor: tab === 'admin' ? 'var(--accent)' : 'var(--border-color)',
                backgroundColor: tab === 'admin' ? 'var(--accent-soft)' : 'var(--bg-surface)',
                color: tab === 'admin' ? 'var(--accent-text)' : 'var(--text-primary)',
              }}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Admin</span>
            </button>

            {user && (
              <button
                onClick={handleLogout}
                title={t.signOut}
                aria-label={t.signOut}
                className="min-h-[34px] min-w-[34px] rounded-lg border flex items-center justify-center hover:opacity-80 transition"
                style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-surface)' }}
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Admin Site-Wide Announcement Banner */}
        {siteConfig?.announcementEnabled && siteConfig.announcementText.trim() && (
          <div
            className="surface-card rounded-xl px-4 py-2.5 flex items-center gap-2.5 text-xs font-medium border"
            style={{ borderColor: 'var(--accent)', backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' }}
          >
            <Megaphone className="w-4 h-4 shrink-0" />
            <span>{siteConfig.announcementText}</span>
          </div>
        )}

        {/* Unverified Email Reminder */}
        {user && !user.emailVerified && !showVerifyModal && (
          <div className="surface-card rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3" style={{ borderColor: 'var(--warning)', backgroundColor: 'var(--warning-soft)' }}>
            <span className="text-xs font-medium" style={{ color: 'var(--warning)' }}>
              Please verify your email address ({user.email}) to post requests or submit supplier bids.
            </span>
            <button onClick={() => setShowVerifyModal(true)} className="btn-primary min-h-[34px] px-3.5 rounded-lg text-xs font-semibold">
              {t.verifyCodeBtn}
            </button>
          </div>
        )}

        {/* VIEW 1: MARKET HOME */}
        {tab === 'home' && (
          <div className="space-y-12">
            {/* Editorial Split Hero */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center space-y-6 py-2">
                <div className="space-y-4">
                  <div className="text-xs font-medium" style={{ color: 'var(--accent-text)' }}>
                    Verified local commerce · Radius-based bidding
                  </div>
                  <h1 className="text-3xl sm:text-5xl font-bold tracking-tight leading-[1.1] text-balance">
                    {t.heroTitle}
                  </h1>
                  <p className="text-base leading-relaxed max-w-xl" style={{ color: 'var(--text-secondary)' }}>
                    {t.heroSubtitle}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    onClick={() => {
                      if (!user) openAuth('register', 'buyer');
                      else if (user.role === 'buyer') setPostModalOpen(true);
                      else setTab('requests');
                    }}
                    className="btn-primary min-h-[48px] px-6 rounded-xl text-sm font-semibold inline-flex items-center gap-2"
                  >
                    {t.heroCtaBuyer}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => {
                      if (!user) openAuth('register', 'supplier');
                      else if (user.role === 'supplier') setTab('dashboard');
                      else setTab('suppliers');
                    }}
                    className="min-h-[48px] px-6 rounded-xl border text-sm font-semibold hover:opacity-85 transition"
                    style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-surface)' }}
                  >
                    {t.heroCtaSupplier}
                  </button>
                </div>
              </div>

              <div className="lg:col-span-6">
                <div className="relative aspect-[16/10] lg:aspect-auto lg:h-full min-h-[260px] rounded-2xl overflow-hidden border surface-subtle" style={{ borderColor: 'var(--border-color)' }}>
                  <img
                    src={HERO_IMG}
                    alt="Local Indian wholesale market pavilion with verified suppliers"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/75 via-black/30 to-transparent" />
                  <div className="absolute bottom-4 left-5 right-5 text-white flex items-end justify-between gap-4">
                    <div>
                      <div className="text-xs opacity-85">Instant Radius Broadcast</div>
                      <div className="text-base font-semibold">Match verified shops within 5–200 km</div>
                    </div>
                    <span className="font-mono-num text-xs bg-white/15 backdrop-blur px-2.5 py-1 rounded-lg">
                      5 free leads
                    </span>
                  </div>
                </div>
              </div>
            </section>

            {/* Clean 4-column Value Strip */}
            <section className="grid grid-cols-2 lg:grid-cols-4 gap-6 py-6 border-y" style={{ borderColor: 'var(--border-color)' }}>
              {[
                { label: 'Free Supplier Trial', value: '5 free leads', note: 'Or watch a video for +1 more' },
                { label: 'Shop Verification', value: 'Min 3 photos', note: 'Real storefront gallery required' },
                { label: 'Private Communication', value: 'Chat & call', note: 'Phone sharing stays optional' },
                { label: 'Regional Access', value: '8 languages', note: '5 themes · Light & dark mode' },
              ].map((stat) => (
                <div key={stat.label} className="space-y-1">
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{stat.label}</div>
                  <div className="font-display text-xl font-bold">{stat.value}</div>
                  <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>{stat.note}</div>
                </div>
              ))}
            </section>

            {/* Download Mobile App (Android & iOS) */}
            <DownloadAppSection />

            {/* Featured Verified Local Suppliers */}
            <section className="space-y-5">
              <div className="flex items-end justify-between gap-4">
                <div>
                  <h2 className="text-xl sm:text-2xl font-bold tracking-tight">{t.verifiedSuppliers}</h2>
                  <p className="text-sm mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    Nearby businesses with verified email, shop photos, and active delivery coverage
                  </p>
                </div>
                <button
                  onClick={() => setTab('suppliers')}
                  className="text-sm font-semibold whitespace-nowrap hover:underline"
                  style={{ color: 'var(--accent-text)' }}
                >
                  View all →
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {featuredSuppliers.map((sup) => (
                  <button
                    key={sup.id}
                    onClick={() => setTab('suppliers')}
                    className="surface-card rounded-2xl overflow-hidden text-left hover:-translate-y-0.5 transition flex flex-col"
                  >
                    <div className="aspect-[4/3] w-full overflow-hidden surface-subtle">
                      <img src={sup.shopImages[0]} alt={sup.businessName} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                    </div>
                    <div className="p-5 space-y-1.5 flex-1 flex flex-col">
                      <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        {sup.category} · {sup.location.city}
                      </div>
                      <h3 className="font-semibold text-base">{sup.businessName}</h3>
                      <div className="pt-2 mt-auto flex items-center justify-between text-xs">
                        <span className="inline-flex items-center gap-1 font-mono-num">
                          <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                          {sup.rating.toFixed(1)} ({sup.reviewCount})
                        </span>
                        <span className="inline-flex items-center gap-1" style={{ color: 'var(--success)' }}>
                          <ShieldCheck className="w-3.5 h-3.5" />
                          Verified
                        </span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </section>

            {/* Recent Active Buyer Requests */}
            <section className="space-y-5">
              <div className="flex items-end justify-between gap-4">
                <div>
                  <h2 className="text-xl sm:text-2xl font-bold tracking-tight">{t.activeRequests}</h2>
                  <p className="text-sm mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    Open requirements receiving competitive supplier bids right now
                  </p>
                </div>
                <button
                  onClick={() => setTab('requests')}
                  className="text-sm font-semibold whitespace-nowrap hover:underline"
                  style={{ color: 'var(--accent-text)' }}
                >
                  Explore all →
                </button>
              </div>
              <div className="divide-y surface-card rounded-2xl overflow-hidden" style={{ borderColor: 'var(--border-color)' }}>
                {requests.slice(0, 4).map((req) => {
                  const isBought = req.status === 'bought';
                  return (
                    <button
                      key={req.id}
                      onClick={() => setSelectedRequestId(req.id)}
                      className={`w-full p-5 text-left flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition ${
                        isBought ? 'opacity-55' : 'hover:opacity-85'
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                          {req.category} · {req.location.city} · {req.rangeKm} km range · {timeAgo(req.createdAt)}
                        </div>
                        <h3 className={`font-semibold text-base truncate ${isBought ? 'line-through' : ''}`}>{req.title}</h3>
                        {req.description && (
                          <p className="text-sm line-clamp-1" style={{ color: 'var(--text-secondary)' }}>{req.description}</p>
                        )}
                      </div>
                      <div className="sm:text-right shrink-0">
                        <div className="font-mono-num text-base font-bold">
                          {isBought ? 'Bought · Disabled' : formatBudgetRange(req.budgetMin, req.budgetMax) || 'Open to quotes'}
                        </div>
                        <div className="text-xs font-medium mt-0.5" style={{ color: isBought ? 'var(--warning)' : 'var(--accent-text)' }}>
                          {isBought
                            ? `Auto-deletes in ${formatDeleteCountdown(req.deleteAfter)}`
                            : `${req.bidCount || 0} bid${req.bidCount === 1 ? '' : 's'}`}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {/* VIEW 2: BUYER REQUESTS & BIDDING EXPLORER */}
        {tab === 'requests' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">{t.activeRequests}</h1>
                <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>
                  Open product requirements matched by distance, budget, and category
                </p>
              </div>
              {(!user || user.role === 'buyer') && (
                <button
                  onClick={() => {
                    if (!user) openAuth('login', 'buyer');
                    else if (!user.emailVerified) setShowVerifyModal(true);
                    else setPostModalOpen(true);
                  }}
                  className="btn-primary min-h-[42px] px-5 rounded-xl text-sm font-semibold inline-flex items-center gap-2 shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  {t.postRequest}
                </button>
              )}
            </div>

            <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
                <input
                  value={reqSearch}
                  onChange={(e) => setReqSearch(e.target.value)}
                  placeholder={t.searchPlaceholder}
                  className="input-field w-full rounded-xl pl-9 pr-3 py-2.5 text-sm min-h-[42px]"
                />
              </div>
              <select
                value={reqCategory}
                onChange={(e) => setReqCategory(e.target.value)}
                className="input-field rounded-xl px-3 py-2.5 text-sm min-h-[42px]"
              >
                <option value="all">{t.allCategories}</option>
                {activeCategories.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              {user && (
                <div className="inline-flex p-1 rounded-xl surface-subtle shrink-0">
                  <button
                    onClick={() => setReqScope('all')}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-medium ${reqScope === 'all' ? 'shadow-sm' : 'opacity-70'}`}
                    style={reqScope === 'all' ? { backgroundColor: 'var(--bg-surface)' } : undefined}
                  >
                    All
                  </button>
                  {user.role === 'buyer' ? (
                    <button
                      onClick={() => setReqScope('mine')}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-medium ${reqScope === 'mine' ? 'shadow-sm' : 'opacity-70'}`}
                      style={reqScope === 'mine' ? { backgroundColor: 'var(--bg-surface)' } : undefined}
                    >
                      My Requests
                    </button>
                  ) : (
                    <button
                      onClick={() => setReqScope('radius')}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-medium ${reqScope === 'radius' ? 'shadow-sm' : 'opacity-70'}`}
                      style={reqScope === 'radius' ? { backgroundColor: 'var(--bg-surface)' } : undefined}
                    >
                      In My Radius
                    </button>
                  )}
                </div>
              )}
            </div>

            {loadingRequests ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="surface-card rounded-2xl p-5 h-44 animate-pulse" />
                ))}
              </div>
            ) : requests.length === 0 ? (
              <div className="surface-card rounded-2xl p-10 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
                {t.emptyRequests}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {requests.map((req) => {
                  const isBought = req.status === 'bought';
                  return (
                    <button
                      key={req.id}
                      onClick={() => setSelectedRequestId(req.id)}
                      className={`surface-card rounded-2xl overflow-hidden text-left transition flex flex-col ${
                        isBought ? 'opacity-60' : 'hover:-translate-y-0.5 hover:shadow-md'
                      }`}
                    >
                      <div className="flex items-start gap-4 p-5 flex-1">
                        {req.media[0]?.type === 'image' && (
                          <div className={`w-20 h-20 sm:w-24 sm:h-24 rounded-xl overflow-hidden shrink-0 surface-subtle ${isBought ? 'grayscale' : ''}`}>
                            <img src={req.media[0].url} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="text-xs flex flex-wrap items-center gap-x-1.5" style={{ color: isBought ? 'var(--warning)' : 'var(--text-muted)' }}>
                            <span>{req.category}</span>
                            <span>·</span>
                            <span className="capitalize font-medium">
                              {isBought ? 'Bought (Disabled)' : req.status}
                            </span>
                            <span>·</span>
                            <span>{timeAgo(req.createdAt)}</span>
                          </div>
                          <h3 className={`font-semibold text-base leading-snug line-clamp-2 ${isBought ? 'line-through' : ''}`}>
                            {req.title}
                          </h3>
                          {req.description && (
                            <p className="text-xs line-clamp-2" style={{ color: 'var(--text-secondary)' }}>{req.description}</p>
                          )}
                        </div>
                      </div>
                      <div className="px-5 py-3 border-t flex items-center justify-between text-xs" style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}>
                        <div className="font-mono-num font-semibold">
                          {isBought ? 'Disabled (24h)' : formatBudgetRange(req.budgetMin, req.budgetMax) || 'Open to quotes'}
                        </div>
                        <div className="flex items-center gap-2" style={{ color: isBought ? 'var(--warning)' : 'var(--text-secondary)' }}>
                          {isBought ? (
                            <span className="font-medium">Deletes in {formatDeleteCountdown(req.deleteAfter)}</span>
                          ) : (
                            <>
                              <span className="font-mono-num">{req.rangeKm} km</span>
                              <span>·</span>
                              <span className="font-semibold" style={{ color: 'var(--accent-text)' }}>
                                {req.bidCount || 0} bids
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* VIEW 3: SUPPLIERS DIRECTORY */}
        {tab === 'suppliers' && (
          <SuppliersView
            user={user}
            categories={activeCategories}
            t={t}
            onPostRequestToSupplier={() => {
              if (!user) openAuth('login', 'buyer');
              else if (user.role === 'buyer') setPostModalOpen(true);
              else setTab('requests');
            }}
          />
        )}

        {/* VIEW 4: VENDOR DASHBOARD */}
        {tab === 'dashboard' && (
          user ? (
            <VendorDashboard
              user={user}
              t={t}
              onUserUpdate={setUser}
              onOpenRequest={(id) => setSelectedRequestId(id)}
              onOpenToast={showToast}
            />
          ) : (
            <div className="surface-card rounded-2xl p-10 text-center space-y-4">
              <h2 className="text-xl font-bold">Vendor Lead Dashboard</h2>
              <p className="text-sm max-w-md mx-auto" style={{ color: 'var(--text-secondary)' }}>
                Sign in or register as a supplier with 3+ shop photos to receive matching leads inside your operating radius and start with 5 free leads.
              </p>
              <button onClick={() => openAuth('register', 'supplier')} className="btn-primary min-h-[44px] px-6 rounded-xl text-sm font-semibold">
                {t.heroCtaSupplier}
              </button>
            </div>
          )
        )}

        {/* VIEW 5: MESSAGES & NEGOTIATION */}
        {tab === 'messages' && (
          user ? (
            <MessagesView
              user={user}
              initialConversationId={activeConversationId}
              liveMessage={liveMessage}
              t={t}
            />
          ) : (
            <div className="surface-card rounded-2xl p-10 text-center space-y-4">
              <h2 className="text-xl font-bold">Direct Chat & Negotiation</h2>
              <p className="text-sm max-w-md mx-auto" style={{ color: 'var(--text-secondary)' }}>
                Sign in to negotiate offers, share phone numbers safely, or place masked in-app calls.
              </p>
              <button onClick={() => openAuth('login', 'buyer')} className="btn-primary min-h-[44px] px-6 rounded-xl text-sm font-semibold">
                {t.signIn}
              </button>
            </div>
          )
        )}

        {/* VIEW 6: SETTINGS (5 THEMES, LIGHT/DARK, 6 LANGUAGES, RADIUS, ALERTS, PWA) */}
        {tab === 'settings' && (
          <SettingsView
            user={user}
            categories={activeCategories}
            darkMode={darkMode}
            theme={theme}
            language={language}
            t={t}
            onToggleDark={setDarkMode}
            onSelectTheme={setTheme}
            onSelectLanguage={setLanguage}
            onUserUpdate={setUser}
            onOpenAdmin={() => setTab('admin')}
            onToast={showToast}
          />
        )}

        {/* VIEW 7: ADMIN CONTROL PANEL */}
        {tab === 'admin' && (
          <AdminDashboard
            user={user}
            onUserUpdate={setUser}
            onSiteConfigUpdate={setSiteConfig}
            onToast={showToast}
          />
        )}
      </main>

      {/* Quiet Footer (Desktop) */}
      <footer className="hidden md:block border-t py-6" style={{ borderColor: 'var(--border-color)' }}>
        <div className="max-w-7xl mx-auto px-6 lg:px-8 flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
          <span>Vocal for Local Mart · Supporting local businesses across India</span>
          <span>Secure verified trade · React & Node.js</span>
        </div>
      </footer>

      {/* Mobile Bottom Tab Navigation (Compact, <=15% combined sticky height with top bar) */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 border-t backdrop-blur-md pb-safe"
        style={{ backgroundColor: 'color-mix(in srgb, var(--bg-surface) 95%, transparent)', borderColor: 'var(--border-color)' }}
        aria-label="Mobile navigation"
      >
        <div className="grid grid-cols-5 h-15">
          {mobileTabs.map(({ id, label, Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                onClick={() => setTab(id)}
                className="flex flex-col items-center justify-center gap-0.5 min-h-[44px]"
                style={{ color: active ? 'var(--accent-text)' : 'var(--text-muted)' }}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-medium truncate max-w-full px-1">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Offline Banner */}
      {!isOnline && (
        <div className="fixed bottom-20 md:bottom-5 left-4 z-50 px-4 py-2 rounded-xl text-xs font-medium bg-amber-600 text-white shadow-lg">
          Offline Mode — Reconnecting when back online
        </div>
      )}

      {/* Real-Time Push Alert Toast */}
      {toast && (
        <div
          className="fixed bottom-20 md:bottom-5 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] surface-card rounded-2xl p-4 shadow-2xl border flex items-start justify-between gap-3"
          style={{ borderColor: 'var(--accent)' }}
          role="status"
        >
          <div className="min-w-0">
            <div className="text-sm font-semibold">{toast.title}</div>
            <div className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>{toast.body}</div>
          </div>
          <button onClick={() => setToast(null)} className="p-1 opacity-70 hover:opacity-100" aria-label="Dismiss notification">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Modals */}
      <AuthModal
        open={authModalOpen}
        initialMode={authInitialMode}
        initialRole={authInitialRole}
        categories={activeCategories}
        requirePhoneOtp={siteConfig?.requirePhoneOtp ?? true}
        t={t}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={handleAuthSuccess}
      />

      {user && showVerifyModal && (
        <EmailVerificationModal
          user={user}
          previewCode={verifyPreviewCode}
          t={t}
          onVerified={(verifiedUser) => {
            setUser(verifiedUser);
            setVerifyPreviewCode(null);
            setShowVerifyModal(false);
            showToast('Email Verified', 'Your account is now fully verified.');
          }}
          onUpdatePreviewCode={setVerifyPreviewCode}
          onClose={() => setShowVerifyModal(false)}
        />
      )}

      {user && (
        <PostRequestModal
          open={postModalOpen}
          user={user}
          categories={activeCategories}
          requireVideoAdApproval={siteConfig?.requireVideoAdApproval ?? true}
          t={t}
          onClose={() => setPostModalOpen(false)}
          onCreated={(req, notified) => {
            showToast('Request Broadcast!', `Sent "${req.title}" to ${notified} nearby supplier${notified === 1 ? '' : 's'}.`);
            loadRequests();
            setTab('requests');
            setSelectedRequestId(req.id);
          }}
        />
      )}

      <RequestDetailModal
        requestId={selectedRequestId}
        user={user}
        t={t}
        onClose={() => setSelectedRequestId(null)}
        onNeedAuth={() => {
          setSelectedRequestId(null);
          openAuth('login', 'supplier');
        }}
        onNeedUpgrade={() => setTab('dashboard')}
        onOpenChat={handleOpenChat}
        onUserUpdate={setUser}
        onChanged={loadRequests}
      />
      <WelcomeSplash open={showWelcome} onDismiss={dismissWelcome} />
    </div>
  );
}
