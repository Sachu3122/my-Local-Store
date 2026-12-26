export type UserRole = 'buyer' | 'supplier';

export type ThemeId = 'midnight' | 'earth' | 'emerald-gold' | 'sunset' | 'clean';

export type LanguageCode = 'en' | 'hi' | 'mr' | 'ta' | 'te' | 'gu' | 'ml' | 'kn';

export type SubscriptionTier = 'free' | 'weekly' | 'monthly' | 'annual';

export interface GeoLocation {
  city: string;
  state: string;
  lat: number;
  lng: number;
  address?: string;
}

export interface NotificationPrefs {
  pushEnabled: boolean;
  emailEnabled: boolean;
  newLeads: boolean;
  messages: boolean;
  bidUpdates: boolean;
  subscriptionAlerts: boolean;
  minBudget?: number;
}

export interface SupplierProfile {
  businessName: string;
  category: string;
  gstNumber?: string;
  website?: string;
  description: string;
  operatingRadiusKm: number;
  shopImages: string[];
  verified: boolean;
  subscriptionTier: SubscriptionTier;
  subscriptionEndsAt?: string | null;
  leadsUsed: number;
  freeLeadLimit: number;
  rating: number;
  reviewCount: number;
  completedOrders: number;
  responseTimeMin: number;
  allowDirectCalls: boolean;
  allowShopVisits?: boolean;
}

export interface User {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  isAdmin?: boolean;
  suspended?: boolean;
  suspendedReason?: string;
  emailVerified: boolean;
  phoneVerified?: boolean;
  location: GeoLocation;
  notificationPrefs: NotificationPrefs;
  supplierProfile?: SupplierProfile;
  createdAt: string;
}

export interface SiteConfig {
  siteName: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  registrationsOpen: boolean;
  allowGuestBrowsing: boolean;
  requireVideoAdApproval: boolean;
  requirePhoneOtp: boolean;
  defaultFreeLeadLimit: number;
  announcementEnabled: boolean;
  announcementText: string;
  categories: string[];
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  actorEmail: string;
  action: string;
  target?: string;
  details?: string;
  createdAt: string;
}

export interface AdminOverviewStats {
  totalUsers: number;
  totalBuyers: number;
  totalSuppliers: number;
  verifiedSuppliers: number;
  suspendedUsers: number;
  adminUsers: number;
  totalRequests: number;
  openRequests: number;
  boughtRequests: number;
  totalBids: number;
  activePaidSubscriptions: number;
  totalRevenue: number;
  totalNotifications: number;
  totalAdsShown?: number;
  completedAds?: number;
}

export interface AdEvent {
  id: string;
  sessionId: string;
  userId: string;
  userName: string;
  userEmail: string;
  userRole: UserRole;
  purpose: 'post_video' | 'supplier_lead';
  status: 'started' | 'completed';
  durationSeconds: number;
  createdAt: string;
  completedAt?: string | null;
}

export interface AdDailyStat {
  date: string;
  started: number;
  completed: number;
  requestAds: number;
  supplierAds: number;
}

export interface AdStatsResponse {
  totalStarted: number;
  totalCompleted: number;
  requestAdsStarted: number;
  requestAdsCompleted: number;
  supplierAdsStarted: number;
  supplierAdsCompleted: number;
  dailyBreakdown: AdDailyStat[];
  recentEvents: AdEvent[];
}

export interface MediaAttachment {
  url: string;
  type: 'image' | 'video';
  name: string;
}

export interface ProductRequest {
  id: string;
  buyerId: string;
  buyerName: string;
  title: string;
  category: string;
  description?: string;
  quantity?: string;
  budgetMin?: number | null;
  budgetMax?: number | null;
  rangeKm: number;
  location: GeoLocation;
  media: MediaAttachment[];
  sharePhoneDirectly: boolean;
  allowInAppCalls: boolean;
  buyerPhone?: string;
  status: 'open' | 'awarded' | 'completed' | 'bought' | 'cancelled';
  acceptedBidId?: string | null;
  boughtAt?: string | null;
  deleteAfter?: string | null;
  videoApproved?: boolean;
  createdAt: string;
  bidCount?: number;
  distanceKm?: number;
  hasBid?: boolean;
  isPremiumLead?: boolean;
}

export interface Bid {
  id: string;
  requestId: string;
  supplierId: string;
  supplierName: string;
  businessName: string;
  supplierRating: number;
  supplierReviewCount: number;
  supplierVerified: boolean;
  supplierPhone?: string;
  supplierAllowCalls: boolean;
  distanceKm: number;
  amount: number;
  deliveryDays: number;
  note: string;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  text: string;
  type: 'text' | 'offer' | 'call_log' | 'contact_share';
  offerAmount?: number;
  createdAt: string;
}

export interface Conversation {
  id: string;
  requestId: string;
  requestTitle: string;
  buyerId: string;
  buyerName: string;
  buyerPhone?: string;
  supplierId: string;
  supplierName: string;
  businessName: string;
  supplierPhone?: string;
  contactShared: boolean;
  allowCalls: boolean;
  lastMessage?: string;
  lastMessageAt: string;
  unreadCount?: number;
}

export interface Review {
  id: string;
  requestId: string;
  requestTitle: string;
  fromUserId: string;
  fromUserName: string;
  fromRole: UserRole;
  toUserId: string;
  toUserName: string;
  rating: number;
  comment: string;
  verifiedPurchase: boolean;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  userId: string;
  title: string;
  body: string;
  type: 'lead' | 'bid' | 'message' | 'call' | 'subscription' | 'review' | 'system';
  linkTab?: string;
  relatedId?: string;
  read: boolean;
  createdAt: string;
}

export interface SubscriptionPlan {
  id: SubscriptionTier;
  name: string;
  audience: string;
  priceMonthly: number;
  billingLabel: string;
  durationDays: number | null;
  leadLimit: number | null;
  features: string[];
  analyticsAccess: boolean;
  priorityRanking: boolean;
  verifiedBadge: boolean;
}

export interface PaymentRecord {
  id: string;
  userId: string;
  orderId: string;
  planId: SubscriptionTier;
  amount: number;
  currency: string;
  method: 'upi' | 'card' | 'netbanking';
  status: 'paid' | 'pending' | 'failed';
  createdAt: string;
}

export interface VendorAnalytics {
  totalLeadsMatched: number;
  leadsUsed: number;
  freeLeadLimit: number;
  remainingLeads: number | null;
  bidsSubmitted: number;
  bidsWon: number;
  conversionRate: number;
  totalPipelineValue: number;
  wonValue: number;
  avgBidAmount: number;
  monthlyLeads: Array<{ month: string; leads: number; bids: number; won: number }>;
  categoryBreakdown: Array<{ category: string; count: number; value: number }>;
}

export interface PublicSupplier {
  id: string;
  name: string;
  location: GeoLocation;
  businessName: string;
  category: string;
  gstNumber?: string;
  website?: string;
  description: string;
  operatingRadiusKm: number;
  shopImages: string[];
  verified: boolean;
  subscriptionTier: SubscriptionTier;
  rating: number;
  reviewCount: number;
  completedOrders: number;
  responseTimeMin: number;
  allowDirectCalls: boolean;
  allowShopVisits?: boolean;
  distanceKm?: number;
}
