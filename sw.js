const BUILD_VERSION = 'v3.6.1';

function computeScopeId(scopeUrl) {
  let path = '/';
  try {
    path = new URL(scopeUrl).pathname || '/';
  } catch (_) {}
  let hash = 2166136261;
  for (let i = 0; i < scopeUrl.length; i++) {
    hash ^= scopeUrl.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const slug = path.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'root';
  return slug + '-' + (hash >>> 0).toString(36);
}

const SCOPE_URL = (self.registration && self.registration.scope) || self.location.href.replace(/[^/]*$/, '');
const SCOPE_ID = computeScopeId(SCOPE_URL);
const CACHE_PREFIX = 'em-pwa-shell-' + SCOPE_ID + '-';
const CACHE_NAME = CACHE_PREFIX + BUILD_VERSION + 'b'; // 3.6.1b: removed motion toggle, same displayed version

const APP_SHELL_RELATIVE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-192.png',
  './icons/icon-maskable-512.png'
];

const APP_SHELL_PATHNAMES = new Set(
  APP_SHELL_RELATIVE.map((rel) => {
    try {
      return new URL(rel, SCOPE_URL).pathname;
    } catch (_) {
      return rel;
    }
  })
);
const INDEX_PATHNAME = new URL('./index.html', SCOPE_URL).pathname;
const ROOT_PATHNAME = new URL('./', SCOPE_URL).pathname;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await cache.addAll(APP_SHELL_RELATIVE.map(path => new Request(new URL(path, SCOPE_URL), {cache: "reload"})));
      const page=await cache.match(new URL('./index.html',SCOPE_URL).href);
      if(!page || !(await page.text()).includes('ENGLISH MASTER · '+BUILD_VERSION.slice(1)))throw Error('Incomplete release');
      if(self.registration.active)await cache.put(new URL('./.release',SCOPE_URL).href,new Response(BUILD_VERSION));
    })
  );
});

self.addEventListener('message', (event) => {
  if(event.data?.type==='EM_VERSION') event.ports[0]?.postMessage(BUILD_VERSION);
  if (event.data && event.data.type === 'SKIP_WAITING') {
    // Keep 3.5.4's existing loading indicator visible before it reloads.
    event.waitUntil((event.data.animated ? Promise.resolve() : new Promise(resolve=>setTimeout(resolve,1200))).then(()=>self.skipWaiting()));
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch (_) {
    return;
  }

  // P1-1 & P1-3: Only handle exact app-shell pathnames on the same origin.
  // https-test.html, unknown routes, and external APIs/remote banks are never intercepted.
  if (url.origin !== self.location.origin) {
    return;
  }
  if (!APP_SHELL_PATHNAMES.has(url.pathname)) {
    return;
  }

  event.respondWith(
    caches.open(CACHE_NAME).then((cache) => {
      const lookupPath = (url.pathname === ROOT_PATHNAME) ? INDEX_PATHNAME : url.pathname;
      return cache.match(lookupPath, { ignoreSearch: true }).then((cached) => {
        if (cached) return cached;
        return cache.match(req, { ignoreSearch: true }).then((exactCached) => {
          if (exactCached) return exactCached;
          return fetch(req).then((networkRes) => {
            if (networkRes && networkRes.ok && networkRes.type === 'basic') {
              cache.put(req, networkRes.clone());
            }
            return networkRes;
          });
        });
      });
    })
  );
});
