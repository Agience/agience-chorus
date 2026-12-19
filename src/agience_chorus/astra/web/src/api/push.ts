// api/push.ts
//
// This device enrolled for push (Pharos design/reminders.md): its browser subscription, made with the
// node's own public key, is saved as a push subscription artifact in the person's Inbox, where Mantle,
// the one sender, finds it for each notice put there.

import { get } from '@/api/api';
import { keyedCreate } from '@/api/artifacts';

export const PUSH_SUBSCRIPTION_CONTENT_TYPE = 'application/vnd.agience.push-subscription+json';
const WORKER = '/push-sw.js';

/** Whether this browser can take a push at all. */
export function pushSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window
    && 'Notification' in window;
}

function keyBytes(b64url: string): Uint8Array {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64url.length % 4)) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

/** Whether this device already takes pushes for this person. */
export async function deviceEnrolled(): Promise<boolean> {
  if (!pushSupported()) return false;
  const reg = await navigator.serviceWorker.getRegistration(WORKER);
  return Boolean(reg && (await reg.pushManager.getSubscription()));
}

/** Enrol this device: the person allows notifications, the browser subscribes with the node's key,
 *  and the subscription is saved in their Inbox as it stands (its keys never leave for naming). */
export async function enrolThisDevice(inboxId: string): Promise<void> {
  if ((await Notification.requestPermission()) !== 'granted') {
    throw new Error('Notifications are off for this site in this browser.');
  }
  const reg = await navigator.serviceWorker.register(WORKER);
  const { public_key } = await get<{ public_key: string }>('/push/key');
  const sub = (await reg.pushManager.getSubscription())
    ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(public_key) }));
  const { endpoint, keys } = sub.toJSON();
  await keyedCreate({
    container_id: inboxId,
    content_type: PUSH_SUBSCRIPTION_CONTENT_TYPE,
    context: JSON.stringify({ title: 'This device', content_type: PUSH_SUBSCRIPTION_CONTENT_TYPE, endpoint, keys }),
  });
}
