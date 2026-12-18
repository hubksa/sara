// يخزّن ملفات الواجهة فقط. لا يعترض أي طلب لـ Supabase ولا يخزّن بيانات المدعوات.
// VERSION يُختم تلقائياً برقم الحفظ عند النشر (scripts/build-site.sh). القيمة هنا للتشغيل المحلي فقط.
const VERSION = 'sara-dev';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/api.js', 'js/sb.js', 'js/config.js', 'js/ui.js', 'js/format.js', 'js/card.js',
  'js/scanner.js', 'js/result-sheet.js',
  'js/views/dashboard.js', 'js/views/invites.js', 'js/views/scan.js', 'js/views/search.js', 'js/views/layout.js', 'js/views/staff.js',
  'vendor/supabase.js', 'vendor/qrcode.js', 'vendor/jsQR.js',
  'fonts/Tajawal-Medium.ttf', 'fonts/Tajawal-Bold.ttf',
  'assets/invitation-template.png', 'assets/entry-pass-template.jpg',
  'assets/icons/icon-192.png', 'assets/icons/icon-512.png', 'assets/icons/maskable-512.png', 'assets/icons/apple-180.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((p) => new Request(p, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // Supabase وغيرها: الشبكة مباشرة
  if (req.mode === 'navigate') {
    // الصفحة: الشبكة أولاً لتصل التحديثات، والنسخة المخزنة عند انقطاع الاتصال
    e.respondWith(fetch(req).catch(() => caches.match('index.html')));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req)));
});
