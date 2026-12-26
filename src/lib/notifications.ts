export interface MobileNotificationPayload {
  title: string;
  body: string;
  tag?: string;
  linkTab?: string;
  relatedId?: string;
}

export function isNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export async function requestMobileNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!isNotificationSupported()) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

export async function showMobileNotification(payload: MobileNotificationPayload): Promise<boolean> {
  if (!isNotificationSupported() || Notification.permission !== 'granted') return false;
  const options: NotificationOptions & { vibrate?: number[]; renotify?: boolean } = {
    body: payload.body,
    icon: '/pwa-192x192.png',
    badge: '/favicon-32x32.png',
    tag: payload.tag || (payload.relatedId ? `vfl-${payload.relatedId}` : undefined),
    vibrate: [200, 100, 200],
    renotify: true,
    data: {
      linkTab: payload.linkTab || 'requests',
      relatedId: payload.relatedId || '',
    },
  };

  // Prefer ServiceWorkerRegistration.showNotification (required on Android/iOS mobile browsers & PWAs)
  if ('serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.showNotification(payload.title, options);
        return true;
      }
      const readyReg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
      ]);
      if (readyReg) {
        await readyReg.showNotification(payload.title, options);
        return true;
      }
    } catch {
      // Fallback below
    }
  }

  try {
    new Notification(payload.title, {
      body: payload.body,
      icon: '/pwa-192x192.png',
      tag: options.tag,
    });
    return true;
  } catch {
    return false;
  }
}
