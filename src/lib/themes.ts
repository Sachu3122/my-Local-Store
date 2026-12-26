import { ThemeId, LanguageCode } from '../types';

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  subtitle: string;
  swatches: [string, string, string];
  lightSwatch: string;
  darkSwatch: string;
  canvasPreview: string;
}

export const THEMES: ThemeMeta[] = [
  {
    id: 'midnight',
    name: 'Midnight / Royal Blue',
    subtitle: 'Royal blue, sky & burgundy accent',
    swatches: ['#1E2761', '#408EC6', '#7A2048'],
    lightSwatch: '#7A2048',
    darkSwatch: '#408EC6',
    canvasPreview: '#f2f4fa',
  },
  {
    id: 'earth',
    name: 'Earth Tones & Muted Teal',
    subtitle: 'Terracotta, soft beige & muted teal',
    swatches: ['#B85042', '#E7E8D1', '#A7BEAE'],
    lightSwatch: '#B85042',
    darkSwatch: '#A7BEAE',
    canvasPreview: '#f4f4ea',
  },
  {
    id: 'emerald-gold',
    name: 'Emerald & Gold',
    subtitle: 'Deep emerald paired with warm gold',
    swatches: ['#065F46', '#D97706', '#ECFDF5'],
    lightSwatch: '#065F46',
    darkSwatch: '#F59E0B',
    canvasPreview: '#f2f7f5',
  },
  {
    id: 'sunset',
    name: 'Sunset Orange',
    subtitle: 'Vibrant orange, clay & cool neutrals',
    swatches: ['#EA580C', '#9A5B47', '#F1F5F9'],
    lightSwatch: '#EA580C',
    darkSwatch: '#FB923C',
    canvasPreview: '#f5f6f8',
  },
  {
    id: 'clean',
    name: 'Clean White & Bold Pop',
    subtitle: 'Soft neutrals with 60-30-10 cobalt pop',
    swatches: ['#FFFFFF', '#E5E7EB', '#2563EB'],
    lightSwatch: '#2563EB',
    darkSwatch: '#60A5FA',
    canvasPreview: '#fafafa',
  },
];

export const VALID_THEME_IDS: ThemeId[] = ['midnight', 'earth', 'emerald-gold', 'sunset', 'clean'];

export function normalizeThemeId(value: string | null | undefined): ThemeId {
  if (value && VALID_THEME_IDS.includes(value as ThemeId)) {
    return value as ThemeId;
  }
  return 'clean';
}

export const LANGUAGES: Array<{ code: LanguageCode; label: string; native: string }> = [
  { code: 'en', label: 'English', native: 'English' },
  { code: 'hi', label: 'Hindi', native: 'हिन्दी' },
  { code: 'mr', label: 'Marathi', native: 'मराठी' },
  { code: 'ta', label: 'Tamil', native: 'தமிழ்' },
  { code: 'te', label: 'Telugu', native: 'తెలుగు' },
  { code: 'gu', label: 'Gujarati', native: 'ગુજરાતી' },
  { code: 'ml', label: 'Malayalam', native: 'മലയാളം' },
  { code: 'kn', label: 'Kannada', native: 'ಕನ್ನಡ' },
];

export const INDIAN_CITIES = [
  { city: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lng: 77.5946 },
  { city: 'Mumbai', state: 'Maharashtra', lat: 19.076, lng: 72.8777 },
  { city: 'Pune', state: 'Maharashtra', lat: 18.5204, lng: 73.8567 },
  { city: 'Delhi', state: 'Delhi NCR', lat: 28.6139, lng: 77.209 },
  { city: 'Hyderabad', state: 'Telangana', lat: 17.385, lng: 78.4867 },
  { city: 'Chennai', state: 'Tamil Nadu', lat: 13.0827, lng: 80.2707 },
  { city: 'Ahmedabad', state: 'Gujarat', lat: 23.0225, lng: 72.5714 },
  { city: 'Jaipur', state: 'Rajasthan', lat: 26.9124, lng: 75.7873 },
  { city: 'Surat', state: 'Gujarat', lat: 21.1702, lng: 72.8311 },
  { city: 'Indore', state: 'Madhya Pradesh', lat: 22.7196, lng: 75.8577 },
];

export const CATEGORIES = [
  'Others',
  // Transport, Cabs & Co-Passenger Rides
  'Cabs / Car Taxi',
  'Vacant Car / Co-Passenger Ride',
  'Auto Rickshaw & Bike Taxi',
  'Tempo, Goods Carrier & Logistics',
  'Bus, Van & Tempo Traveller Rental',
  'Packers & Movers',
  'Car / Bike Rental & Self-Drive',
  'EV Charging & Auto Repair / Garage',
  // E-Commerce & Daily Retail
  'Stationery & Office Supplies',
  'Books, Education & Printing',
  'Electronics & Mobile Accessories',
  'Computers, Laptops & IT Hardware',
  'Home Appliances & Kitchen',
  'Grocery, Kirana & Daily Needs',
  'Fruits, Vegetables & Dairy',
  'Fashion, Apparel & Footwear',
  'Jewellery, Watches & Eyewear',
  'Beauty, Cosmetics & Personal Care',
  'Baby Care, Kids & Toys',
  'Sports, Fitness & Outdoor',
  'Gifts, Crafts & Party Supplies',
  'Pet Food & Supplies',
  'Pharmacy, Health & Medical Supplies',
  'Furniture & Home Decor',
  'Luggage, Bags & Travel Gear',
  'Automobile Parts & Accessories',
  // Wholesale, Industrial & Local Services
  'Industrial Hardware',
  'Textiles & Handloom',
  'Solar & Electrical',
  'Packaging & Paper',
  'Agro & Spices',
  'Construction Material',
  'Furniture & Timber',
  'Machinery & Tools',
  'Real Estate & Rentals',
  'Home Services (Plumber, Electrician, AC)',
  'Catering, Food & Bakery',
  'Events, Photography & Decor',
  'Hotels, Homestays & PG',
  'Digital Services, Web & Marketing',
];

export const RIDE_CATEGORIES = new Set([
  'Cabs / Car Taxi',
  'Vacant Car / Co-Passenger Ride',
  'Auto Rickshaw & Bike Taxi',
  'Bus, Van & Tempo Traveller Rental',
  'Car / Bike Rental & Self-Drive',
]);

export function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatBudgetRange(min?: number | null, max?: number | null): string | null {
  if (typeof min === 'number' && typeof max === 'number' && max > 0) {
    return `${formatINR(min)} – ${formatINR(max)}`;
  }
  if (typeof max === 'number' && max > 0) {
    return `Up to ${formatINR(max)}`;
  }
  if (typeof min === 'number' && min > 0) {
    return `From ${formatINR(min)}`;
  }
  return null;
}

export function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'Just now';
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const days = Math.floor(hr / 24);
  return `${days}d ago`;
}
