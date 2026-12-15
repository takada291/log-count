// 丸太本数アプリ 専用 Service Worker（一本化・WebGPU+WASM自動切替・完全オフライン対応）
const CACHE_NAME = 'log-count-app-v0.8';
const MODEL_CACHE_NAME = 'log-count-yolox-v47';
const WASM_CACHE_NAME = 'log-count-ort-webgpu-v1.31.1-asyncify';

// オフライン起動に必須の軽量コア資産
// ※大容量のモデル(2分割)とWASM(2分割)は、HTML側の専用キャッシュ制御へ任せる
const PRECACHE_ASSETS = [
    './',
    './index.html',
    './icon_log-count.jpg',
    './ort-webgpu/ort.webgpu.min.js',
    './ort-webgpu/ort-wasm-simd-threaded.asyncify.mjs'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => Promise.allSettled(PRECACHE_ASSETS.map((url) => cache.add(url))))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) => Promise.all(
            keys.map((key) => {
                // アプリ本体と旧WebGPU用WASMの古いキャッシュのみ削除し、学習済みモデルと他アプリのキャッシュは保護
                if (
                    key !== CACHE_NAME &&
                    key !== MODEL_CACHE_NAME &&
                    key !== WASM_CACHE_NAME &&
                    (key.startsWith('log-count-app-') || key.startsWith('log-count-ort-webgpu-'))
                ) {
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

    // 分割済みの大容量ファイル（ONNXモデル / asyncify WASM）はHTML側の専用キャッシュ制御へ任せる
    if (
        url.pathname.includes('yolox_s_log.onnx.part') ||
        url.pathname.includes('ort-wasm-simd-threaded.asyncify.wasm.part')
    ) {
        return;
    }

    // ページ遷移（ネットワーク優先、オフライン時はキャッシュされた index.html）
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

    // JS・MJS・画像などの静的資産はキャッシュ優先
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
