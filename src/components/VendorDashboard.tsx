import React, { useEffect, useState } from 'react';
import {
  Download,
  CreditCard,
  ShieldCheck,
  Check,
  X,
  Lock,
  Smartphone,
  Building2,
  PlayCircle,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import type {
  PaymentRecord,
  ProductRequest,
  SubscriptionPlan,
  SubscriptionTier,
  User,
  VendorAnalytics,
} from '../types';
import { apiRequest, downloadVendorCsv } from '../lib/api';
import { formatBudgetRange, formatINR, timeAgo } from '../lib/themes';
import type { TranslationDict } from '../lib/i18n';
import { RewardAdModal } from './RewardAdModal';

interface VendorDashboardProps {
  user: User;
  t: TranslationDict;
  onUserUpdate: (u: User) => void;
  onOpenRequest: (requestId: string) => void;
  onOpenToast: (title: string, body: string) => void;
}

export const VendorDashboard: React.FC<VendorDashboardProps> = ({
  user,
  t,
  onUserUpdate,
  onOpenRequest,
  onOpenToast,
}) => {
  const [analytics, setAnalytics] = useState<VendorAnalytics | null>(null);
  const [leads, setLeads] = useState<ProductRequest[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  // Payment checkout modal state
  const [checkoutPlan, setCheckoutPlan] = useState<SubscriptionPlan | null>(null);
  const [order, setOrder] = useState<{
    orderId: string;
    planId: SubscriptionTier;
    planName: string;
    billingLabel?: string;
    durationDays?: number | null;
    amount: number;
    signature: string;
  } | null>(null);
  const [payMethod, setPayMethod] = useState<'upi' | 'card' | 'netbanking'>('upi');
  const [upiId, setUpiId] = useState('shopowner@upi');
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState('');
  const [showAdModal, setShowAdModal] = useState(false);

  const sp = user.supplierProfile;

  const loadDashboard = React.useCallback(async () => {
    setLoading(true);
    try {
      const [aRes, rRes, pRes, hRes] = await Promise.all([
        apiRequest<{ analytics: VendorAnalytics }>('/api/vendor/analytics'),
        apiRequest<{ requests: ProductRequest[] }>('/api/requests?withinRadius=true'),
        apiRequest<{ plans: SubscriptionPlan[] }>('/api/plans'),
        apiRequest<{ payments: PaymentRecord[] }>('/api/payments/history'),
      ]);
      setAnalytics(aRes.analytics);
      setLeads(rRes.requests);
      setPlans(pRes.plans);
      setPayments(hRes.payments);
    } catch {
      // Errors handled gracefully by empty states
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (sp) loadDashboard();
  }, [sp, loadDashboard]);

  if (!sp) {
    return (
      <div className="surface-card rounded-2xl p-10 text-center space-y-3">
        <h2 className="text-xl font-semibold">Supplier Dashboard</h2>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          Sign in with a Supplier account to track nearby buyer leads, analytics, CSV exports, and subscriptions.
        </p>
      </div>
    );
  }

  const currentPlan = plans.find((p) => p.id === sp.subscriptionTier) || plans[0];
  const freePercent = Math.min(100, Math.round((sp.leadsUsed / sp.freeLeadLimit) * 100));

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      await downloadVendorCsv();
      onOpenToast('CSV Export Ready', 'Your matched buyer leads file has been downloaded.');
    } catch (err) {
      onOpenToast('Export Failed', err instanceof Error ? err.message : 'Unable to export CSV.');
    } finally {
      setExporting(false);
    }
  };

  const handleSelectPlan = async (plan: SubscriptionPlan) => {
    if (plan.id === 'free') return;
    setPayError('');
    setCheckoutPlan(plan);
    try {
      const res = await apiRequest<{ order: typeof order }>('/api/payments/create-order', {
        method: 'POST',
        body: JSON.stringify({ planId: plan.id }),
      });
      setOrder(res.order);
    } catch (err) {
      setPayError(err instanceof Error ? err.message : 'Could not initiate order.');
    }
  };

  const handleConfirmPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order) return;
    setPaying(true);
    setPayError('');
    try {
      const res = await apiRequest<{ payment: PaymentRecord; user: User }>('/api/payments/verify', {
        method: 'POST',
        body: JSON.stringify({
          orderId: order.orderId,
          signature: order.signature,
          method: payMethod,
        }),
      });
      onUserUpdate(res.user);
      setCheckoutPlan(null);
      setOrder(null);
      const daysText = order.durationDays ? `${order.durationDays} days` : 'your billing period';
      onOpenToast('Subscription Activated', `${order.planName} is now active for ${daysText}.`);
      await loadDashboard();
    } catch (err) {
      setPayError(err instanceof Error ? err.message : 'Payment verification failed.');
    } finally {
      setPaying(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            {sp.category} · {sp.operatingRadiusKm} km operating radius
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight mt-0.5">{sp.businessName}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={handleExportCsv}
            disabled={exporting}
            className="min-h-[42px] px-4 rounded-xl border text-sm font-medium flex items-center gap-2 hover:opacity-85 transition"
            style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-surface)' }}
          >
            <Download className="w-4 h-4" />
            {exporting ? 'Exporting...' : t.exportCsv}
          </button>
          <a
            href="#subscription-plans"
            className="btn-primary min-h-[42px] px-4 rounded-xl text-sm font-semibold inline-flex items-center gap-2"
          >
            <CreditCard className="w-4 h-4" />
            {t.upgradePlan}
          </a>
        </div>
      </div>

      {/* Free 5-Lead Quota / Subscription Status Banner */}
      <div className="surface-card rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div className="space-y-2 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="font-semibold">
              Current Plan: {currentPlan?.name || sp.subscriptionTier}
            </span>
            <span className="font-mono-num text-xs" style={{ color: 'var(--text-secondary)' }}>
              {sp.subscriptionTier === 'free'
                ? `${sp.leadsUsed} / ${sp.freeLeadLimit} free leads used`
                : currentPlan?.leadLimit === null
                ? `${sp.leadsUsed} leads used · Unlimited`
                : `${sp.leadsUsed} / ${currentPlan?.leadLimit} leads used`}
            </span>
          </div>
          <div className="h-2.5 rounded-full overflow-hidden surface-subtle">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${
                  sp.subscriptionTier === 'free'
                    ? freePercent
                    : currentPlan?.leadLimit
                    ? Math.min(100, Math.round((sp.leadsUsed / currentPlan.leadLimit) * 100))
                    : 15
                }%`,
                backgroundColor:
                  sp.subscriptionTier === 'free' && sp.leadsUsed >= sp.freeLeadLimit
                    ? 'var(--danger)'
                    : 'var(--accent)',
              }}
            />
          </div>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {sp.subscriptionTier === 'free'
              ? sp.leadsUsed >= sp.freeLeadLimit
                ? `Your ${sp.freeLeadLimit} free leads are used. Subscribe below or watch a short sponsor video for +1 extra free lead.`
                : `You have ${Math.max(0, sp.freeLeadLimit - sp.leadsUsed)} free lead${sp.freeLeadLimit - sp.leadsUsed === 1 ? '' : 's'} remaining before requiring a paid plan.`
              : sp.subscriptionEndsAt
              ? `Active until ${new Date(sp.subscriptionEndsAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`
              : 'Active paid membership'}
          </p>
        </div>

        {sp.subscriptionTier === 'free' && sp.leadsUsed >= sp.freeLeadLimit && (
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowAdModal(true)}
              className="min-h-[42px] px-4 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
              style={{
                borderColor: 'var(--accent)',
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent-text)',
              }}
            >
              <PlayCircle className="w-4 h-4" />
              Watch Video (+1 Lead)
            </button>
            <a
              href="#subscription-plans"
              className="btn-primary min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
            >
              Subscribe
            </a>
          </div>
        )}
      </div>

      {/* KPI Metrics Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Matched Leads', value: analytics?.totalLeadsMatched ?? '—' },
          { label: 'Bids Submitted', value: analytics?.bidsSubmitted ?? '—' },
          { label: 'Win Rate', value: analytics ? `${analytics.conversionRate}%` : '—' },
          { label: 'Pipeline Value', value: analytics ? formatINR(analytics.totalPipelineValue) : '—' },
        ].map((kpi) => (
          <div key={kpi.label} className="surface-card rounded-2xl p-5">
            <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{kpi.label}</div>
            <div className="font-mono-num text-2xl font-bold mt-1.5">{kpi.value}</div>
          </div>
        ))}
      </div>

      {/* Analytics Chart */}
      <div className="surface-card rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">Lead & Bid Activity (6 Months)</h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              {currentPlan?.analyticsAccess
                ? 'Live tracking across your operating radius'
                : 'Preview chart · Upgrade to Market Plus for full analytics export'}
            </p>
          </div>
          {analytics && (
            <span className="font-mono-num text-xs" style={{ color: 'var(--text-secondary)' }}>
              Avg bid: {formatINR(analytics.avgBidAmount)}
            </span>
          )}
        </div>

        <div className="h-64 w-full">
          {loading || !analytics ? (
            <div className="h-full rounded-xl surface-subtle animate-pulse" />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.monthlyLeads} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" vertical={false} />
                <XAxis dataKey="month" tick={{ fill: 'var(--text-muted)', fontSize: 12 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: 'var(--text-muted)', fontSize: 12 }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-color)',
                    color: 'var(--text-primary)',
                    borderRadius: '10px',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="leads" name="Matched Leads" fill="var(--accent)" radius={[6, 6, 0, 0]} />
                <Bar dataKey="bids" name="Bids Sent" fill="var(--border-strong)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Matched Leads Table */}
      <div className="surface-card rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b flex flex-wrap items-center justify-between gap-2" style={{ borderColor: 'var(--border-color)' }}>
          <h2 className="text-base font-semibold">Incoming Leads Inside Your Radius ({leads.length})</h2>
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Click a row to view specs or submit a bid</span>
        </div>

        {leads.length === 0 ? (
          <div className="p-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
            No buyer requests found within your {sp.operatingRadiusKm} km operating radius.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[680px]">
              <thead>
                <tr className="text-xs border-b" style={{ color: 'var(--text-muted)', borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-subtle)' }}>
                  <th className="py-3 px-5 font-medium">Request</th>
                  <th className="py-3 px-4 font-medium">Category</th>
                  <th className="py-3 px-4 font-medium text-right">Distance</th>
                  <th className="py-3 px-4 font-medium text-right">Budget</th>
                  <th className="py-3 px-4 font-medium">Posted</th>
                  <th className="py-3 px-5 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y text-sm" style={{ borderColor: 'var(--border-color)' }}>
                {leads.map((lead) => (
                  <tr key={lead.id} className="hover:opacity-90 transition cursor-pointer" onClick={() => onOpenRequest(lead.id)}>
                    <td className="py-3.5 px-5 font-medium max-w-[260px] truncate">{lead.title}</td>
                    <td className="py-3.5 px-4 text-xs" style={{ color: 'var(--text-secondary)' }}>{lead.category}</td>
                    <td className="py-3.5 px-4 text-right font-mono-num text-xs">{lead.distanceKm} km</td>
                    <td className="py-3.5 px-4 text-right font-mono-num text-xs">
                      {formatBudgetRange(lead.budgetMin, lead.budgetMax) || 'Open to quotes'}
                    </td>
                    <td className="py-3.5 px-4 text-xs" style={{ color: 'var(--text-muted)' }}>{timeAgo(lead.createdAt)}</td>
                    <td className="py-3.5 px-5 text-right">
                      <button
                        onClick={(e) => { e.stopPropagation(); onOpenRequest(lead.id); }}
                        className="text-xs font-semibold hover:underline"
                        style={{ color: lead.hasBid ? 'var(--success)' : 'var(--accent-text)' }}
                      >
                        {lead.hasBid ? 'Update Bid' : 'Submit Bid'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Subscription Plans */}
      <section id="subscription-plans" className="space-y-4 scroll-mt-20">
        <div>
          <h2 className="text-xl font-bold">{t.subscriptionPlans}</h2>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Start with 5 free leads. Upgrade securely via UPI, card, or net banking whenever you need higher volume.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {plans.map((plan) => {
            const isCurrent = sp.subscriptionTier === plan.id;
            return (
              <div
                key={plan.id}
                className="surface-card rounded-2xl p-5 flex flex-col space-y-4"
                style={isCurrent ? { borderColor: 'var(--accent)' } : undefined}
              >
                <div>
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{plan.audience}</div>
                  <h3 className="text-base font-bold mt-1">{plan.name}</h3>
                  <div className="mt-2 font-mono-num">
                    <span className="text-2xl font-bold">{plan.priceMonthly === 0 ? 'Free' : formatINR(plan.priceMonthly)}</span>
                    {plan.priceMonthly > 0 && (
                      <span className="text-xs" style={{ color: 'var(--text-muted)' }}> / {plan.billingLabel}</span>
                    )}
                  </div>
                </div>

                <ul className="space-y-2 text-xs flex-1" style={{ color: 'var(--text-secondary)' }}>
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-start gap-2">
                      <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: 'var(--success)' }} />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>

                <button
                  disabled={isCurrent || plan.id === 'free'}
                  onClick={() => handleSelectPlan(plan)}
                  className={`min-h-[42px] w-full rounded-xl text-xs font-semibold transition ${
                    isCurrent || plan.id === 'free' ? 'border opacity-60 cursor-default' : 'btn-primary'
                  }`}
                  style={isCurrent || plan.id === 'free' ? { borderColor: 'var(--border-color)' } : undefined}
                >
                  {isCurrent ? 'Current Plan' : plan.id === 'free' ? 'Included on Signup' : `Choose ${plan.name}`}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Billing History */}
      {payments.length > 0 && (
        <div className="surface-card rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b" style={{ borderColor: 'var(--border-color)' }}>
            <h3 className="text-sm font-semibold">Payment & Renewal History</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[520px] text-xs">
              <thead>
                <tr className="border-b" style={{ color: 'var(--text-muted)', borderColor: 'var(--border-color)' }}>
                  <th className="py-2.5 px-5 font-medium">Order ID</th>
                  <th className="py-2.5 px-4 font-medium">Plan</th>
                  <th className="py-2.5 px-4 font-medium">Method</th>
                  <th className="py-2.5 px-4 font-medium text-right">Amount</th>
                  <th className="py-2.5 px-5 font-medium text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-color)' }}>
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="py-3 px-5 font-mono-num">{p.orderId}</td>
                    <td className="py-3 px-4 capitalize font-medium">{p.planId}</td>
                    <td className="py-3 px-4 uppercase">{p.method}</td>
                    <td className="py-3 px-4 text-right font-mono-num font-semibold">{formatINR(p.amount)}</td>
                    <td className="py-3 px-5 text-right" style={{ color: 'var(--text-muted)' }}>
                      {new Date(p.createdAt).toLocaleDateString('en-IN')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Secure Payment Checkout Modal */}
      {checkoutPlan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4" role="dialog" aria-modal="true">
          <div className="surface-card w-full max-w-md rounded-2xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b" style={{ borderColor: 'var(--border-color)' }}>
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4" style={{ color: 'var(--success)' }} />
                <h3 className="font-semibold text-base">Secure Subscription Checkout</h3>
              </div>
              <button onClick={() => { setCheckoutPlan(null); setOrder(null); }} className="p-1.5 rounded-lg" aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmPayment} className="p-6 space-y-5">
              <div className="p-4 rounded-xl surface-subtle flex items-center justify-between">
                <div>
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    {checkoutPlan.billingLabel === 'week'
                      ? 'Weekly Renewal (7 days)'
                      : checkoutPlan.billingLabel === 'year'
                      ? 'Annual Renewal (365 days)'
                      : 'Monthly Renewal (30 days)'}
                  </div>
                  <div className="font-semibold">{checkoutPlan.name}</div>
                </div>
                <div className="font-mono-num text-xl font-bold">{formatINR(checkoutPlan.priceMonthly)}</div>
              </div>

              {payError && (
                <div className="px-3.5 py-2.5 rounded-lg text-xs border" style={{ backgroundColor: 'var(--danger-soft)', borderColor: 'var(--danger)', color: 'var(--danger)' }}>
                  {payError}
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'upi', label: 'UPI', Icon: Smartphone },
                  { id: 'card', label: 'Card', Icon: CreditCard },
                  { id: 'netbanking', label: 'Bank', Icon: Building2 },
                ].map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPayMethod(id as 'upi' | 'card' | 'netbanking')}
                    className="p-3 rounded-xl border text-xs font-medium flex flex-col items-center gap-1.5 transition"
                    style={{
                      borderColor: payMethod === id ? 'var(--accent)' : 'var(--border-color)',
                      backgroundColor: payMethod === id ? 'var(--accent-soft)' : 'var(--bg-surface)',
                    }}
                  >
                    <Icon className="w-4 h-4" style={{ color: 'var(--accent-text)' }} />
                    {label}
                  </button>
                ))}
              </div>

              {payMethod === 'upi' && (
                <div>
                  <label className="block text-xs mb-1" style={{ color: 'var(--text-secondary)' }}>UPI ID (Sandbox Checkout)</label>
                  <input
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    placeholder="business@okicici"
                    className="input-field w-full rounded-lg px-3.5 py-2.5 text-sm min-h-[42px]"
                  />
                </div>
              )}

              <div className="flex items-start gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--success)' }} />
                <span>
                  Order signed & HMAC-verified on the server. Live gateway keys can be configured via environment variables without changing code.
                </span>
              </div>

              <button
                type="submit"
                disabled={paying || !order}
                className="btn-primary w-full min-h-[46px] rounded-xl text-sm font-semibold"
              >
                {paying ? 'Verifying payment...' : `${t.payNow} · ${formatINR(checkoutPlan.priceMonthly)}`}
              </button>
            </form>
          </div>
        </div>
      )}
      <RewardAdModal
        open={showAdModal}
        purpose="supplier_lead"
        onClose={() => setShowAdModal(false)}
        onSuccess={({ user: updatedUser }) => {
          if (updatedUser) {
            onUserUpdate(updatedUser);
            onOpenToast('+1 Free Lead Unlocked', 'You can now bid on one more buyer request for free!');
            loadDashboard();
          }
        }}
      />
    </div>
  );
};
