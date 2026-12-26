import React, { useCallback, useEffect, useState } from 'react';
import {
  ShieldCheck,
  Users,
  Settings2,
  Tags,
  ClipboardList,
  Megaphone,
  Search,
  Lock,
  AlertTriangle,
  CheckCircle2,
  Ban,
  Trash2,
  Plus,
  RotateCcw,
  Send,
  History,
  Crown,
  Save,
  FileSpreadsheet,
} from 'lucide-react';
import type {
  AdminOverviewStats,
  AuditLogEntry,
  ProductRequest,
  SiteConfig,
  SubscriptionTier,
  User,
} from '../types';
import { apiRequest, setAuthToken } from '../lib/api';
import { formatINR, timeAgo } from '../lib/themes';
import { GoogleSheetsAdsPanel } from './GoogleSheetsAdsPanel';

type AdminTab = 'overview' | 'sheets' | 'maintenance' | 'users' | 'categories' | 'requests' | 'broadcast';

interface AdminStatus {
  isAdmin: boolean;
  needsBootstrap: boolean;
  envPasswordConfigured: boolean;
  adminEmail: string;
}

interface AdminDashboardProps {
  user: User | null;
  onUserUpdate: (u: User) => void;
  onSiteConfigUpdate: (cfg: SiteConfig) => void;
  onToast: (title: string, body: string) => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  user,
  onUserUpdate,
  onSiteConfigUpdate,
  onToast,
}) => {
  const [status, setStatus] = useState<AdminStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');

  // Auth / bootstrap form state
  const [adminEmail, setAdminEmail] = useState('a.one.portablecabin@gmail.com');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  // Dashboard data
  const [stats, setStats] = useState<AdminOverviewStats | null>(null);
  const [config, setConfig] = useState<SiteConfig | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'buyer' | 'supplier' | 'admin' | 'suspended'>('all');
  const [requests, setRequests] = useState<ProductRequest[]>([]);
  const [newCategory, setNewCategory] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);

  // Broadcast form
  const [bcAudience, setBcAudience] = useState<'all' | 'buyers' | 'suppliers'>('all');
  const [bcTitle, setBcTitle] = useState('');
  const [bcBody, setBcBody] = useState('');
  const [bcSending, setBcSending] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const res = await apiRequest<AdminStatus>('/api/admin/status');
      setStatus(res);
      if (res.adminEmail) setAdminEmail(res.adminEmail);
    } catch {
      setStatus(null);
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus, user?.id, user?.isAdmin]);

  const loadOverview = useCallback(async () => {
    try {
      const res = await apiRequest<{
        stats: AdminOverviewStats;
        siteConfig: SiteConfig;
        auditLogs: AuditLogEntry[];
      }>('/api/admin/overview');
      setStats(res.stats);
      setConfig(res.siteConfig);
      setAuditLogs(res.auditLogs);
      onSiteConfigUpdate(res.siteConfig);
    } catch (err) {
      onToast('Admin Error', err instanceof Error ? err.message : 'Unable to load admin overview.');
    }
  }, [onSiteConfigUpdate, onToast]);

  const loadUsers = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (userSearch.trim()) params.set('q', userSearch.trim());
      if (userFilter !== 'all') params.set('role', userFilter);
      const res = await apiRequest<{ users: User[] }>(`/api/admin/users?${params.toString()}`);
      setUsers(res.users);
    } catch {
      setUsers([]);
    }
  }, [userSearch, userFilter]);

  const loadRequests = useCallback(async () => {
    try {
      const res = await apiRequest<{ requests: ProductRequest[] }>('/api/admin/requests');
      setRequests(res.requests);
    } catch {
      setRequests([]);
    }
  }, []);

  const isAdminAuthenticated = Boolean(status?.isAdmin || user?.isAdmin);

  useEffect(() => {
    if (!isAdminAuthenticated) return;
    loadOverview();
  }, [isAdminAuthenticated, loadOverview]);

  useEffect(() => {
    if (!isAdminAuthenticated) return;
    if (activeTab === 'users') loadUsers();
    if (activeTab === 'requests') loadRequests();
  }, [isAdminAuthenticated, activeTab, loadUsers, loadRequests]);

  const storeBrowserCredential = async (email: string, password: string) => {
    try {
      const w = window as unknown as {
        PasswordCredential?: new (data: { id: string; password: string; name?: string }) => Credential;
      };
      if (rememberMe && w.PasswordCredential && navigator.credentials?.store) {
        const cred = new w.PasswordCredential({ id: email, password, name: 'Admin · Vocal for Local Mart' });
        await navigator.credentials.store(cred);
      }
    } catch {
      // Browser credential manager optional
    }
  };

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (adminPassword.length < 8) {
      setAuthError('Please choose an admin password of at least 8 characters.');
      return;
    }
    if (adminPassword !== adminConfirmPassword) {
      setAuthError('Passwords do not match.');
      return;
    }
    setAuthBusy(true);
    try {
      const res = await apiRequest<{ token: string; user: User }>('/api/admin/bootstrap', {
        method: 'POST',
        body: JSON.stringify({ email: adminEmail, password: adminPassword }),
      });
      await storeBrowserCredential(adminEmail, adminPassword);
      setAuthToken(res.token);
      onUserUpdate(res.user);
      setAdminPassword('');
      setAdminConfirmPassword('');
      onToast('Admin Account Ready', 'You are signed in to the site administration panel.');
      await loadStatus();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to complete admin setup.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthBusy(true);
    try {
      const res = await apiRequest<{ token: string; user: User }>('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ email: adminEmail, password: adminPassword, rememberMe }),
      });
      await storeBrowserCredential(adminEmail, adminPassword);
      setAuthToken(res.token);
      onUserUpdate(res.user);
      setAdminPassword('');
      onToast('Admin Signed In', 'Welcome to Vocal for Local Mart Admin Panel.');
      await loadStatus();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Invalid administrator credentials.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSaveSiteConfig = async (patch: Partial<SiteConfig> & { resetCategories?: boolean }) => {
    setSavingConfig(true);
    try {
      const res = await apiRequest<{ siteConfig: SiteConfig }>('/api/admin/site-config', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setConfig(res.siteConfig);
      onSiteConfigUpdate(res.siteConfig);
      onToast('Settings Saved', 'Site configuration updated across the platform.');
      loadOverview();
    } catch (err) {
      onToast('Save Failed', err instanceof Error ? err.message : 'Unable to update site settings.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleUpdateUser = async (targetId: string, patch: Record<string, unknown>, label: string) => {
    try {
      await apiRequest(`/api/admin/users/${targetId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      onToast('Access Updated', label);
      loadUsers();
      loadOverview();
    } catch (err) {
      onToast('Update Failed', err instanceof Error ? err.message : 'Could not update user.');
    }
  };

  const handleDeleteUser = async (target: User) => {
    try {
      await apiRequest(`/api/admin/users/${target.id}`, { method: 'DELETE' });
      onToast('User Removed', `${target.email} was removed.`);
      loadUsers();
      loadOverview();
    } catch (err) {
      onToast('Delete Failed', err instanceof Error ? err.message : 'Could not delete user.');
    }
  };

  const handleModerateRequest = async (id: string, patch: Record<string, unknown>, msg: string) => {
    try {
      await apiRequest(`/api/admin/requests/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      onToast('Request Updated', msg);
      loadRequests();
      loadOverview();
    } catch (err) {
      onToast('Update Failed', err instanceof Error ? err.message : 'Could not update request.');
    }
  };

  const handleDeleteRequest = async (id: string, title: string) => {
    try {
      await apiRequest(`/api/admin/requests/${id}`, { method: 'DELETE' });
      onToast('Request Deleted', `"${title}" has been removed.`);
      loadRequests();
      loadOverview();
    } catch (err) {
      onToast('Delete Failed', err instanceof Error ? err.message : 'Could not delete request.');
    }
  };

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bcTitle.trim() || !bcBody.trim()) return;
    setBcSending(true);
    try {
      const res = await apiRequest<{ sentCount: number }>('/api/admin/broadcast', {
        method: 'POST',
        body: JSON.stringify({ audience: bcAudience, title: bcTitle.trim(), body: bcBody.trim() }),
      });
      setBcTitle('');
      setBcBody('');
      onToast('Broadcast Sent', `Mobile & in-app alert sent to ${res.sentCount} user${res.sentCount === 1 ? '' : 's'}.`);
      loadOverview();
    } catch (err) {
      onToast('Broadcast Failed', err instanceof Error ? err.message : 'Could not send broadcast.');
    } finally {
      setBcSending(false);
    }
  };

  const handleAddCategory = () => {
    const trimmed = newCategory.trim();
    if (!trimmed || !config) return;
    if (config.categories.includes(trimmed)) {
      onToast('Already Exists', `"${trimmed}" is already in the category list.`);
      return;
    }
    const nextCats = [...config.categories, trimmed];
    setNewCategory('');
    handleSaveSiteConfig({ categories: nextCats });
  };

  const handleRemoveCategory = (cat: string) => {
    if (!config || cat === 'Others') return;
    const nextCats = config.categories.filter((c) => c !== cat);
    handleSaveSiteConfig({ categories: nextCats });
  };

  if (loadingStatus) {
    return (
      <div className="surface-card rounded-2xl p-10 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
        Checking administrator access...
      </div>
    );
  }

  // Admin First-Run Setup or Password Sign-In Gate
  if (!isAdminAuthenticated) {
    const needsSetup = Boolean(status?.needsBootstrap);
    return (
      <div className="max-w-md mx-auto surface-card rounded-2xl p-6 sm:p-8 space-y-5 shadow-md">
        <div className="flex items-center gap-3">
          <div
            className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' }}
          >
            <Lock className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight">
              {needsSetup ? 'Set Up Admin Panel' : 'Administrator Sign In'}
            </h1>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              {needsSetup
                ? 'First-run setup: claim your site administrator password'
                : 'Manage site access, maintenance mode, users, and categories'}
            </p>
          </div>
        </div>

        {authError && (
          <div
            className="px-3.5 py-2.5 rounded-lg border text-xs"
            style={{ borderColor: 'var(--danger)', backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
          >
            {authError}
          </div>
        )}

        <form onSubmit={needsSetup ? handleBootstrap : handleAdminLogin} method="post" className="space-y-4">
          <div>
            <label htmlFor="admin-email" className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              Administrator Email
            </label>
            <input
              id="admin-email"
              name="email"
              type="email"
              required
              autoComplete="username"
              value={adminEmail}
              onChange={(e) => setAdminEmail(e.target.value)}
              className="input-field w-full rounded-lg px-3.5 py-2.5 text-sm min-h-[44px]"
            />
          </div>

          <div>
            <label htmlFor="admin-password" className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              {needsSetup ? 'Create Admin Password (min 8 characters)' : 'Admin Password'}
            </label>
            <input
              id="admin-password"
              name="password"
              type="password"
              required
              minLength={needsSetup ? 8 : 1}
              autoComplete={needsSetup ? 'new-password' : 'current-password'}
              value={adminPassword}
              onChange={(e) => setAdminPassword(e.target.value)}
              placeholder={needsSetup ? 'Choose a strong password' : 'Enter administrator password'}
              className="input-field w-full rounded-lg px-3.5 py-2.5 text-sm min-h-[44px]"
            />
          </div>

          {needsSetup && (
            <div>
              <label htmlFor="admin-password-confirm" className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                Confirm Admin Password
              </label>
              <input
                id="admin-password-confirm"
                name="confirm-password"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={adminConfirmPassword}
                onChange={(e) => setAdminConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="input-field w-full rounded-lg px-3.5 py-2.5 text-sm min-h-[44px]"
              />
            </div>
          )}

          {!needsSetup && (
            <label className="flex items-center gap-2 text-xs cursor-pointer select-none" style={{ color: 'var(--text-secondary)' }}>
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="rounded accent-current"
                style={{ color: 'var(--accent)' }}
              />
              <span>Remember me &amp; stay signed in on this device</span>
            </label>
          )}

          <button
            type="submit"
            disabled={authBusy}
            className="btn-primary w-full min-h-[44px] rounded-xl text-sm font-semibold disabled:opacity-60"
          >
            {authBusy ? 'Please wait...' : needsSetup ? 'Claim Admin Access' : 'Sign In to Admin Panel'}
          </button>
        </form>

        <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          Admin credentials are hashed on the server. Setting <span className="font-mono">ADMIN_PASSWORD</span> in your environment overrides the claimed password automatically.
        </p>
      </div>
    );
  }

  const tabs: Array<{ id: AdminTab; label: string; Icon: React.ElementType }> = [
    { id: 'overview', label: 'Overview', Icon: ShieldCheck },
    { id: 'sheets', label: 'Google Sheets (Ads)', Icon: FileSpreadsheet },
    { id: 'maintenance', label: 'Site & Maintenance', Icon: Settings2 },
    { id: 'users', label: 'Users & Access', Icon: Users },
    { id: 'categories', label: 'Categories', Icon: Tags },
    { id: 'requests', label: 'Requests', Icon: ClipboardList },
    { id: 'broadcast', label: 'Push Broadcast', Icon: Megaphone },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-2.5">
            <ShieldCheck className="w-7 h-7" style={{ color: 'var(--accent-text)' }} />
            Admin Control Panel
          </h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Manage website access, maintenance mode, users, subscriptions, categories, and mobile alerts
          </p>
        </div>
        {config?.maintenanceMode && (
          <div
            className="px-3.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 self-start"
            style={{ borderColor: 'var(--warning)', backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }}
          >
            <AlertTriangle className="w-4 h-4" />
            Maintenance Mode Active
          </div>
        )}
      </div>

      {/* Sub-navigation */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {tabs.map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className="min-h-[40px] px-4 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition"
              style={{
                borderColor: active ? 'var(--accent)' : 'var(--border-color)',
                backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                color: active ? 'var(--accent-text)' : 'var(--text-secondary)',
              }}
            >
              <Icon className="w-4 h-4" />
              {label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && stats && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            {[
              { label: 'Total Users', value: stats.totalUsers, note: `${stats.totalBuyers} buyers · ${stats.totalSuppliers} suppliers` },
              { label: 'Verified Shops', value: stats.verifiedSuppliers, note: `${stats.activePaidSubscriptions} paid subscriptions` },
              { label: 'Active Requests', value: stats.openRequests, note: `${stats.totalRequests} total · ${stats.totalBids} bids` },
              { label: 'Google Ads Shown', value: stats.totalAdsShown ?? 0, note: `${stats.completedAds ?? 0} watched fully` },
              { label: 'Subscription Revenue', value: formatINR(stats.totalRevenue), note: `${stats.suspendedUsers} suspended · ${stats.adminUsers} admins` },
            ].map((card) => (
              <div key={card.label} className="surface-card rounded-2xl p-5 space-y-1">
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{card.label}</div>
                <div className="text-2xl font-bold font-mono-num">{card.value}</div>
                <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>{card.note}</div>
              </div>
            ))}
          </div>

          <div className="surface-card rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b flex items-center gap-2" style={{ borderColor: 'var(--border-color)' }}>
              <History className="w-4 h-4" style={{ color: 'var(--accent-text)' }} />
              <h2 className="text-sm font-semibold">Recent Admin Activity</h2>
            </div>
            <div className="divide-y max-h-80 overflow-y-auto" style={{ borderColor: 'var(--border-color)' }}>
              {auditLogs.length === 0 ? (
                <div className="p-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                  No admin actions recorded yet.
                </div>
              ) : (
                auditLogs.map((log) => (
                  <div key={log.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <span className="font-semibold">{log.action}</span>
                      {log.target && <span style={{ color: 'var(--text-secondary)' }}> · {log.target}</span>}
                      {log.details && <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>{log.details}</div>}
                    </div>
                    <span className="text-[11px] shrink-0" style={{ color: 'var(--text-muted)' }}>
                      {log.actorEmail} · {timeAgo(log.createdAt)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: GOOGLE SHEETS AD TRACKER */}
      {activeTab === 'sheets' && <GoogleSheetsAdsPanel onToast={onToast} />}

      {/* TAB 3: SITE & MAINTENANCE */}
      {activeTab === 'maintenance' && config && (
        <div className="surface-card rounded-2xl p-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[
              {
                key: 'maintenanceMode' as const,
                title: 'Maintenance Mode',
                desc: 'Temporarily lock the marketplace for non-admin visitors while updating the site.',
                value: config.maintenanceMode,
              },
              {
                key: 'registrationsOpen' as const,
                title: 'Allow New Registrations',
                desc: 'Enable or pause new buyer and supplier sign-ups.',
                value: config.registrationsOpen,
              },
              {
                key: 'allowGuestBrowsing' as const,
                title: 'Allow Guest Browsing',
                desc: 'Let desktop visitors browse requests and shops before signing in.',
                value: config.allowGuestBrowsing,
              },
              {
                key: 'requireVideoAdApproval' as const,
                title: 'Sponsor Ad on Request Posting',
                desc: 'Show a short 8-second sponsor ad before buyers broadcast any new request (including video posts).',
                value: config.requireVideoAdApproval,
              },
              {
                key: 'requirePhoneOtp' as const,
                title: 'Require Mobile OTP at Signup',
                desc: 'Enforce 6-digit OTP verification for new user mobile numbers.',
                value: config.requirePhoneOtp,
              },
              {
                key: 'announcementEnabled' as const,
                title: 'Show Announcement Banner',
                desc: 'Display a site-wide notice bar at the top of the app.',
                value: config.announcementEnabled,
              },
            ].map((item) => (
              <label
                key={item.key}
                className="flex items-start justify-between gap-4 p-4 rounded-xl border cursor-pointer"
                style={{
                  borderColor: item.value && item.key === 'maintenanceMode' ? 'var(--warning)' : 'var(--border-color)',
                  backgroundColor: item.value && item.key === 'maintenanceMode' ? 'var(--warning-soft)' : 'var(--bg-subtle)',
                }}
              >
                <div>
                  <div className="text-sm font-semibold">{item.title}</div>
                  <div className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>{item.desc}</div>
                </div>
                <input
                  type="checkbox"
                  checked={item.value}
                  onChange={(e) => setConfig({ ...config, [item.key]: e.target.checked })}
                  className="mt-1 w-4 h-4 accent-current shrink-0"
                  style={{ color: 'var(--accent)' }}
                />
              </label>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                Maintenance Message
              </label>
              <textarea
                rows={3}
                value={config.maintenanceMessage}
                onChange={(e) => setConfig({ ...config, maintenanceMessage: e.target.value })}
                className="input-field w-full rounded-lg px-3.5 py-2.5 text-sm"
              />
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                  Site Announcement Banner Text
                </label>
                <input
                  value={config.announcementText}
                  onChange={(e) => setConfig({ ...config, announcementText: e.target.value })}
                  placeholder="e.g., Festive discount: 20% off Annual Supplier Plans!"
                  className="input-field w-full rounded-lg px-3.5 py-2.5 text-sm min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                  Default Free Leads for New Suppliers
                </label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  value={config.defaultFreeLeadLimit}
                  onChange={(e) => setConfig({ ...config, defaultFreeLeadLimit: Number(e.target.value) || 0 })}
                  className="input-field w-32 rounded-lg px-3.5 py-2 text-sm font-mono-num min-h-[42px]"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              onClick={() =>
                handleSaveSiteConfig({
                  siteName: config.siteName,
                  maintenanceMode: config.maintenanceMode,
                  maintenanceMessage: config.maintenanceMessage,
                  registrationsOpen: config.registrationsOpen,
                  allowGuestBrowsing: config.allowGuestBrowsing,
                  requireVideoAdApproval: config.requireVideoAdApproval,
                  requirePhoneOtp: config.requirePhoneOtp,
                  defaultFreeLeadLimit: config.defaultFreeLeadLimit,
                  announcementEnabled: config.announcementEnabled,
                  announcementText: config.announcementText,
                })
              }
              disabled={savingConfig}
              className="btn-primary min-h-[44px] px-6 rounded-xl text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              {savingConfig ? 'Saving...' : 'Save Site Settings'}
            </button>
          </div>
        </div>
      )}

      {/* TAB 3: USERS & ACCESS */}
      {activeTab === 'users' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
              <input
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search by name, email, phone, or shop..."
                className="input-field w-full rounded-xl pl-9 pr-3 py-2.5 text-sm min-h-[42px]"
              />
            </div>
            <select
              value={userFilter}
              onChange={(e) => setUserFilter(e.target.value as typeof userFilter)}
              className="input-field rounded-xl px-3 py-2.5 text-sm min-h-[42px]"
            >
              <option value="all">All Users</option>
              <option value="buyer">Buyers</option>
              <option value="supplier">Suppliers</option>
              <option value="admin">Admins</option>
              <option value="suspended">Suspended</option>
            </select>
          </div>

          <div className="space-y-3">
            {users.map((u) => {
              const isSelf = u.id === user?.id;
              return (
                <div key={u.id} className="surface-card rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm">{u.name}</span>
                      <span className="text-[11px] capitalize px-2 py-0.5 rounded-md surface-subtle">{u.role}</span>
                      {u.isAdmin && (
                        <span className="text-[11px] font-semibold inline-flex items-center gap-1" style={{ color: 'var(--accent-text)' }}>
                          <Crown className="w-3 h-3" /> Admin
                        </span>
                      )}
                      {u.suspended && (
                        <span className="text-[11px] font-semibold inline-flex items-center gap-1" style={{ color: 'var(--danger)' }}>
                          <Ban className="w-3 h-3" /> Suspended
                        </span>
                      )}
                      {u.supplierProfile?.verified && (
                        <span className="text-[11px] font-semibold inline-flex items-center gap-1" style={{ color: 'var(--success)' }}>
                          <CheckCircle2 className="w-3 h-3" /> Verified
                        </span>
                      )}
                    </div>
                    <div className="text-xs break-all" style={{ color: 'var(--text-secondary)' }}>
                      {u.email} · {u.phone} · {u.location.city}
                    </div>
                    {u.supplierProfile && (
                      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {u.supplierProfile.businessName} · Leads: {u.supplierProfile.leadsUsed}/{u.supplierProfile.freeLeadLimit} · Tier: {u.supplierProfile.subscriptionTier}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {u.role === 'supplier' && u.supplierProfile && (
                      <>
                        <select
                          aria-label={`Subscription plan for ${u.name}`}
                          value={u.supplierProfile.subscriptionTier}
                          onChange={(e) =>
                            handleUpdateUser(
                              u.id,
                              { subscriptionTier: e.target.value as SubscriptionTier },
                              `${u.name} switched to ${e.target.value} plan.`
                            )
                          }
                          className="input-field rounded-lg px-2.5 py-1.5 text-xs min-h-[34px]"
                        >
                          <option value="free">Free</option>
                          <option value="weekly">Weekly (₹300)</option>
                          <option value="monthly">Monthly (₹799)</option>
                          <option value="annual">Annual (₹5999)</option>
                        </select>
                        <button
                          onClick={() =>
                            handleUpdateUser(
                              u.id,
                              { supplierVerified: !u.supplierProfile!.verified },
                              u.supplierProfile!.verified ? `Unverified ${u.name}` : `Verified ${u.name}`
                            )
                          }
                          className="min-h-[34px] px-3 rounded-lg border text-xs font-medium"
                          style={{ borderColor: 'var(--border-color)' }}
                        >
                          {u.supplierProfile.verified ? 'Unverify' : 'Verify Shop'}
                        </button>
                        <button
                          onClick={() =>
                            handleUpdateUser(
                              u.id,
                              { leadsUsed: 0 },
                              `Reset lead counter for ${u.name}`
                            )
                          }
                          className="min-h-[34px] px-3 rounded-lg border text-xs font-medium"
                          style={{ borderColor: 'var(--border-color)' }}
                        >
                          Reset Leads
                        </button>
                      </>
                    )}
                    {!u.emailVerified && (
                      <button
                        onClick={() => handleUpdateUser(u.id, { emailVerified: true }, `Verified email for ${u.name}`)}
                        className="min-h-[34px] px-3 rounded-lg border text-xs font-medium"
                        style={{ borderColor: 'var(--success)', color: 'var(--success)' }}
                      >
                        Verify Email
                      </button>
                    )}
                    {!isSelf && (
                      <>
                        <button
                          onClick={() =>
                            handleUpdateUser(
                              u.id,
                              { isAdmin: !u.isAdmin },
                              u.isAdmin ? `Removed admin access from ${u.name}` : `Granted admin access to ${u.name}`
                            )
                          }
                          className="min-h-[34px] px-3 rounded-lg border text-xs font-medium"
                          style={{ borderColor: 'var(--border-color)' }}
                        >
                          {u.isAdmin ? 'Revoke Admin' : 'Make Admin'}
                        </button>
                        <button
                          onClick={() =>
                            handleUpdateUser(
                              u.id,
                              { suspended: !u.suspended },
                              u.suspended ? `Unsuspended ${u.name}` : `Suspended ${u.name}`
                            )
                          }
                          className="min-h-[34px] px-3 rounded-lg border text-xs font-medium"
                          style={{
                            borderColor: u.suspended ? 'var(--success)' : 'var(--warning)',
                            color: u.suspended ? 'var(--success)' : 'var(--warning)',
                          }}
                        >
                          {u.suspended ? 'Restore' : 'Suspend'}
                        </button>
                        <button
                          onClick={() => handleDeleteUser(u)}
                          aria-label={`Delete ${u.name}`}
                          className="min-h-[34px] px-2.5 rounded-lg border text-xs"
                          style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 4: CATEGORIES */}
      {activeTab === 'categories' && config && (
        <div className="surface-card rounded-2xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">Marketplace Categories ({config.categories.length})</h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                Includes Cabs / Car Taxi, Vacant Car / Co-Passenger Ride, Stationery, and full E-Commerce categories
              </p>
            </div>
            <button
              onClick={() => handleSaveSiteConfig({ resetCategories: true })}
              className="min-h-[38px] px-3.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 self-start"
              style={{ borderColor: 'var(--border-color)' }}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restore Defaults
            </button>
          </div>

          <div className="flex gap-2">
            <input
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddCategory())}
              placeholder="Add new category (e.g., Intercity Shared Cab, Solar Pumps)..."
              className="input-field flex-1 min-w-0 rounded-xl px-3.5 py-2.5 text-sm min-h-[42px]"
            />
            <button
              onClick={handleAddCategory}
              disabled={!newCategory.trim() || savingConfig}
              className="btn-primary min-h-[42px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              Add
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            {config.categories.map((cat) => (
              <div
                key={cat}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs"
                style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}
              >
                <span>{cat}</span>
                {cat !== 'Others' && (
                  <button
                    onClick={() => handleRemoveCategory(cat)}
                    aria-label={`Remove ${cat}`}
                    className="opacity-55 hover:opacity-100 hover:text-red-500"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 5: REQUESTS MODERATION */}
      {activeTab === 'requests' && (
        <div className="space-y-3">
          {requests.length === 0 ? (
            <div className="surface-card rounded-2xl p-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
              No requests posted yet.
            </div>
          ) : (
            requests.map((r) => (
              <div key={r.id} className="surface-card rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="min-w-0 space-y-1">
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    {r.category} · {r.location.city} · {r.rangeKm} km · {r.bidCount || 0} bids · {timeAgo(r.createdAt)}
                  </div>
                  <div className="font-semibold text-sm truncate">{r.title}</div>
                  <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    By {r.buyerName} · Status: <span className="capitalize font-medium">{r.status}</span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <select
                    value={r.status}
                    onChange={(e) => handleModerateRequest(r.id, { status: e.target.value }, `Status set to ${e.target.value}`)}
                    className="input-field rounded-lg px-2.5 py-1.5 text-xs min-h-[34px]"
                  >
                    <option value="open">Open</option>
                    <option value="awarded">Awarded</option>
                    <option value="completed">Completed</option>
                    <option value="bought">Bought (24h disable)</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                  <button
                    onClick={() => handleDeleteRequest(r.id, r.title)}
                    className="min-h-[34px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1"
                    style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 6: PUSH BROADCAST */}
      {activeTab === 'broadcast' && (
        <form onSubmit={handleBroadcast} className="surface-card rounded-2xl p-6 space-y-4 max-w-2xl">
          <div>
            <h2 className="text-base font-semibold">Send Mobile &amp; In-App Broadcast</h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Deliver an instant announcement notification to active users across web and mobile
            </p>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>Audience</label>
            <select
              value={bcAudience}
              onChange={(e) => setBcAudience(e.target.value as typeof bcAudience)}
              className="input-field w-full rounded-lg px-3 py-2.5 text-sm min-h-[42px]"
            >
              <option value="all">All Active Users (Buyers &amp; Suppliers)</option>
              <option value="suppliers">Suppliers Only</option>
              <option value="buyers">Buyers Only</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>Notification Title</label>
            <input
              required
              value={bcTitle}
              onChange={(e) => setBcTitle(e.target.value)}
              placeholder="e.g., New Taxi & Vacant Car Ride category is live!"
              className="input-field w-full rounded-lg px-3.5 py-2.5 text-sm min-h-[42px]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>Message Body</label>
            <textarea
              required
              rows={3}
              value={bcBody}
              onChange={(e) => setBcBody(e.target.value)}
              placeholder="Write a concise message that displays cleanly on mobile lock screens..."
              className="input-field w-full rounded-lg px-3.5 py-2.5 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={bcSending}
            className="btn-primary min-h-[44px] px-6 rounded-xl text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60"
          >
            <Send className="w-4 h-4" />
            {bcSending ? 'Sending...' : 'Send Broadcast Notification'}
          </button>
        </form>
      )}
    </div>
  );
};
