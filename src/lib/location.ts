import { INDIAN_CITIES } from './themes';
import type { GeoLocation } from '../types';

function findNearestFallbackCity(lat: number, lng: number) {
  let best = INDIAN_CITIES[0];
  let bestDist = Infinity;
  for (const c of INDIAN_CITIES) {
    const d = Math.hypot(c.lat - lat, c.lng - lng);
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return best;
}

export async function reverseGeocodeCoords(lat: number, lng: number): Promise<GeoLocation> {
  const fallback = findNearestFallbackCity(lat, lng);
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`,
      { signal: controller.signal, headers: { Accept: 'application/json' } }
    );
    clearTimeout(timer);
    if (res.ok) {
      const data = await res.json();
      const addr = data?.address || {};
      const city =
        addr.city ||
        addr.town ||
        addr.village ||
        addr.suburb ||
        addr.county ||
        addr.state_district ||
        fallback.city;
      const state = addr.state || fallback.state;
      const area = addr.neighbourhood || addr.suburb || addr.road || '';
      return {
        city: String(city),
        state: String(state),
        lat: Math.round(lat * 10000) / 10000,
        lng: Math.round(lng * 10000) / 10000,
        address: area ? String(area) : undefined,
      };
    }
  } catch {
    // Fallback cleanly to nearest known Indian city if reverse geocoding is unreachable
  }
  return {
    city: fallback.city,
    state: fallback.state,
    lat: Math.round(lat * 10000) / 10000,
    lng: Math.round(lng * 10000) / 10000,
  };
}

export type LocationErrorCode = 'PERMISSION_DENIED' | 'UNAVAILABLE' | 'TIMEOUT' | 'UNSUPPORTED';

export class LocationError extends Error {
  code: LocationErrorCode;
  constructor(code: LocationErrorCode, message: string) {
    super(message);
    this.name = 'LocationError';
    this.code = code;
  }
}

export function isPermissionDeniedError(err: unknown): boolean {
  return err instanceof LocationError && err.code === 'PERMISSION_DENIED';
}

export function requestCurrentLocation(): Promise<GeoLocation> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new LocationError('UNSUPPORTED', 'Location access is not supported by this browser.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const geo = await reverseGeocodeCoords(pos.coords.latitude, pos.coords.longitude);
        resolve(geo);
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(
            new LocationError(
              'PERMISSION_DENIED',
              'Location permission was denied. Please allow location access to auto-detect your city and nearby suppliers.'
            )
          );
        } else if (err.code === err.TIMEOUT) {
          reject(new LocationError('TIMEOUT', 'Location request timed out. Please try again.'));
        } else {
          reject(new LocationError('UNAVAILABLE', 'Unable to detect your location right now. Please try again.'));
        }
      },
      { enableHighAccuracy: false, timeout: 9000, maximumAge: 60000 }
    );
  });
}
