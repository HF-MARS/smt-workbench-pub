/* ============================================================
   SMT 个人工作台 · Service Worker
   目标：装到手机/桌面后，断网也能打开界面（数据本来就在 localStorage）
   策略：
     - 页面导航：网络优先（强制绕过 HTTP 缓存），拿不到才回离线缓存
     - 同源静态资源（图标/manifest）：缓存优先，后台更新
     - sw.js 自身：绝不缓存
     - /api/* ：一律走网络，绝不缓存（参照站同步要实时）
   改完前端记得把 VER 加 1，老缓存会被清掉，新 worker 接管后页面自动刷新一次。
   v2（2026-12-01）：修「改了 HTML 但浏览器还开旧界面」——导航强制 cache:'reload'。
   ============================================================ */
'use strict';

const VER = 'smt-wb-pub-v9';  /* FPY 明细4组 + 共享盘四目录同步，老缓存自动换代 */
const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(VER);
    // 单个资源失败不整体失败（比如某个图标暂时缺）
    await Promise.all(PRECACHE.map((u) =>
      cache.add(new Request(u, { cache: 'reload' })).catch(() => {})
    ));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== VER).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // 跨域（如其它站点）：不拦
  if (url.origin !== self.location.origin) return;

  // 接口：直连网络
  if (url.pathname.indexOf('/api/') === 0) return;

  // worker 自身：永远走网络，避免「更新了半天还是旧的」
  if (url.pathname.slice(-6) === '/sw.js') return;

  // 页面导航：网络优先，且强制绕过 HTTP 缓存（server.js 给 HTML 的是 no-cache，
  // 但个别浏览器/代理仍会混存旧副本，这里再兜一层）
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const fresh = await fetch(req.url, { cache: 'reload', credentials: 'same-origin' });
        if (fresh && fresh.ok) {
          const cache = await caches.open(VER);
          cache.put('./', fresh.clone()).catch(() => {});
        }
        return fresh;
      } catch (err) {
        const cache = await caches.open(VER);
        return (await cache.match('./')) || (await cache.match('./index.html')) || Response.error();
      }
    })());
    return;
  }

  // 静态资源：先给缓存，同时后台换成新的
  e.respondWith((async () => {
    const cache = await caches.open(VER);
    const hit = await cache.match(req);
    if (hit) {
      fetch(req).then((res) => { if (res && res.ok) cache.put(req, res.clone()); }).catch(() => {});
      return hit;
    }
    try {
      const res = await fetch(req);
      if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
      return res;
    } catch (err) {
      return Response.error();
    }
  })());
});

/* 页面里点「立即更新」/ 检测到新版本时用 */
self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});
