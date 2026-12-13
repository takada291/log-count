// 丸太本数アプリ 専用 Service Worker（通常版 + WebGPU版 共存・完全オフライン対応）
const CACHE_NAME = 'log-count-app-v0.7';
const MODEL_CACHE_NAME = 'log-count-yolox-v47';
const WASM_CACHE_NAME = 'log-count-ort-webgpu-v1.31.1-asyncify';

// オフライン起動に必須の軽量コア資産
// ※大容量のモデル(34MB)とWebGPU用WASMは、それぞれの画面起動時に専用キャッシュへ保存
const PRECACHE_ASSETS = [
    './',
    './index.html',
    './webgpu.html',
    './icon_log-count.jpg',
    './ort/ort.wasm.min.js',
    './ort/ort-wasm-simd.wasm',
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
                // アプリ本体と旧WebGPU用WASMの古いキャッシュのみ削除し、学習済みモデルと現行キャッシュは保護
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

    // 分割済みの大容量ファイル（ONNXモデル / WebGPU用WASM）は各HTML側の専用キャッシュ制御へ任せる
    if (
        url.pathname.includes('yolox_s_log.onnx.part') ||
        url.pathname.includes('ort-wasm-simd-threaded.asyncify.wasm.part')
    ) {
        return;
    }

    // ページ遷移はURLごとにキャッシュ先を分離（通常版とWebGPU版の混在を防止）
    if (event.request.mode === 'navigate') {
        const isWebGpuPage = url.pathname.endsWith('/webgpu.html');
        const cacheKey = isWebGpuPage ? './webgpu.html' : './index.html';

        event.respondWith(
            fetch(event.request)
                .then((res) => {
                    if (res && res.ok) {
                        const copy = res.clone();
                        caches.open(CACHE_NAME).then((c) => c.put(cacheKey, copy));
                    }
                    return res;
                })
                .catch(() => caches.match(cacheKey, { ignoreSearch: true }))
        );
        return;
    }

    // JS・MJS・WASM・画像などの静的資産はキャッシュ優先（未取得ならネットから取得し保存）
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
