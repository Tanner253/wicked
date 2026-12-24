/*
 * Shows alerts while the site is closed (src/live/push.ts sends them). That is
 * all it does: it never touches a page or keeps a copy of one.
 */
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

self.addEventListener('push', event => {
  let m = {}
  try {
    m = event.data.json()
  } catch {
    // A browser may wake this up with nothing to say, and wants a notification all the same.
  }
  event.waitUntil(
    self.registration.showNotification(m.title || 'Wicked', {
      body: m.body || 'Something happened in the round.',
      tag: m.tag || 'wicked',
      icon: '/brand/app-192.png',
      badge: '/brand/badge.png',
      data: { url: m.url || '/' },
    }),
  )
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin)
  if (url.origin !== self.location.origin) return
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then(open => {
      const there = open.find(w => new URL(w.url).pathname === url.pathname)
      return there ? there.focus() : self.clients.openWindow(url.href)
    }),
  )
})
