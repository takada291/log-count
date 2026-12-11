// 丸太本数アプリ 専用 Service Worker（完全自立・オフライン対応）
const CACHE_NAME = 'log-count-app-v0.4';
const MODEL_CACHE_NAME = 'log-count-yolox-v47';

// オフライン起動に必須のコア資産（モデル34MBはindex.html側の専用キャッシュで保持）
const PRECACHE_ASSETS = [
    './',
    './index.html',
    './icon_log-count.jpg',
    './ort/ort.wasm.min.js',
    './ort/ort-wasm-simd.wasm'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => cache.addAll(PRECACHE_ASSETS))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) => Promise.all(
            keys.map((key) => {
                // アプリ本体の古いキャッシュのみ削除し、学習済みモデルキャッシュは保護
                if (key !== CACHE_NAME && key !== MODEL_CACHE_NAME && key.startsWith('log-count-app-')) {
                    return caches.delete(key);
                }
                return null;
            })
        )).then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET') return;

    const url = new URL(event.request.url);
    // GA4など外部ドメインへの通信はスルー（オフライン時でも本体へ影響させない）
    if (url.origin !== self.location.origin) return;

    // 学習済みモデル(part1/part2)はindex.html側の専用キャッシュ制御へ任せる
    if (url.pathname.includes('yolox_s_log.onnx.part')) return;

    // ページ遷移（ルートURL含む）はネット優先・オフライン時はキャッシュ返却
    if (event.request.mode === 'navigate') {
        event.respondWith(
            fetch(event.request)
                .then((res) => {
                    if (res && res.ok) {
                        const copy = res.clone();
                        caches.open(CACHE_NAME).then((c) => c.put('./index.html', copy));
                    }
                    return res;
                })
                .catch(() => caches.match('./index.html', { ignoreSearch: true }))
        );
        return;
    }

    // JS・WASM・画像などの静的資産はキャッシュ優先（未取得ならネットから取得し保存）
    event.respondWith(
        caches.match(event.request, { ignoreSearch: true }).then((cached) => {
            if (cached) return cached;
            return fetch(event.request).then((res) => {
                if (res && res.ok) {
                    const copy = res.clone();
                    caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
                }
                return res;
            });
        })
    );
});