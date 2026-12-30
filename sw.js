self.addEventListener('push', (event) => {
  let alert = null;
  try {
    alert = event.data.json();
  } catch (e) {
    alert = null;
  }
  const readable = alert && typeof alert.title === 'string' && alert.title;
  const options = readable ? { body: alert.body, icon: 'board-icon.png', tag: alert.open, renotify: true, data: alert.open } : { icon: 'board-icon.png' };
  event.waitUntil(self.registration.showNotification(readable ? alert.title : 'The crew board needs you', options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const open = event.notification.data;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const board = windows[0];
      if (board) return Promise.resolve(board.focus()).then(() => open && board.postMessage({ open }));
      return self.clients.openWindow(open ? `./index.html?open=${encodeURIComponent(open)}` : './index.html');
    }),
  );
});
