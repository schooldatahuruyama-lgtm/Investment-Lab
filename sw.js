// アプリのファイルと読みこんだフォントを保存し、オフラインでも開けるようにする。
'use strict';

const VERSION = '2026-12-04-56ebf039ef';
const CACHE_PREFIX = 'investlab-';
const CACHE_NAME = CACHE_PREFIX + VERSION;
const FONT_CACHE = 'investlab-fonts-v1';
const PRECACHE = [
  './',
  'index.html',
  'teacher.html',
  'manifest.webmanifest',
  'assets/icon.svg',
  'assets/fonts/needed.json',
  'css/fonts.css',
  'css/app.css',
  'js/config.js',
  'js/rng.js',
  'js/data.js',
  'js/market.js',
  'js/portfolio.js',
  'js/store.js',
  'js/chart.js',
  'js/format.js',
  'js/cloud-config.js',
  'js/room.js',
  'js/cloud.js',
  'js/session.js',
  'js/teacher.js',
  'js/app.js'
];

function shouldSkipWaiting(registration) {
  return !registration?.active;
}

function appEntry(url, scope) {
  const target = new URL(url);
  const base = new URL(scope);
  if (target.origin !== base.origin) return null;
  const index = new URL('index.html', base);
  const teacher = new URL('teacher.html', base);
  if (target.pathname === teacher.pathname) return teacher.href;
  if (target.pathname === base.pathname || target.pathname === index.pathname) return index.href;
  return null;
}

function isAppEntry(url, scope) {
  return appEntry(url, scope) !== null;
}

async function navigate(request, entryUrl) {
  const cache = await caches.open(CACHE_NAME);
  return await cache.match(entryUrl) || fetch(request);
}

async function cacheFont(cache, request) {
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone()).catch(() => {});
  return response;
}

async function cachedAsset(request) {
  const cache = await caches.open(CACHE_NAME);
  return await cache.match(request, { ignoreSearch: true }) || fetch(request);
}

async function cacheNeededFonts(cache, scope) {
  const response = await cache.match(new URL('assets/fonts/needed.json', scope).href);
  if (!response) return;
  const { files } = await response.json();
  if (!Array.isArray(files)) return;

  const paths = new Set();
  for (const file of files) {
    if (typeof file !== 'string' || !file.endsWith('.woff2') ||
        !/^assets\/fonts\/(?:[\w.-]+\/)*[\w.-]+\.woff2$/.test(file) ||
        file.split('/').some((part) => part === '.' || part === '..')) continue;
    paths.add(file);
    if (paths.size === 300) break;
  }

  const fontCache = await caches.open(FONT_CACHE);
  const pending = paths.values();
  const saveFonts = async () => {
    for (const file of pending) {
      await cacheFont(fontCache, new URL(file, scope).href).catch(() => {});
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, paths.size) }, saveFonts));
}

if (typeof self !== 'undefined') {
  const scope = new URL(self.registration.scope);
  const fontPath = new URL('assets/fonts/', scope).pathname;
  let fontPrefetch;

  self.addEventListener('install', (event) => {
    event.waitUntil(caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE.map((path) => new Request(path, { cache: 'reload' }))))
      .then(() => {
        if (shouldSkipWaiting(self.registration)) return self.skipWaiting();
      }));
  });

  self.addEventListener('activate', (event) => {
    event.waitUntil(caches.keys().then((keys) => Promise.all(keys
      .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME && key !== FONT_CACHE)
      .map((key) => caches.delete(key))
    )).then(() => self.clients.claim()));
  });

  self.addEventListener('fetch', (event) => {
    const request = event.request;
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;

    if (request.mode === 'navigate') {
      const entry = appEntry(url, scope);
      if (entry) event.respondWith(navigate(request, entry));
    } else if (url.pathname.startsWith(fontPath) && url.pathname.endsWith('.woff2')) {
      event.respondWith(caches.open(FONT_CACHE).then((cache) => cacheFont(cache, request)));
    } else {
      event.respondWith(cachedAsset(request));
    }
  });

  self.addEventListener('message', (event) => {
    const data = event.data;
    if (data?.type === 'prefetch-fonts') {
      if (!fontPrefetch) {
        fontPrefetch = caches.open(CACHE_NAME)
          .then((cache) => cacheNeededFonts(cache, scope))
          .catch(() => {})
          .finally(() => { fontPrefetch = undefined; });
      }
      event.waitUntil(fontPrefetch);
      return;
    }
    if (!data || data.type !== 'cache-fonts' || !Array.isArray(data.urls)) return;

    event.waitUntil(caches.open(FONT_CACHE).then((cache) => Promise.all(
      Array.from(new Set(data.urls.slice(0, 300))).map(async (value) => {
        if (typeof value !== 'string') return;
        try {
          const url = new URL(value, scope);
          if (url.origin === scope.origin && url.pathname.startsWith(fontPath) &&
              url.pathname.endsWith('.woff2') && url.href.endsWith('.woff2')) {
            await cacheFont(cache, url.href);
          }
        } catch {
          // 読みこめないフォントがあっても、ほかのフォントは保存する。
        }
      })
    )));
  });
}

if (typeof module !== 'undefined') module.exports = { VERSION, PRECACHE, appEntry, isAppEntry, shouldSkipWaiting };
