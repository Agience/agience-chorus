// This device's push receiver. A push names only a notice's title and the artifact it is about; a
// tap opens the app, where the notice waits in the Inbox and the artifact opens signed in.
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = {}; }
  event.waitUntil(self.registration.showNotification(String(data.title || 'Agience'), {
    icon: '/icon-192.png',
    tag: data.about || undefined,
    data: { about: data.about || '' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((open) => {
    const win = open.find((c) => 'focus' in c);
    return win ? win.focus() : self.clients.openWindow('/');
  }));
});
