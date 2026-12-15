// Mostra as notificações do Joe mesmo com o app fechado e abre o app no lugar certo ao tocar.
self.addEventListener('push', (e) => {
  let d = { titulo: 'CVS Facility', corpo: '', link: '#/' };
  try { d = { ...d, ...e.data.json() }; } catch (_) { if (e.data) d.corpo = e.data.text(); }
  e.waitUntil(self.registration.showNotification(d.titulo, { body: d.corpo, icon: 'agents/joe.webp', badge: 'icons/icon-192.png', data: { link: d.link }, tag: d.titulo }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const alvo = new URL(self.registration.scope + (e.notification.data && e.notification.data.link || '#/'));
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ws) => {
    for (const w of ws) if (w.url.startsWith(self.registration.scope)) { w.focus(); return w.navigate ? w.navigate(alvo.href) : undefined; }
    return clients.openWindow(alvo.href);
  }));
});
