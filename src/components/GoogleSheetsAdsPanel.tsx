import React, { useCallback, useEffect, useState } from 'react';
import {
  FileSpreadsheet,
  RefreshCw,
  Plus,
  UploadCloud,
  ExternalLink,
  LogOut,
  AlertTriangle,
  CheckCircle2,
  X,
  BarChart3,
} from 'lucide-react';
import type { AdStatsResponse } from '../types';
import { apiRequest } from '../lib/api';
import {
  clearGoogleAccessToken,
  googleSignIn,
  googleSignOut,
  initGoogleAuth,
  type FirebaseUser,
} from '../lib/googleAuth';
import { GoogleSignInButton } from './GoogleSignInButton';

interface DriveSpreadsheet {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

interface SheetTabMeta {
  title: string;
  sheetId: number;
}

interface GoogleSheetsAdsPanelProps {
  onToast: (title: string, body: string) => void;
}

function safeSheetCell(value: string | number | null | undefined): string | number {
  if (typeof value === 'number') return value;
  const s = String(value ?? '');
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

function buildSummaryRows(stats: AdStatsResponse): Array<Array<string | number>> {
  const nowStr = new Date().toISOString();
  const rows: Array<Array<string | number>> = [
    ['Vocal for Local Mart — Google Ads Report', ''],
    ['Last Synced (UTC)', nowStr],
    ['', ''],
    ['Metric', 'Count'],
    ['Total Ads Shown (Started)', stats.totalStarted],
    ['Total Ads Completed', stats.totalCompleted],
    ['Request Posting Ads Shown', stats.requestAdsStarted],
    ['Request Posting Ads Completed', stats.requestAdsCompleted],
    ['Supplier Bonus Lead Ads Shown', stats.supplierAdsStarted],
    ['Supplier Bonus Lead Ads Completed', stats.supplierAdsCompleted],
    ['', ''],
    ['Date', 'Ads Shown', 'Completed', 'Request Ads', 'Supplier Lead Ads'],
  ];
  for (const day of stats.dailyBreakdown) {
    rows.push([day.date, day.started, day.completed, day.requestAds, day.supplierAds]);
  }
  return rows;
}

function buildEventRows(stats: AdStatsResponse): Array<Array<string | number>> {
  const rows: Array<Array<string | number>> = [
    ['Event ID', 'Date / Time (UTC)', 'Completed At (UTC)', 'Ad Type', 'Status', 'Duration (s)', 'User Name', 'User Email', 'Role'],
  ];
  for (const ev of stats.recentEvents) {
    rows.push([
      safeSheetCell(ev.id),
      safeSheetCell(ev.createdAt),
      safeSheetCell(ev.completedAt || ''),
      ev.purpose === 'post_video' ? 'Request Posting Ad' : 'Supplier Bonus Lead Ad',
      ev.status,
      ev.durationSeconds,
      safeSheetCell(ev.userName),
      safeSheetCell(ev.userEmail),
      safeSheetCell(ev.userRole),
    ]);
  }
  return rows;
}

export const GoogleSheetsAdsPanel: React.FC<GoogleSheetsAdsPanelProps> = ({ onToast }) => {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [googleUser, setGoogleUser] = useState<FirebaseUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // Live app ad stats
  const [adStats, setAdStats] = useState<AdStatsResponse | null>(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);

  // Google Drive / Sheets state
  const [spreadsheets, setSpreadsheets] = useState<DriveSpreadsheet[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);

  const [selectedFile, setSelectedFile] = useState<DriveSpreadsheet | null>(null);
  const [tabs, setTabs] = useState<SheetTabMeta[]>([]);
  const [selectedTab, setSelectedTab] = useState<string>('');
  const [sheetValues, setSheetValues] = useState<string[][]>([]);
  const [loadingSheet, setLoadingSheet] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);

  const [creatingSheet, setCreatingSheet] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [confirmSyncOpen, setConfirmSyncOpen] = useState(false);

  const loadAdStats = useCallback(async () => {
    setLoadingStats(true);
    setStatsError(null);
    try {
      const res = await apiRequest<AdStatsResponse>('/api/admin/ads/stats');
      setAdStats(res);
    } catch (err) {
      setStatsError(err instanceof Error ? err.message : 'Unable to load app ad counts.');
    } finally {
      setLoadingStats(false);
    }
  }, []);

  const handleUnauthorized = useCallback(() => {
    clearGoogleAccessToken();
    setAccessToken(null);
    setGoogleUser(null);
    setNeedsAuth(true);
    setAuthNotice('Your Google session expired. Please sign in again to continue.');
  }, []);

  const loadSpreadsheets = useCallback(
    async (token: string) => {
      setLoadingFiles(true);
      setDriveError(null);
      try {
        const query = encodeURIComponent(
          "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false"
        );
        const url = `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name,modifiedTime,webViewLink)&orderBy=modifiedTime%20desc&pageSize=25`;
        const res = await fetch(url, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        if (!res.ok) {
          throw new Error(`Could not list Google Spreadsheets (${res.status}).`);
        }
        const data = (await res.json()) as { files?: DriveSpreadsheet[] };
        setSpreadsheets(Array.isArray(data.files) ? data.files : []);
      } catch (err) {
        setDriveError(err instanceof Error ? err.message : 'Failed to load spreadsheets from Google Drive.');
      } finally {
        setLoadingFiles(false);
      }
    },
    [handleUnauthorized]
  );

  const readTabValues = useCallback(
    async (token: string, spreadsheetId: string, tabTitle: string) => {
      setLoadingSheet(true);
      setSheetError(null);
      try {
        const range = encodeURIComponent(`'${tabTitle.replace(/'/g, "''")}'!A1:I50`);
        const res = await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${range}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        if (!res.ok) {
          throw new Error(`Unable to read tab "${tabTitle}" (${res.status}).`);
        }
        const data = (await res.json()) as { values?: string[][] };
        setSheetValues(Array.isArray(data.values) ? data.values : []);
      } catch (err) {
        setSheetError(err instanceof Error ? err.message : 'Failed to read spreadsheet data.');
        setSheetValues([]);
      } finally {
        setLoadingSheet(false);
      }
    },
    [handleUnauthorized]
  );

  const selectSpreadsheet = useCallback(
    async (token: string, file: DriveSpreadsheet) => {
      setSelectedFile(file);
      setTabs([]);
      setSelectedTab('');
      setSheetValues([]);
      setSheetError(null);
      setLoadingSheet(true);
      try {
        const res = await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(file.id)}?fields=properties.title,sheets.properties(title,sheetId)`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        if (!res.ok) {
          throw new Error(`Unable to load spreadsheet metadata (${res.status}).`);
        }
        const meta = (await res.json()) as {
          sheets?: Array<{ properties?: { title?: string; sheetId?: number } }>;
        };
        const fetchedTabs: SheetTabMeta[] = (meta.sheets || [])
          .filter((s) => s.properties?.title)
          .map((s) => ({
            title: s.properties!.title!,
            sheetId: s.properties!.sheetId ?? 0,
          }));
        setTabs(fetchedTabs);
        if (fetchedTabs.length > 0) {
          const firstTitle = fetchedTabs[0].title;
          setSelectedTab(firstTitle);
          await readTabValues(token, file.id, firstTitle);
        } else {
          setLoadingSheet(false);
        }
      } catch (err) {
        setSheetError(err instanceof Error ? err.message : 'Failed to open spreadsheet.');
        setLoadingSheet(false);
      }
    },
    [handleUnauthorized, readTabValues]
  );

  useEffect(() => {
    loadAdStats();
  }, [loadAdStats]);

  useEffect(() => {
    const unsubscribe = initGoogleAuth(
      (signedInUser, token) => {
        setGoogleUser(signedInUser);
        setAccessToken(token);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
        loadSpreadsheets(token);
      },
      () => {
        setGoogleUser(null);
        setAccessToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, [loadSpreadsheets]);

  const handleGoogleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const result = await googleSignIn();
      setGoogleUser(result.user);
      setAccessToken(result.accessToken);
      setNeedsAuth(false);
      await Promise.all([loadAdStats(), loadSpreadsheets(result.accessToken)]);
    } catch (err) {
      setAuthNotice(
        err instanceof Error
          ? err.message
          : 'Sign-in was cancelled or blocked. Please allow pop-ups and try again.'
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleGoogleLogout = async () => {
    await googleSignOut();
    setGoogleUser(null);
    setAccessToken(null);
    setSpreadsheets([]);
    setSelectedFile(null);
    setTabs([]);
    setSelectedTab('');
    setSheetValues([]);
    setNeedsAuth(true);
  };

  const handleCreateSpreadsheet = async () => {
    if (!accessToken) return;
    setCreatingSheet(true);
    setDriveError(null);
    try {
      const res = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          properties: {
            title: 'Vocal for Local Mart - Google Ads Tracker',
          },
          sheets: [
            { properties: { title: 'Summary' } },
            { properties: { title: 'Ad Events' } },
          ],
        }),
      });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      if (!res.ok) {
        throw new Error(`Could not create Google Sheet (${res.status}).`);
      }
      const created = (await res.json()) as {
        spreadsheetId: string;
        spreadsheetUrl?: string;
        properties?: { title?: string };
      };
      const file: DriveSpreadsheet = {
        id: created.spreadsheetId,
        name: created.properties?.title || 'Vocal for Local Mart - Google Ads Tracker',
        modifiedTime: new Date().toISOString(),
        webViewLink: created.spreadsheetUrl,
      };
      setSpreadsheets((prev) => [file, ...prev]);
      await selectSpreadsheet(accessToken, file);
      onToast('Spreadsheet Created', `"${file.name}" is ready. Click Sync Ad Counts to write live data.`);
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Unable to create spreadsheet.');
    } finally {
      setCreatingSheet(false);
    }
  };

  const executeSyncToSheet = async () => {
    if (!accessToken || !selectedFile || !selectedTab || !adStats) return;
    setConfirmSyncOpen(false);
    setSyncing(true);
    setSheetError(null);
    try {
      const summaryRows = buildSummaryRows(adStats);
      const hasAdEventsTab = tabs.some((t) => t.title === 'Ad Events');

      const escapedTarget = `'${selectedTab.replace(/'/g, "''")}'`;
      const clearTargets = [`${escapedTarget}!A1:I500`];
      const dataPayload: Array<{ range: string; values: Array<Array<string | number>> }> = [
        { range: `${escapedTarget}!A1`, values: summaryRows },
      ];

      if (hasAdEventsTab && selectedTab !== 'Ad Events') {
        clearTargets.push(`'Ad Events'!A1:I500`);
        dataPayload.push({ range: `'Ad Events'!A1`, values: buildEventRows(adStats) });
      }

      const clearRes = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(selectedFile.id)}/values:batchClear`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ ranges: clearTargets }),
        }
      );
      if (clearRes.status === 401) {
        handleUnauthorized();
        return;
      }
      if (!clearRes.ok) {
        throw new Error(`Could not prepare spreadsheet for update (${clearRes.status}).`);
      }

      const updateRes = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(selectedFile.id)}/values:batchUpdate`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            valueInputOption: 'USER_ENTERED',
            data: dataPayload,
          }),
        }
      );
      if (updateRes.status === 401) {
        handleUnauthorized();
        return;
      }
      if (!updateRes.ok) {
        throw new Error(`Could not write ad counts to spreadsheet (${updateRes.status}).`);
      }

      await readTabValues(accessToken, selectedFile.id, selectedTab);
      onToast(
        'Synced to Google Sheets',
        `Updated "${selectedFile.name}" (${selectedTab}) with ${adStats.totalStarted} ads shown.`
      );
    } catch (err) {
      setSheetError(err instanceof Error ? err.message : 'Failed to sync ad data to Google Sheets.');
    } finally {
      setSyncing(false);
    }
  };

  if (isCheckingAuth) {
    return (
      <div className="surface-card rounded-2xl p-10 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
        Checking Google Sheets connection...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Real App Ad Stats Summary (always real DB data from server) */}
      <div className="surface-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4" style={{ color: 'var(--accent-text)' }} />
            <h2 className="text-sm font-semibold">Live Application Ad Counts</h2>
          </div>
          <button
            type="button"
            onClick={loadAdStats}
            disabled={loadingStats}
            className="min-h-[34px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5"
            style={{ borderColor: 'var(--border-color)' }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingStats ? 'animate-spin' : ''}`} />
            Refresh Counts
          </button>
        </div>

        {statsError && (
          <div
            className="px-3.5 py-2.5 rounded-lg border text-xs"
            style={{ borderColor: 'var(--danger)', backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
          >
            {statsError}
          </div>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: 'Total Ads Shown', value: adStats?.totalStarted ?? 0, note: `${adStats?.totalCompleted ?? 0} watched fully` },
            { label: 'Completed Ads', value: adStats?.totalCompleted ?? 0, note: 'Verified 8s completions' },
            { label: 'Request Posting Ads', value: adStats?.requestAdsStarted ?? 0, note: `${adStats?.requestAdsCompleted ?? 0} completed` },
            { label: 'Bonus Lead Ads', value: adStats?.supplierAdsStarted ?? 0, note: `${adStats?.supplierAdsCompleted ?? 0} completed` },
          ].map((item) => (
            <div key={item.label} className="p-4 rounded-xl surface-subtle space-y-1">
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{item.label}</div>
              <div className="text-2xl font-bold font-mono-num">{loadingStats && !adStats ? '—' : item.value}</div>
              <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>{item.note}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Signed-Out Google Connect Gate (no fake spreadsheet rows) */}
      {needsAuth ? (
        <div className="surface-card rounded-2xl p-6 sm:p-8 text-center space-y-4">
          <div
            className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' }}
          >
            <FileSpreadsheet className="w-6 h-6" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h2 className="text-lg font-bold">Connect Google Sheets &amp; Drive</h2>
            <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Sign in with Google to browse your spreadsheets, create a live Ads Tracker sheet, and sync the real number of ads shown in this app.
            </p>
          </div>
          {authNotice && (
            <div
              className="max-w-md mx-auto px-3.5 py-2.5 rounded-lg border text-xs"
              style={{ borderColor: 'var(--danger)', backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
            >
              {authNotice}
            </div>
          )}
          <div className="flex justify-center pt-1">
            <GoogleSignInButton
              onClick={handleGoogleLogin}
              disabled={isLoggingIn}
              label={isLoggingIn ? 'Connecting to Google...' : 'Sign in with Google'}
            />
          </div>
          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            Accesses your Google Drive and Google Sheets with your permission. Your token stays in memory only and is never stored on disk.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Connected Account Bar */}
          <div className="surface-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs">
              <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--success)' }} />
              <div>
                <div className="font-semibold">
                  Connected as {googleUser?.displayName || googleUser?.email || 'Google Account'}
                </div>
                {googleUser?.email && (
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{googleUser.email}</div>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCreateSpreadsheet}
                disabled={creatingSheet}
                className="btn-primary min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                <Plus className="w-3.5 h-3.5" />
                {creatingSheet ? 'Creating...' : 'Create Ads Tracker Sheet'}
              </button>
              <button
                type="button"
                onClick={() => accessToken && loadSpreadsheets(accessToken)}
                disabled={loadingFiles}
                className="min-h-[38px] px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5"
                style={{ borderColor: 'var(--border-color)' }}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingFiles ? 'animate-spin' : ''}`} />
                Refresh
              </button>
              <button
                type="button"
                onClick={handleGoogleLogout}
                className="min-h-[38px] px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5"
                style={{ borderColor: 'var(--border-color)', color: 'var(--text-secondary)' }}
              >
                <LogOut className="w-3.5 h-3.5" />
                Disconnect
              </button>
            </div>
          </div>

          {driveError && (
            <div
              className="px-4 py-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2"
              style={{ borderColor: 'var(--danger)', backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
            >
              <span>{driveError}</span>
              <button
                type="button"
                onClick={() => accessToken && loadSpreadsheets(accessToken)}
                className="font-semibold underline"
              >
                Retry
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Spreadsheet Picker */}
            <div className="surface-card rounded-2xl overflow-hidden flex flex-col">
              <div className="px-4 py-3 border-b flex items-center justify-between" style={{ borderColor: 'var(--border-color)' }}>
                <span className="text-xs font-semibold">Your Google Spreadsheets</span>
                <span className="text-[11px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
                  {spreadsheets.length}
                </span>
              </div>
              <div className="divide-y max-h-96 overflow-y-auto" style={{ borderColor: 'var(--border-color)' }}>
                {loadingFiles ? (
                  <div className="p-4 space-y-2.5">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="h-12 rounded-lg surface-subtle animate-pulse" />
                    ))}
                  </div>
                ) : spreadsheets.length === 0 ? (
                  <div className="p-6 text-center text-xs space-y-2" style={{ color: 'var(--text-muted)' }}>
                    <p>No spreadsheets found in your Google Drive.</p>
                    <p>Click <strong>Create Ads Tracker Sheet</strong> above to get started.</p>
                  </div>
                ) : (
                  spreadsheets.map((file) => {
                    const active = selectedFile?.id === file.id;
                    return (
                      <button
                        key={file.id}
                        type="button"
                        onClick={() => accessToken && selectSpreadsheet(accessToken, file)}
                        className="w-full text-left px-4 py-3 transition flex items-start gap-2.5 hover:opacity-90"
                        style={{
                          backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                        }}
                      >
                        <FileSpreadsheet className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold truncate">{file.name}</div>
                          {file.modifiedTime && (
                            <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                              Updated {new Date(file.modifiedTime).toLocaleDateString()}
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Selected Sheet Viewer & Sync Controls */}
            <div className="lg:col-span-2 surface-card rounded-2xl overflow-hidden flex flex-col">
              {!selectedFile ? (
                <div className="p-10 text-center text-xs space-y-2 my-auto" style={{ color: 'var(--text-muted)' }}>
                  <FileSpreadsheet className="w-8 h-8 mx-auto opacity-50" />
                  <p>Select a spreadsheet from the left or create a new Ads Tracker sheet to view and sync ad counts.</p>
                </div>
              ) : (
                <>
                  <div
                    className="px-5 py-3.5 border-b flex flex-wrap items-center justify-between gap-3"
                    style={{ borderColor: 'var(--border-color)' }}
                  >
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold truncate">{selectedFile.name}</h3>
                      {tabs.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 mt-2">
                          {tabs.map((tab) => {
                            const active = selectedTab === tab.title;
                            return (
                              <button
                                key={tab.sheetId}
                                type="button"
                                onClick={() => {
                                  setSelectedTab(tab.title);
                                  if (accessToken) readTabValues(accessToken, selectedFile.id, tab.title);
                                }}
                                className="px-2.5 py-1 rounded-lg border text-[11px] font-medium"
                                style={{
                                  borderColor: active ? 'var(--accent)' : 'var(--border-color)',
                                  backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                                  color: active ? 'var(--accent-text)' : 'var(--text-secondary)',
                                }}
                              >
                                {tab.title}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {selectedFile.webViewLink && (
                        <a
                          href={selectedFile.webViewLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[38px] px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5"
                          style={{ borderColor: 'var(--border-color)' }}
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Open Sheet
                        </a>
                      )}
                      <button
                        type="button"
                        disabled={syncing || !selectedTab || !adStats}
                        onClick={() => setConfirmSyncOpen(true)}
                        className="btn-primary min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                      >
                        <UploadCloud className="w-3.5 h-3.5" />
                        {syncing ? 'Syncing...' : 'Sync Ad Counts'}
                      </button>
                    </div>
                  </div>

                  {sheetError && (
                    <div
                      className="m-4 px-3.5 py-2.5 rounded-lg border text-xs"
                      style={{ borderColor: 'var(--danger)', backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
                    >
                      {sheetError}
                    </div>
                  )}

                  <div className="p-4 overflow-x-auto flex-1">
                    {loadingSheet ? (
                      <div className="space-y-2">
                        {[1, 2, 3, 4].map((i) => (
                          <div key={i} className="h-8 rounded surface-subtle animate-pulse" />
                        ))}
                      </div>
                    ) : sheetValues.length === 0 ? (
                      <div className="py-10 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                        This sheet tab is currently empty. Click <strong>Sync Ad Counts</strong> to populate it with live ad metrics.
                      </div>
                    ) : (
                      <table className="w-full text-xs border-collapse">
                        <tbody>
                          {sheetValues.map((row, rIdx) => (
                            <tr
                              key={rIdx}
                              className="border-b"
                              style={{
                                borderColor: 'var(--border-color)',
                                backgroundColor: rIdx === 0 ? 'var(--bg-subtle)' : 'transparent',
                              }}
                            >
                              {row.map((cell, cIdx) => (
                                <td
                                  key={cIdx}
                                  className={`px-3 py-2 whitespace-nowrap ${rIdx === 0 ? 'font-semibold' : ''}`}
                                >
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mandatory User Confirmation Dialog Before Overwriting Sheet Data */}
      {confirmSyncOpen && selectedFile && selectedTab && adStats && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-sheet-sync-title"
        >
          <div className="surface-card w-full max-w-md rounded-2xl shadow-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div
                  className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                  style={{ backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }}
                >
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <h2 id="confirm-sheet-sync-title" className="text-base font-bold">
                  Update Google Sheet?
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setConfirmSyncOpen(false)}
                aria-label="Cancel sync"
                className="p-1 rounded-lg hover:opacity-75"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              This will replace existing values (range <span className="font-mono">A1:I500</span>) in{' '}
              <strong style={{ color: 'var(--text-primary)' }}>{selectedFile.name}</strong> on tab{' '}
              <strong style={{ color: 'var(--text-primary)' }}>{selectedTab}</strong>
              {tabs.some((t) => t.title === 'Ad Events') && selectedTab !== 'Ad Events'
                ? ' and the Ad Events tab'
                : ''}{' '}
              with <strong style={{ color: 'var(--text-primary)' }}>{adStats.totalStarted} ads shown</strong> ({adStats.recentEvents.length} recent event rows and {adStats.dailyBreakdown.length} daily summary rows).
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmSyncOpen(false)}
                className="min-h-[40px] px-4 rounded-xl border text-xs font-medium"
                style={{ borderColor: 'var(--border-color)' }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executeSyncToSheet}
                className="btn-primary min-h-[40px] px-4 rounded-xl text-xs font-semibold"
              >
                Confirm &amp; Sync
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
