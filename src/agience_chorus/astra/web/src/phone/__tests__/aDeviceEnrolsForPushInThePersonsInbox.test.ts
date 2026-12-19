import { describe, it, expect, vi, beforeEach } from 'vitest';

const { get, keyedCreate } = vi.hoisted(() => ({ get: vi.fn(), keyedCreate: vi.fn() }));
vi.mock('@/api/api', () => ({ get }));
vi.mock('@/api/artifacts', () => ({ keyedCreate }));

import { enrolThisDevice, pushSupported, PUSH_SUBSCRIPTION_CONTENT_TYPE } from '../../api/push';

const subscription = {
  toJSON: () => ({ endpoint: 'https://push.example.test/send/1', keys: { p256dh: 'BPk', auth: 'au' } }),
};

describe('a device enrols for push in the person\'s Inbox', () => {
  const subscribe = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    subscribe.mockResolvedValue(subscription);
    const registration = { pushManager: { getSubscription: vi.fn().mockResolvedValue(null), subscribe } };
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { register: vi.fn().mockResolvedValue(registration), getRegistration: vi.fn().mockResolvedValue(undefined) },
    });
    Object.assign(window, { PushManager: class {}, Notification: { requestPermission: vi.fn().mockResolvedValue('granted') } });
    get.mockResolvedValue({ public_key: 'AQID' });
    keyedCreate.mockResolvedValue({ id: 'dev-1' });
  });

  it('subscribes with the node\'s key and saves the subscription in the Inbox', async () => {
    expect(pushSupported()).toBe(true);
    await enrolThisDevice('inbox-1');
    expect(get).toHaveBeenCalledWith('/push/key');
    expect(subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: new Uint8Array([1, 2, 3]) });
    const [body] = keyedCreate.mock.calls[0];
    expect(body.container_id).toBe('inbox-1');
    expect(body.content_type).toBe(PUSH_SUBSCRIPTION_CONTENT_TYPE);
    expect(JSON.parse(body.context)).toMatchObject({
      endpoint: 'https://push.example.test/send/1', keys: { p256dh: 'BPk', auth: 'au' },
    });
  });

  it('saves nothing when the person does not allow notifications', async () => {
    (window as unknown as { Notification: { requestPermission: () => Promise<string> } })
      .Notification.requestPermission = vi.fn().mockResolvedValue('denied');
    await expect(enrolThisDevice('inbox-1')).rejects.toThrow(/Notifications are off/);
    expect(keyedCreate).not.toHaveBeenCalled();
  });
});
