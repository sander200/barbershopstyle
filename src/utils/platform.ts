import { Capacitor } from '@capacitor/core';

export type RuntimePlatform = 'android' | 'ios' | 'web';

export function isNativePlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getRuntimePlatform(): RuntimePlatform {
  try {
    const p = Capacitor.getPlatform();
    if (p === 'android' || p === 'ios') return p;
    return 'web';
  } catch {
    return 'web';
  }
}

/**
 * In Android / iOS Capacitor WebView, Firebase popup OAuth fails or gets blocked.
 * Prioritize Email + Password authentication automatically on native mobile builds.
 */
export function shouldPrioritizeEmailPasswordAuth(): boolean {
  return isNativePlatform();
}

export function getNotificationNumericId(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  const positive = Math.abs(hash) % 2_000_000_000;
  return positive > 0 ? positive : 1;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function normalizeToUint8Array(data: Uint8Array | ArrayBuffer | Blob): Promise<Uint8Array> {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  const buffer = await data.arrayBuffer();
  return new Uint8Array(buffer);
}

export interface BinarySaveOptions {
  filename: string;
  mimeType: string;
  data: Uint8Array | ArrayBuffer | Blob;
  shareTitle?: string;
  shareText?: string;
}

/**
 * Downloads a binary file (PDF / Excel .xlsx) in Web browsers or writes & opens
 * the native Android/iOS Share/Save sheet when running inside Capacitor.
 */
export async function saveOrShareBinaryFile(
  options: BinarySaveOptions,
): Promise<{ mode: 'native-share' | 'native-file' | 'web-download'; uri?: string }> {
  const safeFilename = options.filename.replace(/[^a-zA-Z0-9._-]/g, '_');

  if (isNativePlatform()) {
    const bytes = await normalizeToUint8Array(options.data);
    const base64Data = uint8ArrayToBase64(bytes);
    const [{ Directory, Filesystem }, { Share }] = await Promise.all([
      import('@capacitor/filesystem'),
      import('@capacitor/share'),
    ]);

    try {
      const writeResult = await Filesystem.writeFile({
        path: safeFilename,
        data: base64Data,
        directory: Directory.Cache,
        recursive: true,
      });

      await Share.share({
        title: options.shareTitle || safeFilename,
        text: options.shareText || safeFilename,
        url: writeResult.uri,
        dialogTitle: options.shareTitle || safeFilename,
      });

      return { mode: 'native-share', uri: writeResult.uri };
    } catch {
      const docResult = await Filesystem.writeFile({
        path: `Barbershopstyle/${safeFilename}`,
        data: base64Data,
        directory: Directory.Documents,
        recursive: true,
      });
      return { mode: 'native-file', uri: docResult.uri };
    }
  }

  const bytes = await normalizeToUint8Array(options.data);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: options.mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeFilename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return { mode: 'web-download' };
}

export async function initNativeMobileShell(
  onReminderTap?: (payload: { appointmentId?: string; protocol?: string }) => void,
): Promise<void> {
  if (!isNativePlatform()) return;

  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar');
    await StatusBar.setStyle({ style: Style.Dark });
    await StatusBar.setBackgroundColor({ color: '#132B54' });
  } catch {
    // Non-fatal if plugin is unavailable in current shell
  }

  if (onReminderTap) {
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      await LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
        const extra = (event.notification?.extra || {}) as {
          appointmentId?: string;
          protocol?: string;
        };
        if (extra.appointmentId || extra.protocol) {
          onReminderTap(extra);
        }
      });
    } catch {
      // Ignore if LocalNotifications is unavailable
    }
  }
}

export async function requestReminderNotificationPermission(): Promise<'granted' | 'denied' | 'unsupported'> {
  if (isNativePlatform()) {
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      const current = await LocalNotifications.checkPermissions();
      if (current.display === 'granted') return 'granted';
      const requested = await LocalNotifications.requestPermissions();
      return requested.display === 'granted' ? 'granted' : 'denied';
    } catch {
      return 'unsupported';
    }
  }

  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  try {
    const res = await Notification.requestPermission();
    return res === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

export async function scheduleNativeReminder1h(params: {
  appointmentId: string;
  protocol: string;
  dateIso: string;
  timeHm: string;
  title: string;
  body: string;
}): Promise<boolean> {
  const target = new Date(`${params.dateIso}T${params.timeHm}:00`);
  if (Number.isNaN(target.getTime())) return false;
  const triggerAt = new Date(target.getTime() - 60 * 60 * 1000);
  const now = Date.now();
  // Do not schedule if the appointment already started more than 15 minutes ago
  if (target.getTime() < now - 15 * 60 * 1000) return false;
  const fireAt = triggerAt.getTime() <= now + 5000 ? new Date(now + 5000) : triggerAt;

  if (isNativePlatform()) {
    try {
      const perm = await requestReminderNotificationPermission();
      if (perm !== 'granted') return false;
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      const id = getNotificationNumericId(params.appointmentId);
      await LocalNotifications.cancel({ notifications: [{ id }] }).catch(() => null);
      await LocalNotifications.schedule({
        notifications: [
          {
            id,
            title: params.title,
            body: params.body,
            schedule: { at: fireAt, allowWhileIdle: true },
            extra: {
              appointmentId: params.appointmentId,
              protocol: params.protocol,
            },
          },
        ],
      });
      return true;
    } catch {
      return false;
    }
  }

  // Web Notification fallback when already inside the 1-hour reminder window
  if (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    Notification.permission === 'granted' &&
    triggerAt.getTime() <= now + 60_000
  ) {
    try {
      const n = new Notification(params.title, {
        body: params.body,
        tag: `barbershopstyle-1h-${params.appointmentId}`,
      });
      n.onclick = () => {
        window.focus();
      };
      return true;
    } catch {
      return false;
    }
  }

  return false;
}

export async function cancelNativeReminder1h(appointmentId: string): Promise<void> {
  if (!isNativePlatform()) return;
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    const id = getNotificationNumericId(appointmentId);
    await LocalNotifications.cancel({ notifications: [{ id }] });
  } catch {
    // Ignore
  }
}
