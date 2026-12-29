# Conversion bundle C32-platform-01 (platform-browser, platform-bun part 1 (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/platform/browser/BrowserCrypto.md -->

# packages/platform/browser/BrowserCrypto → better-effect

Upstream purpose: Ten layers that wire upstream's crypto services (random, digest, MAC, key derivation, AEAD, plain ciphers, signatures, key agreement, key wrapping, and all of them at once) to the browser's Web Crypto object.

Module disposition: not-needed → `globalThis.crypto` called directly from op bodies; there is nothing to provide (C17: `crypto/index` → platform)

Package fate: not needed (`@effect/platform-browser`): no `@better-effect/platform-browser` and no a user-owned browser recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/browser.ts`). Every module is a Web platform API called from an op body (`airlock` + an app-defined `NamedError` failure where a failure is expected); the typed IndexedDB layer is out of scope (Dexie / `idb`); the entry point is `run(op, deps, { signal })` from `@better-effect/core`

## Exports (10)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layerSecureRandom` | const | `not-needed` | Nothing to wire: `const bytes = crypto.getRandomValues(new Uint8Array(32)); const id = crypto.randomUUID()` | No layers (CC-08); the composition root is `wire()`. See C17 `SecureRandom` → platform |
| `layerDigest` | const | `not-needed` | Nothing to wire: `const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data))` | No layers (CC-08); the composition root is `wire()`. See C17 `Digest` |
| `layerMac` | const | `not-needed` | Nothing to wire: `const tag = await crypto.subtle.sign('HMAC', key, data)`; check with `crypto.subtle.verify('HMAC', key, tag, data)` | No layers (CC-08); the composition root is `wire()`. See C17 `Mac` |
| `layerKdf` | const | `not-needed` | Nothing to wire: `const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, baseKey, 256)` | No layers (CC-08); the composition root is `wire()`. Argon2id is not in Web Crypto: `@noble/hashes`. See C17 `Kdf` |
| `layerAead` | const | `not-needed` | Nothing to wire: `const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, plaintext)` | No layers (CC-08); the composition root is `wire()`. A failed decrypt is a typed failure: `airlock({ classify: () => new DecryptFailed() })(() => crypto.subtle.decrypt(…))` (C17; Q-C17-01) |
| `layerCipher` | const | `not-needed` | Nothing to wire: `await crypto.subtle.encrypt({ name: 'AES-CTR', counter, length: 64 }, key, data)` | No layers (CC-08); the composition root is `wire()`. See C17 `Cipher` |
| `layerSignature` | const | `not-needed` | Nothing to wire: `const sig = await crypto.subtle.sign('Ed25519', privateKey, data)`; `const ok = await crypto.subtle.verify('Ed25519', publicKey, sig, data)` | No layers (CC-08); the composition root is `wire()`. `verify` returns a boolean; the op decides whether that is a failure (C17 convention) |
| `layerKeyAgreement` | const | `not-needed` | Nothing to wire: `const shared = await crypto.subtle.deriveBits({ name: 'X25519', public: peerKey }, privateKey, 256)` | No layers (CC-08); the composition root is `wire()`. Run the result through HKDF before use. See C17 `KeyAgreement` |
| `layerKeyWrap` | const | `not-needed` | Nothing to wire: `const wrapped = await crypto.subtle.wrapKey('raw', key, wrappingKey, 'AES-KW')` | No layers (CC-08); the composition root is `wire()`. See C17 `KeyWrap` |
| `layer` | const | `not-needed` | Nothing to write; when a test needs to replace it, declare it: `deps: { crypto: Crypto }` and `wire({ crypto: () => globalThis.crypto })` | No layers (CC-08); the composition root is `wire()`. `globalThis.crypto` exists on every target runtime (C-02) |

## You already have this

**The concept is gone; write this instead** (`not-needed`, 10)

- `BrowserCrypto.layerSecureRandom` → Nothing to wire: `const bytes = crypto.getRandomValues(new Uint8Array(32)); const id = crypto.randomUUID()`
- `BrowserCrypto.layerDigest` → Nothing to wire: `const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data))`
- `BrowserCrypto.layerMac` → Nothing to wire: `const tag = await crypto.subtle.sign('HMAC', key, data)`; check with `crypto.subtle.verify('HMAC', key, tag, data)`
- `BrowserCrypto.layerKdf` → Nothing to wire: `const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, baseKey, 256)`
- `BrowserCrypto.layerAead` → Nothing to wire: `const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, plaintext)`
- `BrowserCrypto.layerCipher` → Nothing to wire: `await crypto.subtle.encrypt({ name: 'AES-CTR', counter, length: 64 }, key, data)`
- `BrowserCrypto.layerSignature` → Nothing to wire: `const sig = await crypto.subtle.sign('Ed25519', privateKey, data)`; `const ok = await crypto.subtle.verify('Ed25519', publicKey, sig, data)`
- `BrowserCrypto.layerKeyAgreement` → Nothing to wire: `const shared = await crypto.subtle.deriveBits({ name: 'X25519', public: peerKey }, privateKey, 256)`
- `BrowserCrypto.layerKeyWrap` → Nothing to wire: `const wrapped = await crypto.subtle.wrapKey('raw', key, wrappingKey, 'AES-KW')`
- `BrowserCrypto.layer` → Nothing to write; when a test needs to replace it, declare it: `deps: { crypto: Crypto }` and `wire({ crypto: () => globalThis.crypto })`

## Use these instead

Ten layers to tell the program that the browser has `crypto`. The browser knew.

- Nothing to install: `crypto.subtle`, `crypto.getRandomValues`, `crypto.randomUUID` (secure contexts only: HTTPS or localhost)
- [@noble/hashes](https://www.npmjs.com/package/@noble/hashes): hashes and KDFs Web Crypto lacks (BLAKE3, Argon2id, scrypt). Fits because: audited, zero dependencies, plain functions over `Uint8Array`
- [@noble/ciphers](https://www.npmjs.com/package/@noble/ciphers): ChaCha20-Poly1305 / XChaCha where AES-GCM is not wanted. Fits because: same style; runs in every browser without a build step
- [jose](https://www.npmjs.com/package/jose): JWT, JWS, JWE and JWK on top of Web Crypto. Fits because: promise-based, uses `CryptoKey`; lift with one `airlock`

## Notes and gaps

- Coherent with C17: the service classes are platform, the layers are not needed. The same ten rows return in `BunCrypto` (this batch) and in the node-shared `NodeCrypto` module (C34).
- Target docs page: "Cryptography: use the platform" (named in C17), with a one-line note "in the browser there is nothing to set up (upstream `BrowserCrypto`)".
- Whether a `@better-effect/*` package ships `DecryptFailed` / `InvalidKey` and a `DOMException` → tag mapper is Q-C17-01 (already recorded); nothing new is asked here.

---
<!-- file: api/packages/platform/browser/BrowserHttpClient.md -->

# packages/platform/browser/BrowserHttpClient → better-effect

Upstream purpose: Browser implementations of upstream's HTTP client service: the `fetch`-backed one (re-exported), and a second one built on `XMLHttpRequest`, with a setting that says whether response bodies arrive as text or as an `ArrayBuffer` and a service that supplies the XHR constructor.

Module disposition: platform → `fetch`, passed in `deps` (`deps: { fetch: typeof fetch }`); `XMLHttpRequest` directly for the one thing `fetch` still lacks in browsers, upload progress

Package fate: not needed (`@effect/platform-browser`): no `@better-effect/platform-browser` and no a user-owned browser recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/browser.ts`). Every module is a Web platform API called from an op body (`airlock` + an app-defined `NamedError` failure where a failure is expected); the typed IndexedDB layer is out of scope (Dexie / `idb`); the entry point is `run(op, deps, { signal })` from `@better-effect/core`

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Fetch` | re-export | `platform` | `deps: { fetch: typeof fetch }`; in the composition root `wire({ fetch: () => globalThis.fetch })` | Re-export of `FetchHttpClient.Fetch` (C22). A plain dep by name (CC-03) |
| `layerFetch` | re-export | `not-needed` | Nothing to wire: `await deps.fetch(url, { signal })` inside an op body | Re-export of `FetchHttpClient.layer` (C22). No layers (CC-08); the composition root is `wire()` |
| `RequestInit` | re-export | `platform` | `const withDefaults = (f: typeof fetch, defaults: RequestInit): typeof fetch => (input, init) => f(input, { ...defaults, ...init })`; then `wire({ fetch: () => withDefaults(fetch, { credentials: 'include' }) })` | Re-export of `FetchHttpClient.RequestInit` (C22). Defaults are a wrapper function, not a service |
| `XHRResponseType` | type | `platform` | `XMLHttpRequestResponseType` from `lib.dom` (`'text' \| 'arraybuffer' \| 'blob' \| 'json' \| 'document' \| ''`); with `fetch` you pick the reader instead: `res.text()` or `res.arrayBuffer()` | Upstream allows two of the six values |
| `CurrentXHRResponseType` | const | `not-needed` | `const text = await res.text()` or `const buf = await res.arrayBuffer()` at the call site | No ambient settings (CC-03): the body format is chosen where the body is read |
| `withXHRArrayBuffer` | const | `platform` | `const buf = await (await deps.fetch(url, { signal })).arrayBuffer()`; with XHR: `xhr.responseType = 'arraybuffer'` | A scoped setting becomes one method call |
| `XMLHttpRequest` | class | `platform` | `new XMLHttpRequest()`; to fake the network in tests pass a fake `fetch` in `deps`, or use `msw` | A service whose value is a constructor. No service tags or class-expression services (CC-03, C-07) |
| `layerXMLHttpRequest` | const | `platform` | `await deps.fetch(url, { method: 'POST', body, signal })`; for upload progress the `upload(url, body, onProgress, signal)` recipe below | XHR cannot stream response bodies or send upgrade requests; `fetch` can, in every browser of C-02. No layers (CC-08); the composition root is `wire()` |

## You already have this

**The platform already does it** (`platform`, 6)

- `BrowserHttpClient.Fetch` → `deps: { fetch: typeof fetch }`; in the composition root `wire({ fetch: () => globalThis.fetch })`
- `BrowserHttpClient.RequestInit` → `const withDefaults = (f: typeof fetch, defaults: RequestInit): typeof fetch => (input, init) => f(input, { ...defaults, ...init })`; then `wire({ fetch: () => withDefaults(fetch, { credentials: 'include' }) })`
- `BrowserHttpClient.XHRResponseType` → `XMLHttpRequestResponseType` from `lib.dom` (`'text' | 'arraybuffer' | 'blob' | 'json' | 'document' | ''`); with `fetch` you pick the reader instead: `res.text()` or `res.arrayBuffer()`
- `BrowserHttpClient.withXHRArrayBuffer` → `const buf = await (await deps.fetch(url, { signal })).arrayBuffer()`; with XHR: `xhr.responseType = 'arraybuffer'`
- `BrowserHttpClient.XMLHttpRequest` → `new XMLHttpRequest()`; to fake the network in tests pass a fake `fetch` in `deps`, or use `msw`
- `BrowserHttpClient.layerXMLHttpRequest` → `await deps.fetch(url, { method: 'POST', body, signal })`; for upload progress the `upload(url, body, onProgress, signal)` recipe below

**The concept is gone; write this instead** (`not-needed`, 2)

- `BrowserHttpClient.layerFetch` → Nothing to wire: `await deps.fetch(url, { signal })` inside an op body
- `BrowserHttpClient.CurrentXHRResponseType` → `const text = await res.text()` or `const buf = await res.arrayBuffer()` at the call site

## Use these instead

An HTTP client abstraction with two browser back ends, so you can choose between `fetch` and the thing `fetch` replaced.

- Nothing to install: `fetch`, `Request`, `Response`, `AbortSignal`; `XMLHttpRequest` for upload progress
- [ky](https://www.npmjs.com/package/ky): `fetch` with retries, hooks, timeouts and JSON shortcuts. Fits because: tiny, promise-based, takes `signal`; lift with one `airlock`
- [axios](https://www.npmjs.com/package/axios): XHR-backed client in browsers with `onUploadProgress`. Fits because: promise-based and takes `signal`; use it only where upload progress is the requirement
- [msw](https://www.npmjs.com/package/msw): intercepts `fetch` and XHR in browser tests. Fits because: tests replace the network, not your code; or pass a fake `fetch` in `deps`

Upload with progress (the remaining reason to touch XHR), as a promise you lift with `airlock`:

```ts reference
const upload = (url: string, body: Blob, onProgress: (sent: number, total: number) => void, signal: AbortSignal) =>
  new Promise<string>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.responseType = "text"; // "arraybuffer" is upstream's withXHRArrayBuffer
    xhr.upload.onprogress = (e) => onProgress(e.loaded, e.total);
    xhr.onload = () => (xhr.status < 400 ? resolve(xhr.response) : reject(new Error(`HTTP ${xhr.status}`)));
    xhr.onerror = () => reject(new Error("network error"));
    xhr.onabort = () => reject(signal.reason);
    signal.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(body);
  });

// in an op: airlock({ classify: (cause) => new NetworkError({ cause }) })((signal) => upload(url, file, report, signal))
```

## Notes and gaps

- Coherent with C22: the HTTP client is `fetch` from `deps`, lifted once into an op that fails with `NetworkError | HttpStatusError`; whether better-effect ships that lifter is Q-C22-01 (already recorded).
- Upstream's XHR client reads response headers by parsing the raw header block and maps abort to a transport error. With `fetch` both are built in (`res.headers`, `signal`).
- Download progress needs no XHR: read `res.body` with a reader and count bytes against `content-length`.
- Target docs page: the HTTP client page from C22, section "In the browser (upstream `BrowserHttpClient`)", platform-note style: XHR layer on one side, `fetch` and the upload recipe on the other.

---
<!-- file: api/packages/platform/browser/BrowserKeyValueStore.md -->

# packages/platform/browser/BrowserKeyValueStore → better-effect

Upstream purpose: Three layers that back upstream's key-value service with browser storage: `localStorage`, `sessionStorage`, and an IndexedDB database (one object store, optional database name).

Module disposition: not-needed → a narrow app-defined port in `deps` over `localStorage` / `sessionStorage` (five lines) or over `idb-keyval`; typed values through `decode(schema)(JSON.parse(raw))` (C25: `KeyValueStore` → not-needed)

Package fate: not needed (`@effect/platform-browser`): no `@better-effect/platform-browser` and no a user-owned browser recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/browser.ts`). Every module is a Web platform API called from an op body (`airlock` + an app-defined `NamedError` failure where a failure is expected); the typed IndexedDB layer is out of scope (Dexie / `idb`); the entry point is `run(op, deps, { signal })` from `@better-effect/core`

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layerLocalStorage` | const | `platform` | `wire({ store: () => storageKeyValueStore(localStorage) })` (recipe below); or directly `localStorage.setItem(key, JSON.stringify(value))` | Survives browser restarts. No layers (CC-08); the composition root is `wire()` |
| `layerSessionStorage` | const | `platform` | `wire({ store: () => storageKeyValueStore(sessionStorage) })` | Lives as long as the tab. Same five lines, different `Storage` object |
| `layerIndexedDb` | const | `platform` | `wire({ store: () => indexedDbKeyValueStore('app-store') })` with `idb-keyval` (recipe below): `await set(key, value, store)`, `await get(key, store)` | IndexedDB stores structured-clone values, so `Uint8Array` needs no base64. Upstream's default database name is `effect_key_value_store`; data written there stays there unless you copy it over |

## You already have this

**The platform already does it** (`platform`, 3)

- `BrowserKeyValueStore.layerLocalStorage` → `wire({ store: () => storageKeyValueStore(localStorage) })` (recipe below); or directly `localStorage.setItem(key, JSON.stringify(value))`
- `BrowserKeyValueStore.layerSessionStorage` → `wire({ store: () => storageKeyValueStore(sessionStorage) })`
- `BrowserKeyValueStore.layerIndexedDb` → `wire({ store: () => indexedDbKeyValueStore('app-store') })` with `idb-keyval` (recipe below): `await set(key, value, store)`, `await get(key, store)`

## Use these instead

A service in front of `localStorage.getItem`. The method was already named `getItem`.

- Nothing to install for Web Storage: `localStorage`, `sessionStorage`
- [idb-keyval](https://www.npmjs.com/package/idb-keyval): promise-based get/set/del over IndexedDB. Fits because: under 1 kB, plain promises; three calls become your port
- [keyv](https://www.npmjs.com/package/keyv): one KV interface over many stores, with TTL and namespaces. Fits because: promise-based; the same port then works on the server with another store
- [idb](https://www.npmjs.com/package/idb): thin typed promise wrapper over the whole IndexedDB API. Fits because: for when a key-value store grows indexes; no runtime of its own

A port over the stores the browser already has (same `KeyValueStore` shape as in C25 `KeyValueStore`):

```ts reference
import { createStore, del, get, set } from "idb-keyval";

type KeyValueStore = {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
};

// localStorage / sessionStorage: synchronous, strings only, about 5 MB per origin
const storageKeyValueStore = (s: Storage): KeyValueStore => ({
  get: async (k) => s.getItem(k) ?? undefined,
  set: async (k, v) => s.setItem(k, v), // throws QuotaExceededError when full
  delete: async (k) => s.removeItem(k),
});

// IndexedDB: asynchronous, structured-clone values, large quota
const indexedDbKeyValueStore = (database = "app-store"): KeyValueStore => {
  const store = createStore(database, "entries");
  return { get: (k) => get(k, store), set: (k, v) => set(k, v, store), delete: (k) => del(k, store) };
};

// composition root: wire({ store: () => storageKeyValueStore(localStorage) })
```

## Notes and gaps

- Whether a `@better-effect/*` package exports a general key-value port type (get / set with optional TTL / delete) is Q-C25-01, already recorded; these three rows do not depend on the answer, because the recipe is the same object literal either way.
- Reading typed values: `const r = await run(decode(Settings)(JSON.parse(raw)), {})`. Browser storage is user-editable, so treat it as untrusted input.
- Storage failures worth a typed failure: quota exceeded and storage disabled (private mode). `class KeyValueStoreError extends NamedError('KeyValueStoreError')<{ method: string; key?: string; cause: unknown }> {}` as in C25, lifted with `airlock`.
- In tests the same port over `new Map()` is the fake (`fakeDeps({ store: memoryKeyValueStore() })`, C25).
- Target docs page: "Batching and caching", section "Persistent caches", subsection "Key-value stores in the browser (upstream `BrowserKeyValueStore`)".

---
<!-- file: api/packages/platform/browser/BrowserPersistence.md -->

# packages/platform/browser/BrowserPersistence → better-effect

Upstream purpose: IndexedDB back ends for upstream's persistence layer (the typed result store behind its persisted cache): one database with a single object store keyed by store id and entry id, an index by store id, and an expiry timestamp per entry that is checked when reading.

Module disposition: not-needed → an IndexedDB key-value store in `deps` (`idb-keyval`, one store per namespace) holding `{ value, expires }` records; typed reads through `decode(schema)(…)`. The typed tier under `memo` is Q-C11-03 (C25: `Persistence` → not-needed)

Package fate: not needed (`@effect/platform-browser`): no `@better-effect/platform-browser` and no a user-owned browser recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/browser.ts`). Every module is a Web platform API called from an op body (`airlock` + an app-defined `NamedError` failure where a failure is expected); the typed IndexedDB layer is out of scope (Dexie / `idb`); the entry point is `run(op, deps, { signal })` from `@better-effect/core`

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layerBackingIndexedDb` | const | `platform` | `const users = idbStore<User>('users')` (recipe below): `await users.set(id, user, now(), 60_000)`, `await users.get(id, now())` | Upstream keeps all stores in one object store under a compound key; one `idb-keyval` store per namespace gives the same isolation. If Q-C11-03 gives `memo` a store port, this object is its browser implementation |
| `layerIndexedDb` | const | `not-needed` | `wire({ users: () => idbStore<User>('users') })`; read with `decode(User)(raw)` when the stored shape may be older than the code | No layers (CC-08); the composition root is `wire()` |

## You already have this

**The platform already does it** (`platform`, 1)

- `BrowserPersistence.layerBackingIndexedDb` → `const users = idbStore<User>('users')` (recipe below): `await users.set(id, user, now(), 60_000)`, `await users.get(id, now())`

**The concept is gone; write this instead** (`not-needed`, 1)

- `BrowserPersistence.layerIndexedDb` → `wire({ users: () => idbStore<User>('users') })`; read with `decode(User)(raw)` when the stored shape may be older than the code

## Use these instead

A persistence layer for the persistence layer, now in the browser. IndexedDB was already persistent; that is the "DB" part.

- Nothing to install if you write the IndexedDB calls yourself; nobody does
- [idb-keyval](https://www.npmjs.com/package/idb-keyval): get/set/del/clear with one custom store per namespace. Fits because: plain promises; expiry is one field in the record you store
- [idb](https://www.npmjs.com/package/idb): typed promise wrapper when you want one store with a compound key and an index. Fits because: the upstream layout (key `[storeId, id]`, index on `storeId`) is ten lines with it
- [dexie](https://www.npmjs.com/package/dexie): IndexedDB with queries and versioned schemas. Fits because: for the day the cache wants `where('expires').below(now).delete()`

An expiring store over IndexedDB (timestamps in ms; `now` comes from the op so `fakeClock` controls it):

```ts reference
import { clear, createStore, del, get, set } from "idb-keyval";

type Entry<T> = { value: T; expires: number | undefined };

const idbStore = <T>(namespace: string, database = "app-cache") => {
  const store = createStore(`${database}-${namespace}`, "entries");
  return {
    get: async (key: string, now: number): Promise<T | undefined> => {
      const e = await get<Entry<T>>(key, store);
      if (e === undefined) return undefined;
      if (e.expires !== undefined && e.expires <= now) { await del(key, store); return undefined; }
      return e.value;
    },
    set: (key: string, value: T, now: number, ttl?: number) =>
      set(key, { value, expires: ttl === undefined ? undefined : now + ttl } satisfies Entry<T>, store),
    delete: (key: string) => del(key, store),
    clear: () => clear(store),
  };
};
```

## Notes and gaps

- Coherent with C25: no `@better-effect/persistence`. Whether `memo` gets a persistent store port is Q-C11-03 (already recorded); the candidate shape there (get, getMany, set with TTL, delete, clear) is what the recipe implements, minus `getMany` (`getMany(keys, store)` exists in `idb-keyval`).
- Upstream removes an expired entry lazily, when it is read. So does the recipe. A periodic sweep is `entries(store)` plus a filter, or a Dexie index on `expires`.
- Stored values are structured clones, so `Date`, `Map` and `Uint8Array` survive without a codec. Class instances do not; store plain data and rebuild.
- Typed failures stored in a cache (the "persist the outcome, not just the value" feature) are Q-C11-09, already recorded.
- Target docs page: "Batching and caching", section "Persistent caches", subsection "In the browser (upstream `BrowserPersistence`)".

---
<!-- file: api/packages/platform/browser/BrowserRuntime.md -->

# packages/platform/browser/BrowserRuntime → better-effect

Upstream purpose: The browser entry point: starts the main effect and interrupts it when the page is being discarded (a `pagehide` event that is not a move into the back/forward cache), with options to switch off error reporting and to customise teardown.

Module disposition: core → `run(main, deps, { signal })` from `@better-effect/core`, with the signal aborted on `pagehide`: four lines at the bottom of the entry file

Package fate: not needed (`@effect/platform-browser`): no `@better-effect/platform-browser` and no a user-owned browser recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/browser.ts`). Every module is a Web platform API called from an op body (`airlock` + an app-defined `NamedError` failure where a failure is expected); the typed IndexedDB layer is out of scope (Dexie / `idb`); the entry point is `run(op, deps, { signal })` from `@better-effect/core`. `runMain` survives only in the proposed the process-main recipe (`airlocks/main.ts`) (process signals and exit codes); a page has neither

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `runMain` | const | `core` | `const c = new AbortController(); addEventListener('pagehide', (e) => { if (!e.persisted) c.abort() }); const r = await run(main, deps, { signal: c.signal })` | `run` from `@better-effect/core`. Upstream options: `disableErrorReporting` → do not log the result; `teardown` → the lines after `await run(…)`. No exit code exists to map |

## You already have this

**In `@better-effect/core`** (`core`, 1)

- `BrowserRuntime.runMain` → `const c = new AbortController(); addEventListener('pagehide', (e) => { if (!e.persisted) c.abort() }); const r = await run(main, deps, { signal: c.signal })`

## Use these instead

A main-function runner for an environment with no exit code, no signals and no guarantee that anything runs after "goodbye".

- Nothing to install: `AbortController`, `pagehide`, and `run` from `@better-effect/core`

The whole entry point:

```ts reference
import { run } from "@better-effect/core";

const leaving = new AbortController();
addEventListener("pagehide", (e) => { if (!e.persisted) leaving.abort(); }); // persisted = bfcache, the page may come back

const result = await run(main, deps, { signal: leaving.signal });
if (result.kind !== 'ok') console.error(result.error); // typed failure; defects reject and reach window.onunhandledrejection
```

## Notes and gaps

- Already decided from the v4 docs pages (P01 to P03): `runMain(op, deps, { exitCode? })` lives in the proposed the process-main recipe (`airlocks/main.ts`). This row does not add a browser `runMain`; the recipe is `run` plus one event listener.
- Abort on `pagehide` is best effort, upstream and here: the browser may not wait for asynchronous cleanup. Work that must reach the server on the way out uses `navigator.sendBeacon(url, data)` or `fetch(url, { keepalive: true })`.
- Telemetry flush at page exit is the browser face of Q-C24-01 (who flushes telemetry), already recorded.
- In a UI app there is usually no single main op: each event handler or query function calls `run(op, deps, { signal })` (C26: reactivity → out-of-scope). The entry-point recipe is for workers, scripts and non-UI pages.
- Target docs page: "Running ops", section "In the browser (upstream `BrowserRuntime.runMain`)".

---
<!-- file: api/packages/platform/browser/BrowserSocket.md -->

# packages/platform/browser/BrowserSocket → better-effect

Upstream purpose: Two layers for upstream's socket service in the browser: one that connects a socket to a WebSocket URL (with open timeout, subprotocols and a buffer setting), and one that supplies the global `WebSocket` constructor as a service.

Module disposition: platform → `new WebSocket(url, protocols)`, closed from the op's `signal`; incoming messages as a `ReadableStream` when a stream is wanted

Package fate: not needed (`@effect/platform-browser`): no `@better-effect/platform-browser` and no a user-owned browser recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/browser.ts`). Every module is a Web platform API called from an op body (`airlock` + an app-defined `NamedError` failure where a failure is expected); the typed IndexedDB layer is out of scope (Dexie / `idb`); the entry point is `run(op, deps, { signal })` from `@better-effect/core`

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layerWebSocket` | const | `platform` | `const ws = await use(connect('wss://example.com/feed', ['v1']))` with the recipe below; send with `ws.send(data)`, read with `for await (const m of messages(ws)) …` | Options upstream: `openTimeout` → `AbortSignal.timeout(ms)`; `protocols` → second constructor argument; `highWaterMark` → the queuing strategy of the `ReadableStream`. No layers (CC-08); the composition root is `wire()` |
| `layerWebSocketConstructor` | const | `not-needed` | Nothing to wire: `new WebSocket(url)`. If a test must replace it: `deps: { WebSocket: typeof WebSocket }` | `WebSocket` is a global on every target runtime (C-02). No service tags or class-expression services (CC-03, C-07) |

## You already have this

**The platform already does it** (`platform`, 1)

- `BrowserSocket.layerWebSocket` → `const ws = await use(connect('wss://example.com/feed', ['v1']))` with the recipe below; send with `ws.send(data)`, read with `for await (const m of messages(ws)) …`

**The concept is gone; write this instead** (`not-needed`, 1)

- `BrowserSocket.layerWebSocketConstructor` → Nothing to wire: `new WebSocket(url)`. If a test must replace it: `deps: { WebSocket: typeof WebSocket }`

## Use these instead

A layer that provides the `WebSocket` constructor, for programs unsure whether `globalThis.WebSocket` is really the one.

- Nothing to install: `WebSocket` (browsers, Node ≥ 24, Bun, Deno, Workers)
- [partysocket](https://www.npmjs.com/package/partysocket): reconnecting WebSocket with the same interface as `WebSocket`. Fits because: drop-in `EventTarget`; buffering and backoff without a framework
- [ws](https://www.npmjs.com/package/ws): WebSocket server (and client options such as headers) on Node. Fits because: the de-facto Node implementation; what `@hono/node-ws` builds on
- [birpc](https://www.npmjs.com/package/birpc): typed request/response over any message channel. Fits because: gives a socket a call/return shape in a few lines; promise-based

Connect inside an op, with an open timeout and cancellation:

```ts reference
class SocketOpenFailed extends NamedError("SocketOpenFailed")<{ url: string; cause: unknown }> {}
class SocketCloseError extends NamedError("SocketCloseError")<{ code: number; reason: string }> {}

const connect = (url: string, protocols?: string[]) =>
  airlock({ classify: (cause) => new SocketOpenFailed({ url, cause }) })((signal) =>
      new Promise<WebSocket>((resolve, reject) => {
        const ws = new WebSocket(url, protocols);
        const stop = AbortSignal.any([signal, AbortSignal.timeout(10_000)]);
        stop.addEventListener("abort", () => { ws.close(); reject(stop.reason); }, { once: true });
        ws.addEventListener("open", () => resolve(ws), { once: true });
        ws.addEventListener("error", (e) => reject(e), { once: true });
      }));

const messages = (ws: WebSocket) =>
  new ReadableStream<string | ArrayBuffer | Blob>({
    start(c) {
      ws.addEventListener("message", (e) => c.enqueue(e.data));
      ws.addEventListener("close", (e) => (e.wasClean ? c.close() : c.error(new SocketCloseError({ code: e.code, reason: e.reason }))));
    },
    cancel: () => ws.close(),
  });
```

## Notes and gaps

- Coherent with C30 (`socket/Socket` → platform): `WebSocket` for messages, opened inside an op, failures as a flat `NamedError` union with C30's names (`SocketOpenFailed`, `SocketCloseError`). Whether `@better-effect/stream` ships a WebSocket-to-stream bridge is Q-C30-02 (already recorded); the `messages(ws)` function above is today's recipe from that row.
- Typed errors inside a `ReadableStream` are Q-C08-10 (stream error typing), already recorded.
- Browsers give `WebSocket` no backpressure: a slow reader buffers in memory. `WebSocketStream` fixes that where available (Chromium); do not rely on it under C-02 yet.
- Reconnect is a policy, not a socket feature: `retry(connect(url), { policy })` from `@better-effect/schedule`, or `partysocket`.
- Target docs page: "Streams", section "WebSockets (upstream `Socket`, `BrowserSocket`)".

---
<!-- file: api/packages/platform/browser/BrowserStream.md -->

# packages/platform/browser/BrowserStream → better-effect

Upstream purpose: Two stream constructors that listen to DOM events: one on `window`, one on `document`, typed by the event maps, with the usual listener options and a buffer size.

Module disposition: platform → `addEventListener(type, handler, { signal })`; when the events are wanted as a stream, a `ReadableStream` around it (eight lines, below)

Package fate: not needed (`@effect/platform-browser`): no `@better-effect/platform-browser` and no a user-owned browser recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/browser.ts`). Every module is a Web platform API called from an op body (`airlock` + an app-defined `NamedError` failure where a failure is expected); the typed IndexedDB layer is out of scope (Dexie / `idb`); the entry point is `run(op, deps, { signal })` from `@better-effect/core`

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `fromEventListenerWindow` | const | `platform` | `window.addEventListener('resize', onResize, { signal })`; as a stream: `events<UIEvent>(window, 'resize', signal)` (recipe below) | C12 `Stream.fromEventListener` → platform. The `{ signal }` option removes the listener on abort (CC-02). Whether `@better-effect/stream` ships such a constructor is part of Q-P03-01 (stream operator scope) |
| `fromEventListenerDocument` | const | `platform` | `document.addEventListener('visibilitychange', onChange, { signal })`; as a stream: `events(document, 'visibilitychange', signal)` | Same function, other target |

## You already have this

**The platform already does it** (`platform`, 2)

- `BrowserStream.fromEventListenerWindow` → `window.addEventListener('resize', onResize, { signal })`; as a stream: `events<UIEvent>(window, 'resize', signal)` (recipe below)
- `BrowserStream.fromEventListenerDocument` → `document.addEventListener('visibilitychange', onChange, { signal })`; as a stream: `events(document, 'visibilitychange', signal)`

## Use these instead

Two functions whose difference is the word `window` versus the word `document`.

- Nothing to install: `addEventListener` with `{ signal }`, `ReadableStream`

One function for every `EventTarget`, typed by the target's event map through overloads you add as needed:

```ts reference
const events = <E extends Event>(target: EventTarget, type: string, signal: AbortSignal, capacity = 16) =>
  new ReadableStream<E>(
    {
      start(c) {
        // when the reader is behind and the buffer is full, the newest event is dropped
        target.addEventListener(type, (e) => { if ((c.desiredSize ?? 1) > 0) c.enqueue(e as E); }, { signal, passive: true });
        signal.addEventListener("abort", () => c.close(), { once: true });
      },
    },
    new CountQueuingStrategy({ highWaterMark: capacity }),
  );

for await (const e of events<KeyboardEvent>(window, "keydown", signal)) console.log(e.key);
```

## Notes and gaps

- C12 mapped `Stream.fromEventListener` to `on(target, type, { signal })` from `node:events`, which accepts `EventTarget`s but does not exist in browsers. The recipe above is the browser spelling of the same thing.
- Sub-point for Q-P03-01 (already recorded, not re-asked): if `@better-effect/stream` ships constructors at all, `fromEvent(target, type, { signal, capacity })` is the candidate this module adds, because C-02 lists browsers as a target and `node:events` is absent there.
- Operators on the result (`debounce`, `throttle`, `map`, `takeUntil`) are `@better-effect/stream` (N-C08-05, N-C12-01).
- Most UI code does not need a stream here: a listener with `{ signal }` is the whole feature.
- Target docs page: "Streams", section "DOM events (upstream `BrowserStream`)".

---
<!-- file: api/packages/platform/browser/BrowserWorker.md -->

# packages/platform/browser/BrowserWorker → better-effect

Upstream purpose: The spawning side of upstream's worker abstraction in the browser: a platform service that knows how to talk to a `Worker`, a `SharedWorker` or a `MessagePort` (start the port, forward messages, turn an error event into a typed failure, send a close message on shutdown), plus a layer that takes a spawn function.

Module disposition: platform → `new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })` built once in `wire()`; typed calls through an RPC-over-`postMessage` library (oRPC message-port link, `birpc` or `comlink`)

Package fate: not needed (`@effect/platform-browser`): no `@better-effect/platform-browser` and no a user-owned browser recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/browser.ts`). Every module is a Web platform API called from an op body (`airlock` + an app-defined `NamedError` failure where a failure is expected); the typed IndexedDB layer is out of scope (Dexie / `idb`); the entry point is `run(op, deps, { signal })` from `@better-effect/core`

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layer` | const | `platform` | `wire({ worker: () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) })`; call it: `const api: Api = createORPCClient(new RPCLink({ port: deps.worker }))` | The spawn function becomes a `wire` factory; stop with `worker.terminate()` when the deps are disposed (CC-05). A pool of workers is Q-C10-02 (already recorded) |
| `layerPlatform` | const | `not-needed` | Nothing to wire. The three kinds differ in one line: `const port = 'port' in w ? w.port : w; port.start?.()` | A `SharedWorker` exposes its channel as `.port` and needs `start()`; a `Worker` is its own port. No layers (CC-08); the composition root is `wire()` |

## You already have this

**The platform already does it** (`platform`, 1)

- `BrowserWorker.layer` → `wire({ worker: () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) })`; call it: `const api: Api = createORPCClient(new RPCLink({ port: deps.worker }))`

**The concept is gone; write this instead** (`not-needed`, 1)

- `BrowserWorker.layerPlatform` → Nothing to wire. The three kinds differ in one line: `const port = 'port' in w ? w.port : w; port.start?.()`

## Use these instead

A platform service that explains to the browser what a browser `Worker` is.

- Nothing to install for raw messages: `Worker`, `SharedWorker`, `MessageChannel`, `postMessage` with a transfer list
- [@orpc/server](https://www.npmjs.com/package/@orpc/server): typed procedures over a `MessagePort` (`@orpc/server/message-port`, `@orpc/client/message-port`). Fits because: same contract style as the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) (C27); handlers run ops with `run(op, deps)`
- [birpc](https://www.npmjs.com/package/birpc): typed bidirectional calls over any `postMessage` channel. Fits because: tiny, promise-based, no runtime of its own
- [comlink](https://www.npmjs.com/package/comlink): proxy objects across the worker boundary. Fits because: stable and widely used; fine when a proxy reads better than procedures

## Notes and gaps

- Coherent with C30 (`workers/Worker` → platform, `WorkerError` → one app-declared `WorkerFailed` tag with a `phase` field) and C27 (one worker → an oRPC message-port link; a pool for CPU work → `tinypool`; Q-C10-02 for whether `@better-effect/sync` ships a pool).
- Errors: an `error` event on the worker is a crash of the worker script, not a typed failure of one call. Rebuild the worker; calls in flight fail with the `WorkerFailed` tag from C30 (`phase: "receive"`), per-call failures travel as data in the reply, and unexpected throws stay defects (DL-27).
- Cancellation across the boundary is not automatic: forward it as a message (`{ kind: 'cancel', id }`) or let the RPC library do it (oRPC forwards `signal`).
- Transferables: `worker.postMessage(msg, [buffer])`. Upstream collects them through schema annotations; here they are the second argument.
- Target docs page: "Concurrency and cancellation", section "Web Workers (upstream `Worker`, `BrowserWorker`)".

---
<!-- file: api/packages/platform/browser/BrowserWorkerRunner.md -->

# packages/platform/browser/BrowserWorkerRunner → better-effect

Upstream purpose: The worker side of the same abstraction: a platform service that receives requests on the global worker scope, on a given `MessagePort` or on a `Window`, tracks connected ports (shared workers), posts replies with transferables, and closes the port or the worker when told to.

Module disposition: platform → the worker entry file: `self.onmessage` (or an RPC library's `upgrade(self)`), with each request handled by `run(op, deps, { signal })`

Package fate: not needed (`@effect/platform-browser`): no `@better-effect/platform-browser` and no a user-owned browser recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/browser.ts`). Every module is a Web platform API called from an op body (`airlock` + an app-defined `NamedError` failure where a failure is expected); the typed IndexedDB layer is out of scope (Dexie / `idb`); the entry point is `run(op, deps, { signal })` from `@better-effect/core`

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `make` | const | `platform` | `self.onmessage = async (e) => self.postMessage({ id: e.data.id, outcome: await use(settle(handle(e.data)))(deps, {}) })`; with oRPC: `new RPCHandler(router).upgrade(self)` | Upstream's wire protocol (numbered frames, a close frame, a ready frame) is the RPC library's business. A typed failure crosses as data; `name` survives structured clone, the class does not (Q-C11-09) |
| `layer` | const | `not-needed` | Nothing to wire: the handler registration is the last line of the worker file | No layers (CC-08); the composition root is `wire()` (C27 `RpcServer.layerProtocolWorkerRunner`, same answer) |
| `layerMessagePort` | const | `platform` | `handler.upgrade(port)` for a `MessagePort` you were handed; shared worker: `self.onconnect = (e) => handler.upgrade(e.ports[0])`; iframe: `window.addEventListener('message', onMessage)` after checking `e.origin` | Messages from another window are untrusted input: check `e.origin`, then `decode(schema)(e.data)` |

## You already have this

**The platform already does it** (`platform`, 2)

- `BrowserWorkerRunner.make` → `self.onmessage = async (e) => self.postMessage({ id: e.data.id, outcome: await use(settle(handle(e.data)))(deps, {}) })`; with oRPC: `new RPCHandler(router).upgrade(self)`
- `BrowserWorkerRunner.layerMessagePort` → `handler.upgrade(port)` for a `MessagePort` you were handed; shared worker: `self.onconnect = (e) => handler.upgrade(e.ports[0])`; iframe: `window.addEventListener('message', onMessage)` after checking `e.origin`

**The concept is gone; write this instead** (`not-needed`, 1)

- `BrowserWorkerRunner.layer` → Nothing to wire: the handler registration is the last line of the worker file

## Use these instead

A runner platform for the runner of the worker. The worker was already running.

- Nothing to install for raw messages: `self.onmessage`, `self.postMessage`, `self.onconnect` (shared workers)
- [@orpc/server](https://www.npmjs.com/package/@orpc/server): serve typed procedures from a worker (`new RPCHandler(router).upgrade(self)`). Fits because: handlers call `run(op, deps, { signal })`; same contract as the HTTP side (C27)
- [birpc](https://www.npmjs.com/package/birpc): typed calls over `postMessage` in both directions. Fits because: no schema layer forced on you; validate inputs with `decode(schema)` where they are untrusted
- [comlink](https://www.npmjs.com/package/comlink): `expose(api)` in the worker, `wrap(worker)` outside. Fits because: smallest amount of code for a trusted same-origin worker

A worker entry file without any library:

```ts reference
// worker.ts
import { settle } from "@better-effect/core";

type Req = { id: number; kind: "resize"; image: ArrayBuffer; width: number };
const deps = { /* built once per worker */ };

self.onmessage = async (e: MessageEvent<Req>) => {
  const outcome = await use(settle(resize(e.data.image, e.data.width)))(deps, {});
  self.postMessage({ id: e.data.id, outcome }); // { kind: "ok" | "failure" | "defect" | "aborted", … } is plain data
};
```

(`settle(op)` returns an op whose value is the `{ kind }` outcome; an op is called with one options object, `op({ deps, signal })`, DL-136.)

## Notes and gaps

- Coherent with C30 (`workers/WorkerRunner` → `self.onmessage` / `onconnect` ports, `run(op, deps)` per message, typed handlers via `@orpc/server/message-port`) and C27.
- Shutdown: upstream closes the port or calls `self.close()` on a close frame. A dedicated worker is normally ended from outside with `worker.terminate()`; a worker that owns resources listens for its own `{ kind: 'close' }` message, disposes its deps and then calls `self.close()`.
- Start-up data (upstream `RpcWorker.InitialMessage`) is the first message, validated with `decode(Init)(e.data)` (C27).
- Whether the `settle` outcome is the recommended wire shape for cross-thread results, or a schema-backed one, belongs to Q-C11-09 (schema-backed `NamedError` for cross-process errors), already recorded.
- Target docs page: "Concurrency and cancellation", section "Web Workers (upstream `WorkerRunner`, `BrowserWorkerRunner`)".

---
<!-- file: api/packages/platform/browser/Clipboard.md -->

# packages/platform/browser/Clipboard → better-effect

Upstream purpose: The asynchronous Clipboard API as a service: read items or text, write items, text or a single blob, clear, each failing with one tagged clipboard error; a constructor that derives `clear` and `writeBlob`, and a layer bound to `navigator.clipboard`.

Module disposition: platform → `navigator.clipboard` (`readText`, `writeText`, `read`, `write`), lifted with `airlock` into an app-defined `NamedError` failure

Package fate: not needed (`@effect/platform-browser`): no `@better-effect/platform-browser` and no a user-owned browser recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/browser.ts`). Every module is a Web platform API called from an op body (`airlock` + an app-defined `NamedError` failure where a failure is expected); the typed IndexedDB layer is out of scope (Dexie / `idb`); the entry point is `run(op, deps, { signal })` from `@better-effect/core`

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Clipboard` | interface | `platform` | `Clipboard` from `lib.dom`: `navigator.clipboard.readText()`, `.writeText(text)`, `.read()`, `.write(items)` | Six upstream members, four platform methods and two one-liners (`make`) |
| `ClipboardError` | class | `core` | `class ClipboardFailed extends NamedError('ClipboardFailed')<{ action: 'read' \| 'write'; cause: unknown }> {}` | App-defined, `NamedError` from `@better-effect/core`. The usual cause is a `NotAllowedError` `DOMException` (no permission, no user gesture, document not focused) |
| `Clipboard` | const | `not-needed` | `deps: { clipboard: Pick<Clipboard, 'readText' \| 'writeText'> }`, wired as `wire({ clipboard: () => navigator.clipboard })`; or just the global | A dependency is a named field of `deps` (CC-03); declare it only if a test needs to fake it. No service tags or class-expression services (CC-03, C-07) |
| `make` | const | `platform` | clear: `await navigator.clipboard.writeText('')`; blob: `await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })])` | The two derived members, written out |
| `layer` | const | `not-needed` | `const copy = (text: string) => airlock({ classify: (cause) => new ClipboardFailed({ action: 'write', cause }) })(() => navigator.clipboard.writeText(text))` | No layers (CC-08); the composition root is `wire()`. `airlock` from `@better-effect/core` |

## You already have this

**The platform already does it** (`platform`, 2)

- `Clipboard.Clipboard (interface)` → `Clipboard` from `lib.dom`: `navigator.clipboard.readText()`, `.writeText(text)`, `.read()`, `.write(items)`
- `Clipboard.make` → clear: `await navigator.clipboard.writeText('')`; blob: `await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })])`

**The concept is gone; write this instead** (`not-needed`, 2)

- `Clipboard.Clipboard (const)` → `deps: { clipboard: Pick<Clipboard, 'readText' | 'writeText'> }`, wired as `wire({ clipboard: () => navigator.clipboard })`; or just the global
- `Clipboard.layer` → `const copy = (text: string) => airlock({ classify: (cause) => new ClipboardFailed({ action: 'write', cause }) })(() => navigator.clipboard.writeText(text))`

**In `@better-effect/core`** (`core`, 1)

- `Clipboard.ClipboardError` → `class ClipboardFailed extends NamedError('ClipboardFailed')<{ action: 'read' | 'write'; cause: unknown }> {}`

## Use these instead

A clipboard service whose `clear` is implemented as writing an empty string. Some abstractions hide complexity; this one had to look for some.

- Nothing to install: `navigator.clipboard` (secure contexts; reading needs a user gesture or permission)
- [copy-to-clipboard](https://www.npmjs.com/package/copy-to-clipboard): copy text with a fallback for insecure contexts and old webviews. Fits because: one synchronous function; call it from the click handler

## Notes and gaps

- Clipboard calls cannot be cancelled; the `signal` passed to `airlock` is ignored here, which is fine for a call that finishes in a tick.
- A fake for tests is an object with two methods: `fakeDeps({ clipboard: { readText: async () => 'x', writeText: async () => {} } })`.
- Target docs page (new, proposed name): "Browser APIs: use the platform", sections Clipboard, Geolocation, Permissions, IndexedDB, each in platform-note style with the upstream service on one side.

---
<!-- file: api/packages/platform/browser/Geolocation.md -->

# packages/platform/browser/Geolocation → better-effect

Upstream purpose: The Geolocation API as a service: one current position as an effect, a watch as a stream (buffered, keeping the newest sixteen by default), a wrapper error with three reasons (permission denied, position unavailable, timeout), a layer bound to `navigator.geolocation` and an accessor for the watch stream.

Module disposition: platform → `navigator.geolocation.getCurrentPosition` wrapped in a promise and lifted with `airlock`; `watchPosition` wrapped in a `ReadableStream`; three flat `NamedError` failures

Package fate: not needed (`@effect/platform-browser`): no `@better-effect/platform-browser` and no a user-owned browser recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/browser.ts`). Every module is a Web platform API called from an op body (`airlock` + an app-defined `NamedError` failure where a failure is expected); the typed IndexedDB layer is out of scope (Dexie / `idb`); the entry point is `run(op, deps, { signal })` from `@better-effect/core`

## Exports (9)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Geolocation` | interface | `platform` | `Geolocation` from `lib.dom`: `navigator.geolocation.getCurrentPosition(ok, fail, options)`, `.watchPosition(ok, fail, options)`, `.clearWatch(id)` | Callback API; the recipe below turns it into a promise and a stream |
| `Geolocation` | const | `not-needed` | `deps: { geolocation: Geolocation }`, wired as `wire({ geolocation: () => navigator.geolocation })`; or the global | Declare it only when a test needs a fake. No service tags or class-expression services (CC-03, C-07) |
| `GeolocationError` | class | `not-needed` | `type GeolocationFailure = PermissionDenied \| PositionUnavailable \| PositionTimeout` | Failures are flat `NamedError` unions (convention from C20): no wrapper with a `reason` field. Handle with `switch (e.name)` |
| `PositionUnavailable` | class | `core` | `class PositionUnavailable extends NamedError('PositionUnavailable')<{ cause: unknown }> {}` | `NamedError` from `@better-effect/core`. Platform code 2 |
| `PermissionDenied` | class | `core` | `class PermissionDenied extends NamedError('PermissionDenied')<{ cause: unknown }> {}` | Platform code 1. Not retryable: the user said no |
| `TimeoutError` | class | `core` | `class PositionTimeout extends NamedError('PositionTimeout')<{ cause: unknown }> {}` | Platform code 3 (`options.timeout` elapsed). Renamed so it does not read like the core `timeout` failure (Q-C08-01) |
| `GeolocationErrorReason` | type | `core` | `type GeolocationFailure = PermissionDenied \| PositionUnavailable \| PositionTimeout` | A union of `NamedError` classes; this is the error type the op declares |
| `layer` | const | `not-needed` | `const pos = await use(currentPosition({ enableHighAccuracy: true, timeout: 10_000 }))` (recipe below) | No layers (CC-08); the composition root is `wire()` |
| `watchPosition` | const | `platform` | `for await (const p of positions({ enableHighAccuracy: true })) render(p.coords)`; stop by leaving the loop or `takeUntil(positions(), signal)` from `@better-effect/stream` | Cancelling the stream calls `clearWatch`. Upstream keeps the newest 16 positions when the reader is slow; add a queuing strategy and drop when `c.desiredSize` is 0 if that matters |

## You already have this

**The platform already does it** (`platform`, 2)

- `Geolocation.Geolocation (interface)` → `Geolocation` from `lib.dom`: `navigator.geolocation.getCurrentPosition(ok, fail, options)`, `.watchPosition(ok, fail, options)`, `.clearWatch(id)`
- `Geolocation.watchPosition` → `for await (const p of positions({ enableHighAccuracy: true })) render(p.coords)`; stop by leaving the loop or `takeUntil(positions(), signal)` from `@better-effect/stream`

**The concept is gone; write this instead** (`not-needed`, 3)

- `Geolocation.Geolocation (const)` → `deps: { geolocation: Geolocation }`, wired as `wire({ geolocation: () => navigator.geolocation })`; or the global
- `Geolocation.GeolocationError` → `type GeolocationFailure = PermissionDenied | PositionUnavailable | PositionTimeout`
- `Geolocation.layer` → `const pos = await use(currentPosition({ enableHighAccuracy: true, timeout: 10_000 }))` (recipe below)

**In `@better-effect/core`** (`core`, 4)

- `Geolocation.PositionUnavailable` → `class PositionUnavailable extends NamedError('PositionUnavailable')<{ cause: unknown }> {}`
- `Geolocation.PermissionDenied` → `class PermissionDenied extends NamedError('PermissionDenied')<{ cause: unknown }> {}`
- `Geolocation.Timeout` → `class PositionTimeout extends NamedError('PositionTimeout')<{ cause: unknown }> {}`
- `Geolocation.GeolocationErrorReason` → `type GeolocationFailure = PermissionDenied | PositionUnavailable | PositionTimeout`

## Use these instead

A flat union of three error classes named after the three error codes, with no wrapper error around it.

- Nothing to install: `navigator.geolocation` (secure contexts, user permission)

Both operations, with flat typed failures:

```ts reference
import { NamedError, airlock } from "@better-effect/core";

class PermissionDenied extends NamedError("PermissionDenied")<{ cause: unknown }> {}
class PositionUnavailable extends NamedError("PositionUnavailable")<{ cause: unknown }> {}
class PositionTimeout extends NamedError("PositionTimeout")<{ cause: unknown }> {}
type GeolocationFailure = PermissionDenied | PositionUnavailable | PositionTimeout;

const toGeolocationFailure = (cause: unknown): GeolocationFailure => {
  const code = (cause as GeolocationPositionError).code;
  return code === 1 ? new PermissionDenied({ cause }) : code === 3 ? new PositionTimeout({ cause }) : new PositionUnavailable({ cause });
};

const currentPosition = (options?: PositionOptions) =>
  airlock({ classify: toGeolocationFailure })(() => new Promise<GeolocationPosition>((ok, no) => navigator.geolocation.getCurrentPosition(ok, no, options)));

const positions = (options?: PositionOptions) => {
  let id = 0;
  return new ReadableStream<GeolocationPosition>({
    start(c) {
      id = navigator.geolocation.watchPosition((p) => c.enqueue(p), (e) => c.error(toGeolocationFailure(e)), options);
    },
    cancel: () => navigator.geolocation.clearWatch(id),
  });
};
```

## Notes and gaps

- Typed errors inside a stream are Q-C08-10 (stream error typing), already recorded: today the `ReadableStream` errors with the `NamedError` value and the consumer narrows it with `instanceof` or `name`.
- `getCurrentPosition` cannot be cancelled; `PositionOptions.timeout` is the only bound. Upstream implements "current position" as "first value of a watch", which can be cancelled; if you need that, read one value from `positions()` and cancel the reader.
- Retry: `retry(currentPosition(), { times: 2, retryOnError: (e) => e.name !== 'PermissionDenied' })` (`@better-effect/schedule`).
- Target docs page (new, proposed name): "Browser APIs: use the platform", section "Geolocation (upstream `Geolocation`)".

---
<!-- file: api/packages/platform/browser/IndexedDb.md -->

# packages/platform/browser/IndexedDb → better-effect

Upstream purpose: The IndexedDB primitives as a service (the `indexedDB` factory and the `IDBKeyRange` constructor), a constructor and a layer that read them from `window` (a defect when missing), and two schemas: valid IndexedDB keys and valid auto-increment keys.

Module disposition: platform → the globals `indexedDB` and `IDBKeyRange`; key validation, when you need it, is a Standard Schema validator of four lines

Package fate: not needed (`@effect/platform-browser`): no `@better-effect/platform-browser` and no a user-owned browser recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/browser.ts`). Every module is a Web platform API called from an op body (`airlock` + an app-defined `NamedError` failure where a failure is expected); the typed IndexedDB layer is out of scope (Dexie / `idb`); the entry point is `run(op, deps, { signal })` from `@better-effect/core`

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `IndexedDb` | interface | `platform` | `indexedDB.open('app', 1)` and `IDBKeyRange.bound(a, b)`; with `idb`: `const db = await openDB('app', 1, { upgrade(db) { db.createObjectStore('users', { keyPath: 'id' }) } })` | Two globals |
| `IndexedDb` | const | `not-needed` | The global; if a test must replace it: `deps: { indexedDB: IDBFactory }` with `new IDBFactory()` from `fake-indexeddb` | No service tags or class-expression services (CC-03, C-07) |
| `IDBValidKey` | const | `standard` | `const Flat = z.union([z.string(), z.number().check(z.refine((n) => !Number.isNaN(n))), z.date(), z.instanceof(ArrayBuffer), z.custom<ArrayBufferView>((x) => ArrayBuffer.isView(x))]); const IdbKey = z.union([Flat, z.array(Flat)])` | Valibot spelling; any Standard Schema validator works. The static type already exists: `IDBValidKey` in `lib.dom`. `z.date()` rejects invalid dates, as IndexedDB does |
| `AutoIncrement` | const | `standard` | `const AutoIncrement = z.int().check(z.gte(1), z.lte(2 ** 53))` | The key generator starts at 1 and stops at 2^53 |
| `make` | const | `not-needed` | `{ indexedDB, IDBKeyRange }` | An object literal is the constructor |
| `layerWindow` | const | `not-needed` | Nothing to wire. A missing API is a defect: `if (!globalThis.indexedDB) throw new Error('IndexedDB is not available')` at start-up | No layers (CC-08); the composition root is `wire()`. Thrown at the composition root, not a typed failure (DL-27). Use `globalThis`, not `window`, so the same code runs in workers |

## You already have this

**The platform already does it** (`platform`, 1)

- `IndexedDb.IndexedDb (interface)` → `indexedDB.open('app', 1)` and `IDBKeyRange.bound(a, b)`; with `idb`: `const db = await openDB('app', 1, { upgrade(db) { db.createObjectStore('users', { keyPath: 'id' }) } })`

**A standard already covers it** (`standard`, 2)

- `IndexedDb.IDBValidKey` → `const Flat = z.union([z.string(), z.number().check(z.refine((n) => !Number.isNaN(n))), z.date(), z.instanceof(ArrayBuffer), z.custom<ArrayBufferView>((x) => ArrayBuffer.isView(x))]); const IdbKey = z.union([Flat, z.array(Flat)])`
- `IndexedDb.AutoIncrement` → `const AutoIncrement = z.int().check(z.gte(1), z.lte(2 ** 53))`

**The concept is gone; write this instead** (`not-needed`, 3)

- `IndexedDb.IndexedDb (const)` → The global; if a test must replace it: `deps: { indexedDB: IDBFactory }` with `new IDBFactory()` from `fake-indexeddb`
- `IndexedDb.make` → `{ indexedDB, IDBKeyRange }`
- `IndexedDb.layerWindow` → Nothing to wire. A missing API is a defect: `if (!globalThis.indexedDB) throw new Error('IndexedDB is not available')` at start-up

## Use these instead

A service that hands you `window.indexedDB`, for callers who prefer to receive their globals by post.

- Nothing to install: `indexedDB`, `IDBKeyRange`, and the `IDBValidKey` type from `lib.dom`
- [idb](https://www.npmjs.com/package/idb): the IndexedDB API with promises and a typed schema. Fits because: ISC, about 1 kB; no query language, just the platform made awaitable
- [dexie](https://www.npmjs.com/package/dexie): a database library over IndexedDB. Fits because: when you want queries, migrations and live queries
- [fake-indexeddb](https://www.npmjs.com/package/fake-indexeddb): in-memory IndexedDB for tests on Node, Bun or Deno. Fits because: `import 'fake-indexeddb/auto'` and the same code runs in a unit test

## Notes and gaps

- IndexedDB is available in workers as well as windows; upstream's layer reads `window`, which a worker does not have.
- Private-browsing modes may expose `indexedDB` and still fail on `open`; that is an expected failure, lifted with `airlock` (see `IndexedDbDatabase`).
- Target docs page (new, proposed name): "Browser APIs: use the platform", section "IndexedDB (upstream `IndexedDb`, `IndexedDbDatabase`, `IndexedDbQueryBuilder`, `IndexedDbTable`, `IndexedDbVersion`)".

---
<!-- file: api/packages/platform/browser/IndexedDbDatabase.md -->

# packages/platform/browser/IndexedDbDatabase → better-effect

Upstream purpose: An IndexedDB database as a service: a schema value that chains versions and their migrations, opens the database, runs the pending migrations inside the upgrade transaction (create or delete object stores and indexes, move data), exposes a query builder, and can rebuild the database; failures are one tagged error with seven reasons (open, upgrade, blocked, aborted, missing table, missing index, transaction).

Module disposition: out-of-scope → a client-side database library: Dexie (`db.version(n).stores({ … }).upgrade(fn)`) or `idb` (`openDB(name, version, { upgrade })`), held in `deps` and called through `airlock`

Package fate: not needed (`@effect/platform-browser`): no `@better-effect/platform-browser` and no a user-owned browser recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/browser.ts`). Every module is a Web platform API called from an op body (`airlock` + an app-defined `NamedError` failure where a failure is expected); the typed IndexedDB layer is out of scope (Dexie / `idb`); the entry point is `run(op, deps, { signal })` from `@better-effect/core`

## Exports (10)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ErrorReason` | type | `out-of-scope` | The library's error names: `e.name` is `'OpenFailedError'`, `'UpgradeError'`, `'AbortError'`, `'VersionError'`, `'NotFoundError'`, `'SchemaError'`, `'TransactionInactiveError'` …; "blocked" is an event: `db.on('blocked', …)` | Kept as a string field on one `NamedError` failure; promote a reason to its own tag when a caller handles it differently |
| `IndexedDbDatabaseError` | class | `core` | `class IdbFailed extends NamedError('IdbFailed')<{ reason: string; cause: unknown }> {}`, produced by `airlock({ classify: toIdbFailed })(() => db.open())` | App-defined, `NamedError` from `@better-effect/core`. Flat: no reason objects |
| `IndexedDbDatabase` | class | `not-needed` | `deps: { db: AppDb }`, built once: `wire({ db: () => openDb() })` | The open database is a dependency by name (CC-03). No service tags or class-expression services (CC-03, C-07). Upstream also carries its reactivity service here; Dexie tracks changes itself |
| `IndexedDbSchema` | interface | `out-of-scope` | `db.version(1).stores({ users: 'id, email' }); db.version(2).stores({ users: 'id, &email, name' }).upgrade((tx) => tx.table('users').toCollection().modify((u) => { u.name ??= u.email }))` | A chain of versions, each with a migration. Dexie diffs the store definitions and creates or drops stores and indexes for you |
| `Transaction` | interface | `out-of-scope` | Dexie: the `tx` argument of `.upgrade((tx) => …)`; `idb`: `upgrade(db, oldVersion, newVersion, tx) { if (oldVersion < 2) tx.objectStore('users').createIndex('email', 'email', { unique: true }) }` | Upstream gives the migration `createObjectStore`, `deleteObjectStore`, `createIndex`, `deleteIndex` plus the query builder |
| `IndexFromTable` | type | `out-of-scope` | `idb`: `IndexNames<Schema, 'users'>`; Dexie: index names are checked at run time (`where('email')` throws `SchemaError` for an unknown index) | Type-level index names exist in `idb`, whose schema is a type you write |
| `IndexFromTableName` | type | `out-of-scope` | `IndexNames<Schema, 'users'>` from `idb` | Same helper; the table is named by its key in the schema type |
| `Any` | interface | `not-needed` | `Dexie` (or `IDBPDatabase<unknown>` with `idb`) | Type-erased helper for upstream's own generics |
| `AnySchema` | type | `not-needed` | `Dexie` | Same |
| `make` | const | `out-of-scope` | `const db = new Dexie('app') as AppDb; db.version(1).stores({ users: 'id, email' })` (the `openDb` function in the recipe) | The cast replaces class fields, which erasable-syntax-only TypeScript would initialise to `undefined` over Dexie's own properties |

## You already have this

**The concept is gone; write this instead** (`not-needed`, 3)

- `IndexedDbDatabase.IndexedDbDatabase` → `deps: { db: AppDb }`, built once: `wire({ db: () => openDb() })`
- `IndexedDbDatabase.Any` → `Dexie` (or `IDBPDatabase<unknown>` with `idb`)
- `IndexedDbDatabase.AnySchema` → `Dexie`

**Not our product area; write this instead** (`out-of-scope`, 6)

- `IndexedDbDatabase.ErrorReason` → The library's error names: `e.name` is `'OpenFailedError'`, `'UpgradeError'`, `'AbortError'`, `'VersionError'`, `'NotFoundError'`, `'SchemaError'`, `'TransactionInactiveError'` …; "blocked" is an event: `db.on('blocked', …)`
- `IndexedDbDatabase.IndexedDbSchema` → `db.version(1).stores({ users: 'id, email' }); db.version(2).stores({ users: 'id, &email, name' }).upgrade((tx) => tx.table('users').toCollection().modify((u) => { u.name ??= u.email }))`
- `IndexedDbDatabase.Transaction` → Dexie: the `tx` argument of `.upgrade((tx) => …)`; `idb`: `upgrade(db, oldVersion, newVersion, tx) { if (oldVersion < 2) tx.objectStore('users').createIndex('email', 'email', { unique: true }) }`
- `IndexedDbDatabase.IndexFromTable` → `idb`: `IndexNames<Schema, 'users'>`; Dexie: index names are checked at run time (`where('email')` throws `SchemaError` for an unknown index)
- `IndexedDbDatabase.IndexFromTableName` → `IndexNames<Schema, 'users'>` from `idb`
- `IndexedDbDatabase.make` → `const db = new Dexie('app') as AppDb; db.version(1).stores({ users: 'id, email' })` (the `openDb` function in the recipe)

**In `@better-effect/core`** (`core`, 1)

- `IndexedDbDatabase.IndexedDbDatabaseError` → `class IdbFailed extends NamedError('IdbFailed')<{ reason: string; cause: unknown }> {}`, produced by `airlock({ classify: toIdbFailed })(() => db.open())`

## Use these instead

A typed migration framework for a database that lives in a browser tab and can be deleted by the user from a settings menu.

- Nothing to install if raw `indexedDB.open` and `onupgradeneeded` are enough; they rarely stay enough
- [dexie](https://www.npmjs.com/package/dexie): versioned schemas, upgrade functions, typed tables, transactions, live queries. Fits because: promise-based; one `airlock` per call site; no code generation
- [idb](https://www.npmjs.com/package/idb): the raw API with promises and a typed `DBSchema`. Fits because: you write `upgrade(db, oldVersion)` yourself, with full control and 1 kB
- [fake-indexeddb](https://www.npmjs.com/package/fake-indexeddb): in-memory IndexedDB for tests. Fits because: migrations become unit-testable outside a browser

The four upstream modules in one file with Dexie (table, version, database with a migration, queries, a transaction):

```ts reference
import { Dexie, liveQuery, type EntityTable } from "dexie";
import { z } from 'zod/mini';

const User = z.object({ id: z.uuid(), email: z.email(), name: z.string() });
type User = z.output<typeof User>;
type Order = { id: number; userId: string; total: number };

type AppDb = Dexie & { users: EntityTable<User, "id">; orders: EntityTable<Order, "id"> };

export const openDb = (): AppDb => {
  const db = new Dexie("app") as AppDb;
  db.version(1).stores({ users: "id, email" });
  db.version(2)
    .stores({ users: "id, &email, name", orders: "++id, userId" })
    .upgrade((tx) => tx.table("users").toCollection().modify((u) => { u.name ??= u.email; }));
  return db;
};

class IdbFailed extends NamedError("IdbFailed")<{ reason: string; cause: unknown }> {}
const toIdbFailed = (cause: unknown) => new IdbFailed({ reason: cause instanceof Error ? cause.name : "Unknown", cause });

const userByEmail = (email: string) =>
  op<{ errors: IdbFailed; deps: { db: AppDb } }>('userByEmail')(async ({ deps, use }) =>
    use(airlock({ classify: toIdbFailed })(() => deps.db.users.where("email").equals(email).first())),
  );

const placeOrder = (userId: string, total: number) =>
  op<{ errors: IdbFailed; deps: { db: AppDb } }>('placeOrder')(async ({ deps, use }) =>
    use(airlock({ classify: toIdbFailed })(() => deps.db.transaction("rw", deps.db.users, deps.db.orders, async () => {
      await deps.db.users.get(userId).then((u) => { if (!u) throw new Error("no such user"); });
      return deps.db.orders.add({ userId, total });
    }))),
  );

// upstream `reactive`: re-runs when the rows it read change, in this tab or another
const sub = liveQuery(() => openDb().orders.where("userId").equals("u1").toArray()).subscribe((rows) => render(rows));
```

## Notes and gaps

- Why out of scope and not a recipe: G2 has no client-database area, and the library's promise API needs no glue beyond `airlock`. Same stance as SQL on the server (C29), minus the recipe, because there is no transaction-as-dep helper to share (Dexie carries the transaction in its own zone).
- "Rebuild" upstream (delete and reopen): `await db.delete(); await db.open()`.
- Blocked upgrades (another tab holds an old version open) are an event, not a rejection: `db.on('versionchange', () => db.close())` in every tab is the usual cure.
- Reactive queries upstream go through its reactivity service with invalidation keys. Dexie's `liveQuery` observes the ranges a query read, so no keys are declared. The framework-free keyed invalidation question is Q-C26-03, already recorded.
- Target docs page (new, proposed name): "Browser APIs: use the platform", section "IndexedDB"; and a line in "Client-side databases: bring a library" if reconciliation prefers the out-of-scope page pattern ("<Area>: bring a <X> library", C14 convention).

---
<!-- file: api/packages/platform/browser/IndexedDbQueryBuilder.md -->

# packages/platform/browser/IndexedDbQueryBuilder → better-effect

Upstream purpose: A typed query builder over an IndexedDB version: per table select (by key or index, with equals / range bounds, limit, offset, reverse, filter, first, as a stream, or reactive), count, delete, insert and upsert (single or many), clear, explicit transactions over several tables, and invalidation of reactive queries; rows are encoded and decoded with the table schema, and failures are one tagged error with four reasons.

Module disposition: out-of-scope → the table API of a client-side database library: Dexie `db.users.where(index).equals(x).toArray()`, `add` / `put` / `bulkPut` / `delete`, `db.transaction('rw', tables, fn)`, `liveQuery`

Package fate: not needed (`@effect/platform-browser`): no `@better-effect/platform-browser` and no a user-owned browser recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/browser.ts`). Every module is a Web platform API called from an op body (`airlock` + an app-defined `NamedError` failure where a failure is expected); the typed IndexedDB layer is out of scope (Dexie / `idb`); the entry point is `run(op, deps, { signal })` from `@better-effect/core`

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ErrorReason` | type | `out-of-scope` | The library's `e.name` (`'ConstraintError'`, `'DataError'`, `'TransactionInactiveError'`, `'QuotaExceededError'` …); decode problems are `ParseError` from `decode(schema)` | Upstream folds decode, encode, transaction and unknown into one reason string. Here validation failures keep their own type |
| `IndexedDbQueryError` | class | `core` | `class IdbFailed extends NamedError('IdbFailed')<{ reason: string; cause: unknown }> {}` via `airlock({ classify: toIdbFailed })(() => db.users.add(user))` | Same app-defined failure as in `IndexedDbDatabase`. A unique-index violation worth handling gets its own tag: `e.name === 'ConstraintError' ? new EmailTaken({ email }) : toIdbFailed(e)` |
| `IndexedDbQueryBuilder` | interface | `out-of-scope` | `await db.users.where('email').equals(email).first()`; `await db.users.put(user)`; `await db.transaction('rw', db.users, db.orders, async () => { … })` | See the mapping table below |
| `KeyPath` | type | `out-of-scope` | Dexie: the second parameter of `EntityTable<User, 'id'>`; `idb`: the `key` member of the store in your `DBSchema` type | Upstream computes which fields may be key paths from the schema's encoded type |
| `KeyPathNumber` | type | `out-of-scope` | `EntityTable<Order, 'id'>` with `id: number` and the store defined as `'++id'` | Auto-increment needs a numeric key; Dexie makes the key optional on `add` for you |
| `IndexedDbQuery` | namespace | `out-of-scope` | Dexie's `Table`, `WhereClause` and `Collection` types (`import type { Collection, Table } from 'dexie'`) | A namespace of builder-state interfaces (from, select, count, delete, first, filter, modify, modify-all). You rarely name them |
| `IndexedDbTransaction` | class | `not-needed` | `await db.transaction('rw', db.users, db.orders, async () => { await db.users.put(u); await db.orders.add(o) })`; with `idb`, pass the transaction: `const tx = db.transaction(['users', 'orders'], 'readwrite')` | A service that carries the active transaction through the context. Dexie does that in its own zone; with `idb` the transaction is a value you pass (the C29 pattern: `{ ...deps, db: tx }`). No service tags or class-expression services (CC-03, C-07) |
| `make` | const | `out-of-scope` | Nothing to construct: `db.users` is the builder | Upstream builds it from a database reference, the key-range constructor, the table map and its reactivity service |

## You already have this

**The concept is gone; write this instead** (`not-needed`, 1)

- `IndexedDbQueryBuilder.IndexedDbTransaction` → `await db.transaction('rw', db.users, db.orders, async () => { await db.users.put(u); await db.orders.add(o) })`; with `idb`, pass the transaction: `const tx = db.transaction(['users', 'orders'], 'readwrite')`

**Not our product area; write this instead** (`out-of-scope`, 6)

- `IndexedDbQueryBuilder.ErrorReason` → The library's `e.name` (`'ConstraintError'`, `'DataError'`, `'TransactionInactiveError'`, `'QuotaExceededError'` …); decode problems are `ParseError` from `decode(schema)`
- `IndexedDbQueryBuilder.IndexedDbQueryBuilder` → `await db.users.where('email').equals(email).first()`; `await db.users.put(user)`; `await db.transaction('rw', db.users, db.orders, async () => { … })`
- `IndexedDbQueryBuilder.KeyPath` → Dexie: the second parameter of `EntityTable<User, 'id'>`; `idb`: the `key` member of the store in your `DBSchema` type
- `IndexedDbQueryBuilder.KeyPathNumber` → `EntityTable<Order, 'id'>` with `id: number` and the store defined as `'++id'`
- `IndexedDbQueryBuilder.IndexedDbQuery` → Dexie's `Table`, `WhereClause` and `Collection` types (`import type { Collection, Table } from 'dexie'`)
- `IndexedDbQueryBuilder.make` → Nothing to construct: `db.users` is the builder

**In `@better-effect/core`** (`core`, 1)

- `IndexedDbQueryBuilder.IndexedDbQueryError` → `class IdbFailed extends NamedError('IdbFailed')<{ reason: string; cause: unknown }> {}` via `airlock({ classify: toIdbFailed })(() => db.users.add(user))`

## Use these instead

Two thousand lines of builder types so that `where("email")` can be a compile error instead of a run-time one.

- Nothing to install for single-key reads and writes: `store.get(key)`, `store.put(value)`, `IDBKeyRange.bound(a, b)` on the raw API
- [dexie](https://www.npmjs.com/package/dexie): queries (`where`, ranges, compound indexes), bulk writes, transactions, `liveQuery`. Fits because: covers every upstream builder method; promise-based
- [idb](https://www.npmjs.com/package/idb): typed `get` / `getAllFromIndex` / cursors as async iterators. Fits because: index names and value types checked at compile time from a `DBSchema` type
- [valibot](https://www.npmjs.com/package/valibot): validate rows read from a database an older version of your code wrote. Fits because: Standard Schema; `decode(z.array(User))(rows)` from `@better-effect/schema`

Upstream builder call → Dexie call:

| Upstream | Dexie |
|---|---|
| `from('users').select()` | `db.users.toArray()` |
| `.select('email').equals(x)` | `db.users.where('email').equals(x).toArray()` |
| `.gte(a)` / `.gt(a)` / `.lte(b)` / `.lt(b)` | `.aboveOrEqual(a)` / `.above(a)` / `.belowOrEqual(b)` / `.below(b)` |
| `.between(a, b)` | `.between(a, b, true, true)` |
| `.limit(n)` / `.offset(n)` / `.reverse()` | `.limit(n)` / `.offset(n)` / `.reverse()` |
| `.filter(fn)` | `.filter(fn)` (alias `.and(fn)`) |
| `.first()` | `.first()` |
| `.stream()` | `.each((row) => …)`, or collect in chunks with `.offset().limit()` |
| `.reactive(keys)` / `.reactiveQueue(keys)` | `liveQuery(() => db.users.where(…).toArray()).subscribe(fn)` |
| `.count()` | `db.users.count()` / `.where(…).count()` |
| `.delete()…` | `db.users.where(…).delete()` / `db.users.delete(key)` |
| `.insert(v)` / `.insertAll(vs)` | `db.users.add(v)` / `db.users.bulkAdd(vs)` |
| `.upsert(v)` / `.upsertAll(vs)` | `db.users.put(v)` / `db.users.bulkPut(vs)` |
| `.clear` | `db.users.clear()` |
| `.invalidate(keys)` | nothing: `liveQuery` sees the write |
| `withTransaction({ tables, mode })` | `db.transaction('rw', db.users, db.orders, async () => …)` |

The full example is in `IndexedDbDatabase`.

## Notes and gaps

- IndexedDB transactions commit as soon as the event loop turns with no pending request. An `await` on anything else inside the transaction body (a `fetch`, a timer, an op that sleeps) ends it. Keep non-database work outside; this is a platform rule and upstream is subject to it too.
- Encoding on write: upstream encodes rows through the table schema before storing. Standard Schema validators only decode (Q-C08-11, already recorded). In practice structured clone stores `Date`, `Map`, `Uint8Array` as they are, so most rows need no encode step.
- Decoding on read is optional and belongs at the trust boundary you choose: `use(decode(z.array(User))(rows))` after a schema change, nothing when the same build wrote the data.
- Cancellation: an IndexedDB request cannot be aborted, but a transaction can (`tx.abort()`, or throwing inside Dexie's transaction body). Wire the op's `signal` to that only for long bulk writes.

---
<!-- file: api/packages/platform/browser/IndexedDbTable.md -->

# packages/platform/browser/IndexedDbTable → better-effect

Upstream purpose: A typed table definition for the IndexedDB layer: name, row schema, key path (or an out-of-line key), index map, auto-increment flag and transaction durability, with compile-time checks that key paths and indexes point at fields whose values are valid keys, and a family of type extractors.

Module disposition: out-of-scope → the library's table declaration: one entry in Dexie's `stores({ users: '++id, &email, [org+name]' })` typed as `EntityTable<User, 'id'>`, or one member of an `idb` `DBSchema` type; the row type comes from your validator (`z.output<typeof User>`)

Package fate: not needed (`@effect/platform-browser`): no `@better-effect/platform-browser` and no a user-owned browser recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/browser.ts`). Every module is a Web platform API called from an op body (`airlock` + an app-defined `NamedError` failure where a failure is expected); the typed IndexedDB layer is out of scope (Dexie / `idb`); the entry point is `run(op, deps, { signal })` from `@better-effect/core`

## Exports (13)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `IndexedDbTable` | interface | `out-of-scope` | `users: 'id, &email, [org+name]'` in `db.version(1).stores({ … })` and `users: EntityTable<User, 'id'>` in the database type | Dexie syntax: first entry is the primary key, `++` auto-increment, `&` unique, `*` multi-entry, `[a+b]` compound |
| `AnySchemaStruct` | type | `standard` | `const User = z.object({ id: z.uuid(), email: z.email() }); type User = z.output<typeof User>` | Any Standard Schema object validator; valibot spelling shown |
| `Any` | interface | `not-needed` | `Table` from `dexie` | Type-erased helper for upstream's own generics |
| `AnyWithProps` | type | `not-needed` | `Table<unknown, IDBValidKey>` from `dexie` | Same |
| `TableName` | type | `out-of-scope` | `idb`: `StoreNames<Schema>`; Dexie: `db.users.name` at run time, `'users'` as the property key | The name is the key under which you declared the table |
| `KeyPath` | type | `out-of-scope` | `idb`: `StoreKey<Schema, 'users'>`; Dexie: the second parameter of `EntityTable<User, 'id'>` |  |
| `AutoIncrement` | type | `out-of-scope` | `'++id'` in the stores string; in types `EntityTable<Order, 'id'>` makes `id` optional for `add` | A flag upstream, two characters here |
| `TableSchema` | type | `standard` | `typeof User` (the validator const you declared) | You hold the schema directly; nothing to extract |
| `Context` | type | `not-needed` | Nothing: a Standard Schema validator has no service requirements | Upstream schemas can require services to decode or encode; validators here are plain functions (DL-03) |
| `Encoded` | type | `standard` | `z.input<typeof User>`; with `idb`: `StoreValue<Schema, 'users'>` | The stored shape. With structured clone it usually equals the decoded shape |
| `Indexes` | type | `out-of-scope` | `idb`: `IndexNames<Schema, 'users'>` and `IndexKey<Schema, 'users', 'email'>`; Dexie: `db.users.schema.indexes` at run time |  |
| `WithName` | type | `platform` | `Schema['users']` (indexed access on your `DBSchema` type) | Selecting a member of a union by name is an indexed access type when the tables are an object type |
| `make` | const | `out-of-scope` | `db.version(1).stores({ users: 'id, &email', orders: '++id, userId' })`; durability: `new Dexie('app', { chromeTransactionDurability: 'relaxed' })` | Upstream options: name, schema, key path, indexes, auto-increment, durability. Out-of-line keys (no key path): start the stores string with an empty entry (`', email'`) and pass the key to `put(value, key)` |

## You already have this

**The platform already does it** (`platform`, 1)

- `IndexedDbTable.WithName` → `Schema['users']` (indexed access on your `DBSchema` type)

**A standard already covers it** (`standard`, 3)

- `IndexedDbTable.AnySchemaStruct` → `const User = z.object({ id: z.uuid(), email: z.email() }); type User = z.output<typeof User>`
- `IndexedDbTable.TableSchema` → `typeof User` (the validator const you declared)
- `IndexedDbTable.Encoded` → `z.input<typeof User>`; with `idb`: `StoreValue<Schema, 'users'>`

**The concept is gone; write this instead** (`not-needed`, 3)

- `IndexedDbTable.Any` → `Table` from `dexie`
- `IndexedDbTable.AnyWithProps` → `Table<unknown, IDBValidKey>` from `dexie`
- `IndexedDbTable.Context` → Nothing: a Standard Schema validator has no service requirements

**Not our product area; write this instead** (`out-of-scope`, 6)

- `IndexedDbTable.IndexedDbTable` → `users: 'id, &email, [org+name]'` in `db.version(1).stores({ … })` and `users: EntityTable<User, 'id'>` in the database type
- `IndexedDbTable.TableName` → `idb`: `StoreNames<Schema>`; Dexie: `db.users.name` at run time, `'users'` as the property key
- `IndexedDbTable.KeyPath` → `idb`: `StoreKey<Schema, 'users'>`; Dexie: the second parameter of `EntityTable<User, 'id'>`
- `IndexedDbTable.AutoIncrement` → `'++id'` in the stores string; in types `EntityTable<Order, 'id'>` makes `id` optional for `add`
- `IndexedDbTable.Indexes` → `idb`: `IndexNames<Schema, 'users'>` and `IndexKey<Schema, 'users', 'email'>`; Dexie: `db.users.schema.indexes` at run time
- `IndexedDbTable.make` → `db.version(1).stores({ users: 'id, &email', orders: '++id, userId' })`; durability: `new Dexie('app', { chromeTransactionDurability: 'relaxed' })`

## Use these instead

Twelve type-level extractors for the parts of a table definition you wrote yourself, four lines above.

- Nothing to install on the raw API: `db.createObjectStore('users', { keyPath: 'id', autoIncrement: false }).createIndex('email', 'email', { unique: true })`
- [dexie](https://www.npmjs.com/package/dexie): table = one string of key and indexes, plus a TypeScript type. Fits because: the definition is data; nothing to extract with conditional types
- [idb](https://www.npmjs.com/package/idb): table = one member of a `DBSchema` interface (`key`, `value`, `indexes`). Fits because: exports `StoreNames`, `StoreKey`, `StoreValue`, `IndexNames`, `IndexKey` for the cases where you do want the types
- [valibot](https://www.npmjs.com/package/valibot): the row schema. Fits because: Standard Schema; `z.output` is the row type, `decode(User)` validates old data

## Notes and gaps

- Upstream rejects at compile time a key path that points at a field whose type is not a valid key. Dexie checks at run time (`DataError`); `idb` checks the key type but not the path. If that guarantee matters, validate keys with the `IdbKey` validator from `IndexedDb`.
- The row type and the store definition are two declarations here and one upstream. That is the price of not having structural introspection in Standard Schema (C18 note); it is also why the schema library stays replaceable.
- The complete example is in `IndexedDbDatabase`.

---
<!-- file: api/packages/platform/browser/IndexedDbVersion.md -->

# packages/platform/browser/IndexedDbVersion → better-effect

Upstream purpose: A typed IndexedDB schema version: the set of table definitions that exist at that version, with type extractors to get the table union, a table by name, or a table's schema.

Module disposition: out-of-scope → one `db.version(n).stores({ … })` call in Dexie, or the `version` argument plus `upgrade` callback of `openDB` in `idb`

Package fate: not needed (`@effect/platform-browser`): no `@better-effect/platform-browser` and no a user-owned browser recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/browser.ts`). Every module is a Web platform API called from an op body (`airlock` + an app-defined `NamedError` failure where a failure is expected); the typed IndexedDB layer is out of scope (Dexie / `idb`); the entry point is `run(op, deps, { signal })` from `@better-effect/core`

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `IndexedDbVersion` | interface | `out-of-scope` | `db.version(2).stores({ users: 'id, &email, name', orders: '++id, userId' })` | The stores map is the version. Omitted tables are kept; `tableName: null` deletes one |
| `Any` | interface | `not-needed` | `Version` from `dexie` (the return type of `db.version(n)`) | Type-erased helper for upstream's own generics |
| `AnyWithProps` | type | `not-needed` | `Version` from `dexie` | Same |
| `Tables` | type | `out-of-scope` | `idb`: `StoreNames<Schema>`; Dexie: `db.tables` at run time, `keyof` your database type at compile time |  |
| `TableWithName` | type | `out-of-scope` | `db.table('users')` at run time; `AppDb['users']` as a type |  |
| `SchemaWithName` | type | `out-of-scope` | `idb`: `StoreValue<Schema, 'users'>`; otherwise `typeof User`, which you already hold |  |
| `make` | const | `out-of-scope` | `db.version(1).stores({ users: 'id, email' })` | Upstream: `make(tableA, tableB)` collects table definitions into a version value |

## You already have this

**The concept is gone; write this instead** (`not-needed`, 2)

- `IndexedDbVersion.Any` → `Version` from `dexie` (the return type of `db.version(n)`)
- `IndexedDbVersion.AnyWithProps` → `Version` from `dexie`

**Not our product area; write this instead** (`out-of-scope`, 5)

- `IndexedDbVersion.IndexedDbVersion` → `db.version(2).stores({ users: 'id, &email, name', orders: '++id, userId' })`
- `IndexedDbVersion.Tables` → `idb`: `StoreNames<Schema>`; Dexie: `db.tables` at run time, `keyof` your database type at compile time
- `IndexedDbVersion.TableWithName` → `db.table('users')` at run time; `AppDb['users']` as a type
- `IndexedDbVersion.SchemaWithName` → `idb`: `StoreValue<Schema, 'users'>`; otherwise `typeof User`, which you already hold
- `IndexedDbVersion.make` → `db.version(1).stores({ users: 'id, email' })`

## Use these instead

A class per schema version, so that version 2 of your to-do list can have a type parameter.

- Nothing to install on the raw API: `indexedDB.open(name, 2)` and `event.oldVersion` in `onupgradeneeded`
- [dexie](https://www.npmjs.com/package/dexie): declarative versions with diffing and `.upgrade(fn)`. Fits because: older versions stay in the file as data, so any old client can migrate forward
- [idb](https://www.npmjs.com/package/idb): `openDB(name, version, { upgrade(db, oldVersion, newVersion, tx) })`. Fits because: imperative, explicit, tiny
- [fake-indexeddb](https://www.npmjs.com/package/fake-indexeddb): run the upgrade path in a test. Fits because: open at version 1, seed, reopen at version 2, assert

## Notes and gaps

- Types follow the newest version only (the `AppDb` type in the `IndexedDbDatabase` recipe). Upstream types every historical version so migrations are checked against the shape they migrate from; with Dexie the upgrade function works on untyped tables (`tx.table('users')`), which is honest about what old data looks like.
- The complete example is in `IndexedDbDatabase`.

---
<!-- file: api/packages/platform/browser/Permissions.md -->

# packages/platform/browser/Permissions → better-effect

Upstream purpose: The Permissions API as a service: one `query` method that returns the permission status for a name, failing with a wrapper error whose reason is either "invalid state" or "type error"; a layer bound to `navigator.permissions`.

Module disposition: platform → `navigator.permissions.query({ name })`, lifted with `airlock` into one or two app-defined `NamedError` failures

Package fate: not needed (`@effect/platform-browser`): no `@better-effect/platform-browser` and no a user-owned browser recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/browser.ts`). Every module is a Web platform API called from an op body (`airlock` + an app-defined `NamedError` failure where a failure is expected); the typed IndexedDB layer is out of scope (Dexie / `idb`); the entry point is `run(op, deps, { signal })` from `@better-effect/core`

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Permissions` | interface | `platform` | `const status = await navigator.permissions.query({ name: 'geolocation' })`; then `status.state` (`'granted' \| 'denied' \| 'prompt'`) and `status.addEventListener('change', …, { signal })` | `Permissions` and `PermissionStatus` from `lib.dom` |
| `PermissionsInvalidStateError` | class | `core` | `class PermissionQueryFailed extends NamedError('PermissionQueryFailed')<{ name: string; cause: unknown }> {}` | `NamedError` from `@better-effect/core`. The platform rejects with an `InvalidStateError` `DOMException` when the document is not fully active |
| `PermissionsTypeError` | class | `core` | `class PermissionUnsupported extends NamedError('PermissionUnsupported')<{ name: string }> {}` | A `TypeError` here means "this browser does not know that permission name" (names differ per engine), which is an expected outcome, so it is a typed failure and not a defect |
| `PermissionsErrorReason` | type | `core` | `type PermissionFailure = PermissionUnsupported \| PermissionQueryFailed` | The union the op declares in `errors` |
| `PermissionsError` | class | `not-needed` | The flat union above; handle with `switch (e.name)` | Failures are flat `NamedError` unions (convention from C20): no wrapper with a `reason` field |
| `Permissions` | const | `not-needed` | `deps: { permissions: Permissions }` wired as `wire({ permissions: () => navigator.permissions })`; or the global | Declare it only when a test needs a fake. No service tags or class-expression services (CC-03, C-07) |
| `layer` | const | `not-needed` | `const queryPermission = (name: PermissionName) => airlock({ classify: (cause) => cause instanceof TypeError ? new PermissionUnsupported({ name }) : new PermissionQueryFailed({ name, cause }) })(() => navigator.permissions.query({ name }))` | No layers (CC-08); the composition root is `wire()`. `airlock` from `@better-effect/core` |

## You already have this

**The platform already does it** (`platform`, 1)

- `Permissions.Permissions (interface)` → `const status = await navigator.permissions.query({ name: 'geolocation' })`; then `status.state` (`'granted' | 'denied' | 'prompt'`) and `status.addEventListener('change', …, { signal })`

**The concept is gone; write this instead** (`not-needed`, 3)

- `Permissions.PermissionsError` → The flat union above; handle with `switch (e.name)`
- `Permissions.Permissions (const)` → `deps: { permissions: Permissions }` wired as `wire({ permissions: () => navigator.permissions })`; or the global
- `Permissions.layer` → `const queryPermission = (name: PermissionName) => airlock({ classify: (cause) => cause instanceof TypeError ? new PermissionUnsupported({ name }) : new PermissionQueryFailed({ name, cause }) })(() => navigator.permissions.query({ name }))`

**In `@better-effect/core`** (`core`, 3)

- `Permissions.PermissionsInvalidStateError` → `class PermissionQueryFailed extends NamedError('PermissionQueryFailed')<{ name: string; cause: unknown }> {}`
- `Permissions.PermissionsTypeError` → `class PermissionUnsupported extends NamedError('PermissionUnsupported')<{ name: string }> {}`
- `Permissions.PermissionsErrorReason` → `type PermissionFailure = PermissionUnsupported | PermissionQueryFailed`

## Use these instead

One method, four error-related exports. The ratio is the feature.

- Nothing to install: `navigator.permissions` (windows and workers)

## Notes and gaps

- `PermissionName` in `lib.dom` is narrower than what engines accept (`'clipboard-read'`, `'camera'`, `'microphone'` vary); cast the name where the engine supports more, and expect `PermissionUnsupported` elsewhere.
- Querying a permission never prompts the user; calling the feature does. A "denied" state is a value, not a failure.
- A generic `DOMException` → tag mapper is Q-C17-01 (asked for crypto, already recorded); the same answer would cover Clipboard, Geolocation, Permissions and IndexedDB.
- Target docs page (new, proposed name): "Browser APIs: use the platform", section "Permissions (upstream `Permissions`)".

---
<!-- file: api/packages/platform/browser/index.md -->

# packages/platform/browser/index → better-effect

Upstream purpose: Entry point of `@effect/platform-browser`: re-exports its seventeen modules as namespaces. Together they bind upstream's platform services to browser APIs (Web Crypto, `fetch` and XHR, Web Storage and IndexedDB, WebSocket, workers, DOM events) and add service wrappers for Clipboard, Geolocation and Permissions plus a typed IndexedDB database layer with migrations and a query builder.

Module disposition: not-needed → the browser itself: Web APIs called from op bodies, lifted with `airlock` where a failure is expected; `run(op, deps, { signal })` from `@better-effect/core` as the entry point; a client-side database library (Dexie, `idb`) where upstream had its IndexedDB layer

Package fate: not needed (`@effect/platform-browser`): no `@better-effect/platform-browser` and no a user-owned browser recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/browser.ts`). Every module is a Web platform API called from an op body (`airlock` + an app-defined `NamedError` failure where a failure is expected); the typed IndexedDB layer is out of scope (Dexie / `idb`); the entry point is `run(op, deps, { signal })` from `@better-effect/core`. Per module: 4 not needed (crypto, key-value store, persistence, this index), 8 platform (HTTP client, socket, stream, worker, worker runner, clipboard, geolocation, permissions, IndexedDb primitives counted with them makes 9), 1 core (`run`), 4 out of scope (typed IndexedDB database, query builder, table, version)

## Exports (17)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `BrowserCrypto` | namespace-re-export | `not-needed` | `crypto.subtle`, `crypto.getRandomValues` called directly | See `BrowserCrypto`: ten layers, nothing to provide |
| `BrowserHttpClient` | namespace-re-export | `platform` | `deps: { fetch: typeof fetch }`; `XMLHttpRequest` only for upload progress | See `BrowserHttpClient` |
| `BrowserKeyValueStore` | namespace-re-export | `not-needed` | `wire({ store: () => storageKeyValueStore(localStorage) })` or an `idb-keyval` store behind your own port | See `BrowserKeyValueStore` (C25: KV is an app port) |
| `BrowserPersistence` | namespace-re-export | `not-needed` | `wire({ users: () => idbStore<User>('users') })`: `{ value, expires }` records in IndexedDB | See `BrowserPersistence` (Q-C11-03 for the tier under `memo`) |
| `BrowserRuntime` | namespace-re-export | `core` | `await run(main, deps, { signal: leaving.signal })` with `leaving` aborted on `pagehide` | See `BrowserRuntime`; `run` from `@better-effect/core` |
| `BrowserSocket` | namespace-re-export | `platform` | `new WebSocket(url, protocols)` | See `BrowserSocket` |
| `BrowserStream` | namespace-re-export | `platform` | `window.addEventListener(type, handler, { signal })`, or a `ReadableStream` around it | See `BrowserStream` (Q-P03-01 for a shipped constructor) |
| `BrowserWorker` | namespace-re-export | `platform` | `new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })` plus an RPC-over-`postMessage` library | See `BrowserWorker` |
| `BrowserWorkerRunner` | namespace-re-export | `platform` | `self.onmessage = …` or `new RPCHandler(router).upgrade(self)` | See `BrowserWorkerRunner` |
| `Clipboard` | namespace-re-export | `platform` | `navigator.clipboard.writeText(text)` lifted with `airlock` | See `Clipboard` |
| `Geolocation` | namespace-re-export | `platform` | `navigator.geolocation` behind a promise and a `ReadableStream` | See `Geolocation` |
| `IndexedDb` | namespace-re-export | `platform` | `indexedDB`, `IDBKeyRange` globals | See `IndexedDb` |
| `IndexedDbDatabase` | namespace-re-export | `out-of-scope` | `const db = new Dexie('app'); db.version(1).stores({ users: 'id, email' })` | See `IndexedDbDatabase`: a client-side database library is not a better-effect area |
| `IndexedDbQueryBuilder` | namespace-re-export | `out-of-scope` | `await db.users.where('email').equals(email).first()` | See `IndexedDbQueryBuilder` |
| `IndexedDbTable` | namespace-re-export | `out-of-scope` | `users: '++id, email'` in the stores map, typed as `EntityTable<User, 'id'>` | See `IndexedDbTable` |
| `IndexedDbVersion` | namespace-re-export | `out-of-scope` | `db.version(2).stores({ … }).upgrade((tx) => …)` | See `IndexedDbVersion` |
| `Permissions` | namespace-re-export | `platform` | `await navigator.permissions.query({ name: 'geolocation' })` | See `Permissions` |

## You already have this

**The platform already does it** (`platform`, 9)

- `platform-browser.BrowserHttpClient` → `deps: { fetch: typeof fetch }`; `XMLHttpRequest` only for upload progress
- `platform-browser.BrowserSocket` → `new WebSocket(url, protocols)`
- `platform-browser.BrowserStream` → `window.addEventListener(type, handler, { signal })`, or a `ReadableStream` around it
- `platform-browser.BrowserWorker` → `new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })` plus an RPC-over-`postMessage` library
- `platform-browser.BrowserWorkerRunner` → `self.onmessage = …` or `new RPCHandler(router).upgrade(self)`
- `platform-browser.Clipboard` → `navigator.clipboard.writeText(text)` lifted with `airlock`
- `platform-browser.Geolocation` → `navigator.geolocation` behind a promise and a `ReadableStream`
- `platform-browser.IndexedDb` → `indexedDB`, `IDBKeyRange` globals
- `platform-browser.Permissions` → `await navigator.permissions.query({ name: 'geolocation' })`

**The concept is gone; write this instead** (`not-needed`, 3)

- `platform-browser.BrowserCrypto` → `crypto.subtle`, `crypto.getRandomValues` called directly
- `platform-browser.BrowserKeyValueStore` → `wire({ store: () => storageKeyValueStore(localStorage) })` or an `idb-keyval` store behind your own port
- `platform-browser.BrowserPersistence` → `wire({ users: () => idbStore<User>('users') })`: `{ value, expires }` records in IndexedDB

**Not our product area; write this instead** (`out-of-scope`, 4)

- `platform-browser.IndexedDbDatabase` → `const db = new Dexie('app'); db.version(1).stores({ users: 'id, email' })`
- `platform-browser.IndexedDbQueryBuilder` → `await db.users.where('email').equals(email).first()`
- `platform-browser.IndexedDbTable` → `users: '++id, email'` in the stores map, typed as `EntityTable<User, 'id'>`
- `platform-browser.IndexedDbVersion` → `db.version(2).stores({ … }).upgrade((tx) => …)`

**In `@better-effect/core`** (`core`, 1)

- `platform-browser.BrowserRuntime` → `await run(main, deps, { signal: leaving.signal })` with `leaving` aborted on `pagehide`

## Use these instead

A package that implements the browser platform for the browser. The browser had been implementing it for some time.

- Nothing to install: the Web platform (`fetch`, `crypto`, `WebSocket`, `Worker`, `localStorage`, `indexedDB`, `navigator.*`)
- [dexie](https://www.npmjs.com/package/dexie): IndexedDB with versioned schemas, indexes, queries and live queries. Fits because: replaces the four `IndexedDb*` modules; promise-based, lift with `airlock`
- [idb-keyval](https://www.npmjs.com/package/idb-keyval): key-value storage over IndexedDB. Fits because: replaces the KV and persistence layers behind a three-method port
- [@orpc/server](https://www.npmjs.com/package/@orpc/server): typed calls to and from workers over `MessagePort`. Fits because: replaces the worker protocol; same contract style as the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)

## Notes and gaps

- Package fate, stated once for the batches that follow (C33 to C35): `@effect/platform-browser` is not needed and gets no `@better-effect/*` counterpart. This matches the decision already taken from the v4 docs pages (P01 to P03): the three platform packages disappear, and only `runMain` survives, in the proposed the process-main recipe (`airlocks/main.ts`). A browser page has no process, so even that one does not apply here; `run` from `@better-effect/core` is the entry point.
- Why no recipe: C-02 says better-effect runs unchanged in browsers, and `@better-effect/core` already speaks the browser's own vocabulary (`AbortSignal`, promises, `ReadableStream`, `using`). A recipe would re-export globals.
- What users lose and where it went: typed failures for browser APIs are app-defined `NamedError` classes (three to five lines each, shown per module); the typed IndexedDB layer is a library choice; reactive queries are the library's live queries or a front-end state library (C26: reactivity → out-of-scope).
- Target docs: a new page, proposed name "Browser APIs: use the platform" (Clipboard, Geolocation, Permissions, IndexedDB, Web Storage), plus sections in existing pages named in each module file ("Running ops", "Streams", "Concurrency and cancellation", "Batching and caching", the HTTP client page, "Cryptography: use the platform"). Every upstream module name appears in a heading, per the "pages never vanish" rule.
- Recommended telemetry setup in browsers (a fetch-only runtime from the SDK's point of view) is Q-C24-02, already recorded.

---
<!-- file: api/packages/platform/bun/BunAddressResolver.md -->

# packages/platform/bun/BunAddressResolver → better-effect

Upstream purpose: Re-exports the shared Node address resolver for Bun: the layer that turns an endpoint (host name, IP literal, zoned IPv6, Unix path) into concrete socket addresses using the system resolver.

Module disposition: platform → `lookup(host, { all: true })` from `node:dns/promises` (works in Bun); usually nothing, because `Bun.connect({ hostname, port })` and `net.connect({ host, port })` resolve names themselves (C23: `net/AddressResolver` → platform)

Package fate: not needed (`@effect/platform-bun`): no the process-main recipe (`airlocks/main.ts`). Bun runs the `node:*` modules and the Web standards the other batches already map to (C09 to C12, C22, C23); the server is `Bun.serve({ fetch: app.fetch })` with the framework behind the Hono recipe (`airlocks/hono.ts`); the one surviving export is `runMain`, which is the already-proposed `runMain` in the process-main recipe (`airlocks/main.ts`). This is the fate stated once in `packages/platform/bun/index` (batch C33) and followed here unchanged; whether `runMain` is the single entry point for Node, Bun and Deno is Q-C33-01 (recorded in C33 `BunRuntime`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `*` (all 1 re-exported symbols) | star-re-export | `platform` | `const addrs = await lookup(host, { all: true, family: 0 })` from `node:dns/promises`; Bun-native: `await Bun.dns.lookup(host, { family: 4 })` | Star re-export of the node-shared `NodeAddressResolver` (1 export, `layer`; rows in C34). No layers (CC-08); the composition root is `wire()` |

## You already have this

**The platform already does it** (`platform`, 1)

- `BunAddressResolver.*` → `const addrs = await lookup(host, { all: true, family: 0 })` from `node:dns/promises`; Bun-native: `await Bun.dns.lookup(host, { family: 4 })`

## Use these instead

A file whose entire content is "see the other package". On that we agree.

- Nothing to install: `node:dns/promises`, `node:net` (`isIP`), or `Bun.dns.lookup`
- [ipaddr.js](https://www.npmjs.com/package/ipaddr.js): parse and classify IP addresses (ranges, IPv4-mapped, zone ids). Fits because: plain functions on strings; only when you compute with addresses
- [cacheable-lookup](https://www.npmjs.com/package/cacheable-lookup): cached DNS lookups honouring TTLs. Fits because: drop-in `lookup` function for `net` / `http` agents

## Notes and gaps

- The single re-exported symbol is a layer; its row lives with the node-shared module in batch C34. Here it is covered by the rule row `#*`.
- Bun implements `node:dns` and `node:net`, so the C23 answer for `effect/net` applies unchanged.

---
<!-- file: api/packages/platform/bun/BunChildProcessSpawner.md -->

# packages/platform/bun/BunChildProcessSpawner → better-effect

Upstream purpose: Re-exports the shared Node child-process spawner for Bun: the layer that implements upstream's process service, and a helper (with its result type) that flattens a tree of piped commands into an ordered list of commands with their pipe settings.

Module disposition: platform → `Bun.spawn(cmd, { signal })` or `spawn` from `node:child_process` (both work in Bun), lifted with `airlock`; a process library (`execa`, `tinyexec`) for pipelines and nicer errors

Package fate: not needed (`@effect/platform-bun`): no the process-main recipe (`airlocks/main.ts`). Bun runs the `node:*` modules and the Web standards the other batches already map to (C09 to C12, C22, C23); the server is `Bun.serve({ fetch: app.fetch })` with the framework behind the Hono recipe (`airlocks/hono.ts`); the one surviving export is `runMain`, which is the already-proposed `runMain` in the process-main recipe (`airlocks/main.ts`). This is the fate stated once in `packages/platform/bun/index` (batch C33) and followed here unchanged; whether `runMain` is the single entry point for Node, Bun and Deno is Q-C33-01 (recorded in C33 `BunRuntime`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `flattenCommand` | re-export | `platform` | A pipeline is written directly: `await Bun.$`…`` template (`await $`git log --oneline \| head -5`.text()`), or `await execa('git', ['log', '--oneline']).pipe('head', ['-5'])` | Re-export from node-shared. Upstream models commands as a tree and flattens it before spawning; with a shell template or `v.pipe()` there is no tree |
| `FlattenedPipeline` | re-export | `not-needed` | `string[][]` if you ever build one by hand: `[['git', 'log'], ['head', '-5']]` | Re-export from node-shared. The result type of the helper above |
| `layer` | re-export | `not-needed` | Nothing to wire: `Bun.spawn(['git', 'status'], { signal })` in the op body; declare `deps: { exec: (cmd: string, args: string[]) => Promise<string> }` only where tests must fake it | Re-export from node-shared. No layers (CC-08); the composition root is `wire()` |

## You already have this

**The platform already does it** (`platform`, 1)

- `BunChildProcessSpawner.flattenCommand` → A pipeline is written directly: `await Bun.$`…`` template (`await $`git log --oneline | head -5`.text()`), or `await execa('git', ['log', '--oneline']).pipe('head', ['-5'])`

**The concept is gone; write this instead** (`not-needed`, 2)

- `BunChildProcessSpawner.FlattenedPipeline` → `string[][]` if you ever build one by hand: `[['git', 'log'], ['head', '-5']]`
- `BunChildProcessSpawner.layer` → Nothing to wire: `Bun.spawn(['git', 'status'], { signal })` in the op body; declare `deps: { exec: (cmd: string, args: string[]) => Promise<string> }` only where tests must fake it

## Use these instead

Three re-exports from another package, which itself wraps `child_process`, which Bun re-implements. It is wrappers most of the way down.

- Nothing to install: `Bun.spawn`, `Bun.$`, or `node:child_process`
- [execa](https://www.npmjs.com/package/execa): run processes with promises, pipelines, streams and good error messages. Fits because: takes `cancelSignal`; `.pipe()` replaces the command tree; runs on Node, Bun and Deno
- [tinyexec](https://www.npmjs.com/package/tinyexec): minimal `exec` with promise and async-iterator output. Fits because: tiny, takes `signal`; enough for most build and CLI scripts

Run a command from an op, with cancellation and a typed failure:

```ts reference
class CommandFailed extends NamedError("CommandFailed")<{ command: string; exitCode: number | null; stderr: string }> {}

const git = (...args: string[]) =>
  op<{ errors: CommandFailed }>('git')(async ({ signal, fail }) => {
    const proc = Bun.spawn(["git", ...args], { signal, stdout: "pipe", stderr: "pipe" });
    const [stdout, stderr, exitCode] = await Promise.all([proc.stdout.text(), proc.stderr.text(), proc.exited]);
    return exitCode === 0 ? stdout : fail(new CommandFailed({ command: "git", exitCode, stderr }));
  });
```

Portable spelling (Node, Bun, Deno): `await execa("git", args, { cancelSignal: signal })`.

## Notes and gaps

- Coherent with C30 (`process/*` → platform): the runtime's spawn function inside an op with the op's `signal`, exit status as the typed failure `CommandFailed` (C30's name), `execa` / `tinyexec` as picks. Whether the process-main recipe (`airlocks/main.ts`) ships an `exec` helper is Q-C30-01 (user-owned, already recorded; working assumption: recipe). On Bun the portable `node:child_process` recipe from C30 works unchanged; `Bun.spawn` is the optional native spelling.
- `Bun.$` escapes interpolated values; a string concatenated into a shell command by hand is not escaped. Prefer argument arrays.
- Target docs page: "Files, paths and terminals: use the runtime", section "Child processes (upstream `ChildProcessSpawner`)".

---
<!-- file: api/packages/platform/bun/BunClusterHttp.md -->

# packages/platform/bun/BunClusterHttp → better-effect

Upstream purpose: Ready-made cluster node wiring for Bun over HTTP or WebSocket: a layer that starts the Bun HTTP server on the runner's configured listen address, and one that assembles transport, serialization (binary or NDJSON), message and runner storage (in-memory, SQL or bring-your-own), runner health checks (ping or Kubernetes) and sharding settings from the environment, with a client-only mode.

Module disposition: out-of-scope → no cluster in better-effect (C15, C16): a durable-execution or queue platform chosen by the application; on Bun its worker or endpoint is started from the entry file and its handlers call `unwrap(await run(op, deps))`

Package fate: not needed (`@effect/platform-bun`): no the process-main recipe (`airlocks/main.ts`). Bun runs the `node:*` modules and the Web standards the other batches already map to (C09 to C12, C22, C23); the server is `Bun.serve({ fetch: app.fetch })` with the framework behind the Hono recipe (`airlocks/hono.ts`); the one surviving export is `runMain`, which is the already-proposed `runMain` in the process-main recipe (`airlocks/main.ts`). This is the fate stated once in `packages/platform/bun/index` (batch C33) and followed here unchanged; whether `runMain` is the single entry point for Node, Bun and Deno is Q-C33-01 (recorded in C33 `BunRuntime`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layerK8sHttpClient` | re-export | `out-of-scope` | `const kc = new KubeConfig(); kc.loadFromCluster(); const core = kc.makeApiClient(CoreV1Api)` from `@kubernetes/client-node` | Re-export from `BunClusterSocket`. `loadFromCluster()` reads the service-account token and CA certificate (C15: `K8sHttpClient` → out-of-scope) |
| `layerHttpServer` | const | `out-of-scope` | `const server = Bun.serve({ hostname, port, fetch: app.fetch })`, or the platform SDK's own listener: `restate.endpoint().bind(counter).listen(9080)` | Upstream takes host and port from its sharding settings and dies when no address is configured. Here they are two fields of your own settings record (`@better-effect/config`) |
| `layer` | const | `out-of-scope` | `const worker = new Worker('emails', async (job) => unwrap(await run(sendEmail(job.data), deps)), { connection })` (BullMQ); or `restate.endpoint().bind(counter).listen(9080)` | Transport, serialization, storage and health checks are the chosen platform's job (C16: `HttpRunner`, `MessageStorage`, `RunnerHealth` → out-of-scope). Client-only mode is "create the SDK client and no worker" |

## You already have this

**Not our product area; write this instead** (`out-of-scope`, 3)

- `BunClusterHttp.layerK8sHttpClient` → `const kc = new KubeConfig(); kc.loadFromCluster(); const core = kc.makeApiClient(CoreV1Api)` from `@kubernetes/client-node`
- `BunClusterHttp.layerHttpServer` → `const server = Bun.serve({ hostname, port, fetch: app.fetch })`, or the platform SDK's own listener: `restate.endpoint().bind(counter).listen(9080)`
- `BunClusterHttp.layer` → `const worker = new Worker('emails', async (job) => unwrap(await run(sendEmail(job.data), deps)), { connection })` (BullMQ); or `restate.endpoint().bind(counter).listen(9080)`

## Use these instead

One function with seven options that returns a layer with a conditional type for its requirements. Somewhere inside, a web server starts.

- [@restatedev/restate-sdk](https://www.npmjs.com/package/@restatedev/restate-sdk): durable handlers and virtual objects (keyed, single-writer state). Fits because: the closest match to entities; handlers are async functions that call `unwrap(await run(op, deps))`
- [@temporalio/client](https://www.npmjs.com/package/@temporalio/client): durable workflows and activities. Fits because: activities run ops with a cancellation signal (C31)
- [bullmq](https://www.npmjs.com/package/bullmq): Redis-backed job queues and workers. Fits because: when "cluster" meant "several processes take work from one queue"; runs on Bun

## Notes and gaps

- Coherent with C15 and C16: cluster is out of scope, DL-05 delegates durable execution. Nothing Bun-specific remains once the cluster is gone; the two Bun facts are that `Bun.serve` hosts the endpoint and that the SDKs above run on Bun (check each SDK's runtime notes before relying on it).
- Graceful stop: `runMain` from the process-main recipe (`airlocks/main.ts`) aborts the signal on SIGTERM; the entry op then awaits `worker.close()` (C16 `RunnerServer.layer`, same pattern). Bun support of that package is Q-C33-01 (C33).
- Target docs page: the out-of-scope page for clusters named in C15 ("Clusters and actors: bring a durable platform"), with one line "on Bun (upstream `BunClusterHttp`, `BunClusterSocket`)".

---
<!-- file: api/packages/platform/bun/BunClusterSocket.md -->

# packages/platform/bun/BunClusterSocket → better-effect

Upstream purpose: The same cluster node wiring for Bun over raw sockets: re-exports of the socket client protocol and socket server layers, a layer function with the storage / health / serialization options, and a Kubernetes HTTP client layer that trusts the service-account CA certificate when it is present.

Module disposition: out-of-scope → no cluster in better-effect (C15, C16): the platform's own transport and client SDK; nothing to configure in application code

Package fate: not needed (`@effect/platform-bun`): no the process-main recipe (`airlocks/main.ts`). Bun runs the `node:*` modules and the Web standards the other batches already map to (C09 to C12, C22, C23); the server is `Bun.serve({ fetch: app.fetch })` with the framework behind the Hono recipe (`airlocks/hono.ts`); the one surviving export is `runMain`, which is the already-proposed `runMain` in the process-main recipe (`airlocks/main.ts`). This is the fate stated once in `packages/platform/bun/index` (batch C33) and followed here unchanged; whether `runMain` is the single entry point for Node, Bun and Deno is Q-C33-01 (recorded in C33 `BunRuntime`)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layerClientProtocol` | re-export | `out-of-scope` | The SDK client: `const queue = new Queue('emails', { connection }); await queue.add('welcome', { userId })` | Re-export from node-shared. You do not write node-to-node RPC (C16 `SocketRunner`) |
| `layerSocketServer` | re-export | `out-of-scope` | Nothing to listen on: workers poll the queue or the platform calls your endpoint | Re-export from node-shared. A raw TCP listener, when you do need one on Bun: `Bun.listen({ hostname, port, socket: { data(socket, chunk) { … } } })` |
| `layer` | const | `out-of-scope` | `const worker = new Worker('emails', async (job) => unwrap(await run(sendEmail(job.data), deps)), { connection })`; client-only: create the `Queue` and no `Worker` | Same options as `BunClusterHttp.layer` minus the transport choice; same answer |
| `layerK8sHttpClient` | const | `out-of-scope` | `const kc = new KubeConfig(); kc.loadFromCluster(); const pods = await kc.makeApiClient(CoreV1Api).listNamespacedPod({ namespace })` | Upstream builds a `fetch` client with the cluster CA when the certificate file exists. The official client does that and the token handling. With plain `fetch` on Bun: `fetch(url, { tls: { ca: Bun.file(caPath) } })` |

## You already have this

**Not our product area; write this instead** (`out-of-scope`, 4)

- `BunClusterSocket.layerClientProtocol` → The SDK client: `const queue = new Queue('emails', { connection }); await queue.add('welcome', { userId })`
- `BunClusterSocket.layerSocketServer` → Nothing to listen on: workers poll the queue or the platform calls your endpoint
- `BunClusterSocket.layer` → `const worker = new Worker('emails', async (job) => unwrap(await run(sendEmail(job.data), deps)), { connection })`; client-only: create the `Queue` and no `Worker`
- `BunClusterSocket.layerK8sHttpClient` → `const kc = new KubeConfig(); kc.loadFromCluster(); const pods = await kc.makeApiClient(CoreV1Api).listNamespacedPod({ namespace })`

## Use these instead

A custom node-to-node socket protocol, so that your business logic can have distributed-systems problems of its own.

- [@restatedev/restate-sdk](https://www.npmjs.com/package/@restatedev/restate-sdk): durable handlers and virtual objects (keyed, single-writer state). Fits because: the closest match to entities; handlers are async functions that call `unwrap(await run(op, deps))`
- [@temporalio/client](https://www.npmjs.com/package/@temporalio/client): durable workflows and activities. Fits because: activities run ops with a cancellation signal (C31)
- [@kubernetes/client-node](https://www.npmjs.com/package/@kubernetes/client-node): Kubernetes API client (pods, readiness, watches). Fits because: promise-based; `loadFromCluster()` handles the service-account token and CA

## Notes and gaps

- See `BunClusterHttp` for the stance and the docs target.
- Health checks by pod readiness are the orchestrator's probes (C16 `RunnerHealth`); a hand-written check is `retry(timeout(ping, 2_000), { times: 3 })`.

---
<!-- file: api/packages/platform/bun/BunCrypto.md -->

# packages/platform/bun/BunCrypto → better-effect

Upstream purpose: Re-exports the shared Node crypto layers for Bun: the ten layers that bind upstream's crypto services (random, digest, MAC, KDF, AEAD, cipher, signature, key agreement, key wrap, all) to `node:crypto` / Web Crypto.

Module disposition: not-needed → `globalThis.crypto` (Web Crypto) and `node:crypto`, both present in Bun, called directly from op bodies (C17: `crypto/index` → platform); nothing to provide

Package fate: not needed (`@effect/platform-bun`): no the process-main recipe (`airlocks/main.ts`). Bun runs the `node:*` modules and the Web standards the other batches already map to (C09 to C12, C22, C23); the server is `Bun.serve({ fetch: app.fetch })` with the framework behind the Hono recipe (`airlocks/hono.ts`); the one surviving export is `runMain`, which is the already-proposed `runMain` in the process-main recipe (`airlocks/main.ts`). This is the fate stated once in `packages/platform/bun/index` (batch C33) and followed here unchanged; whether `runMain` is the single entry point for Node, Bun and Deno is Q-C33-01 (recorded in C33 `BunRuntime`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `*` (all 10 re-exported symbols) | star-re-export | `not-needed` | Nothing to wire: `const hash = await crypto.subtle.digest('SHA-256', data)`; `const key = randomBytes(32)` from `node:crypto`; passwords on Bun: `await Bun.password.hash(pw)` | Star re-export of the node-shared `NodeCrypto` (10 layers; rows in C34, same ten names as `BrowserCrypto` in this batch). No layers (CC-08); the composition root is `wire()` |

## You already have this

**The concept is gone; write this instead** (`not-needed`, 1)

- `BunCrypto.*` → Nothing to wire: `const hash = await crypto.subtle.digest('SHA-256', data)`; `const key = randomBytes(32)` from `node:crypto`; passwords on Bun: `await Bun.password.hash(pw)`

## Use these instead

Ten layers, re-exported, to inform Bun that it ships a crypto module.

- Nothing to install: `crypto.subtle`, `node:crypto`; Bun extras `Bun.CryptoHasher` and `Bun.password.hash` (Argon2id, bcrypt)
- [@noble/hashes](https://www.npmjs.com/package/@noble/hashes): portable hashes and KDFs (BLAKE3, Argon2id, scrypt). Fits because: same code on Bun, Node, Deno and browsers
- [jose](https://www.npmjs.com/package/jose): JWT / JWS / JWE over Web Crypto. Fits because: promise-based; works on every C-02 runtime

## Notes and gaps

- The ten re-exported symbols are layers; their rows live with the node-shared module in batch C34 and, with identical names, in `BrowserCrypto` here. This module is covered by the rule row `#*`.
- `Bun.password` and `Bun.CryptoHasher` are Bun-only; code that must also run on Node uses `node:crypto` (`scrypt`, `createHash`) or `@noble/hashes`.

---
<!-- file: api/packages/platform/bun/BunDatagramSocket.md -->

# packages/platform/bun/BunDatagramSocket → better-effect

Upstream purpose: UDP for Bun behind upstream's datagram-socket service: open and bind a socket (family, reuse flags, broadcast, TTL, multicast settings, optional connected peer, receive-buffer policy, error callback) or adopt an existing Bun UDP socket, with host names resolved when the socket opens; plus the option types and a layer.

Module disposition: platform → `createSocket` from `node:dgram` (Node, Bun, Deno) with `on(socket, 'message', { signal })` from `node:events`, or `Bun.udpSocket({ port, socket: { data } })` when only Bun matters

Package fate: not needed (`@effect/platform-bun`): no the process-main recipe (`airlocks/main.ts`). Bun runs the `node:*` modules and the Web standards the other batches already map to (C09 to C12, C22, C23); the server is `Bun.serve({ fetch: app.fetch })` with the framework behind the Hono recipe (`airlocks/hono.ts`); the one surviving export is `runMain`, which is the already-proposed `runMain` in the process-main recipe (`airlocks/main.ts`). This is the fate stated once in `packages/platform/bun/index` (batch C33) and followed here unchanged; whether `runMain` is the single entry point for Node, Bun and Deno is Q-C33-01 (recorded in C33 `BunRuntime`)

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Endpoint` | interface | `platform` | `{ address: string; port: number }`: the same pair `socket.send(msg, port, address)` takes and `rinfo` reports | A plain object. Host names are resolved by `dgram` on send (or once, with `lookup`, if you want a fixed peer) |
| `BindOptions` | interface | `platform` | `socket.bind({ port: 41234, address: '0.0.0.0' })` (`BindOptions` from `node:dgram`); Bun: `Bun.udpSocket({ hostname, port })` | Port 0 or omitted means "any free port"; read it back with `socket.address().port` |
| `AdoptOptions` | interface | `not-needed` | Use the socket you already hold: `socket.on('message', handler)` | Options for wrapping an existing socket in the upstream service; without the service there is nothing to adopt |
| `Options` | type | `platform` | `createSocket({ type: 'udp6', reuseAddr: true, reusePort: true, ipv6Only: true, recvBufferSize, signal })`, then `socket.setBroadcast(true)`, `setTTL(n)`, `setMulticastTTL(n)`, `setMulticastLoopback(false)`, `setMulticastInterface(addr)`, `connect(port, host)` | `SocketOptions` from `node:dgram` plus setter calls after bind. Upstream's receive-buffer policy (how many datagrams to queue for a slow reader) is the `highWaterMark` of `on(…)`, or a bounded `channel` from `@better-effect/sync` (C30) |
| `UdpSocket` | type | `platform` | `Socket` from `node:dgram`; Bun-native: `Awaited<ReturnType<typeof Bun.udpSocket>>` | The socket type of the API you chose |
| `make` | const | `platform` | `const socket = createSocket({ type: 'udp4', signal }); socket.bind(41234); for await (const [msg, rinfo] of on(socket, 'message', { signal })) …` (recipe below) | Passing the op's `signal` closes the socket on cancellation (CC-02) |
| `fromUdpSocket` | const | `not-needed` | Nothing to convert: `const socket = await Bun.udpSocket({ port, socket: { data(sock, buf, port, addr) { … } } })` is already usable | Adopts a Bun socket into the upstream service |
| `layer` | const | `not-needed` | `wire({ udp: () => createSocket('udp4') })` when several ops share one socket; otherwise open it in the op | No layers (CC-08); the composition root is `wire()`. Close in the wire disposer (CC-05) |

## You already have this

**The platform already does it** (`platform`, 5)

- `BunDatagramSocket.Endpoint` → `{ address: string; port: number }`: the same pair `socket.send(msg, port, address)` takes and `rinfo` reports
- `BunDatagramSocket.BindOptions` → `socket.bind({ port: 41234, address: '0.0.0.0' })` (`BindOptions` from `node:dgram`); Bun: `Bun.udpSocket({ hostname, port })`
- `BunDatagramSocket.Options` → `createSocket({ type: 'udp6', reuseAddr: true, reusePort: true, ipv6Only: true, recvBufferSize, signal })`, then `socket.setBroadcast(true)`, `setTTL(n)`, `setMulticastTTL(n)`, `setMulticastLoopback(false)`, `setMulticastInterface(addr)`, `connect(port, host)`
- `BunDatagramSocket.UdpSocket` → `Socket` from `node:dgram`; Bun-native: `Awaited<ReturnType<typeof Bun.udpSocket>>`
- `BunDatagramSocket.make` → `const socket = createSocket({ type: 'udp4', signal }); socket.bind(41234); for await (const [msg, rinfo] of on(socket, 'message', { signal })) …` (recipe below)

**The concept is gone; write this instead** (`not-needed`, 3)

- `BunDatagramSocket.AdoptOptions` → Use the socket you already hold: `socket.on('message', handler)`
- `BunDatagramSocket.fromUdpSocket` → Nothing to convert: `const socket = await Bun.udpSocket({ port, socket: { data(sock, buf, port, addr) { … } } })` is already usable
- `BunDatagramSocket.layer` → `wire({ udp: () => createSocket('udp4') })` when several ops share one socket; otherwise open it in the op

## Use these instead

Six hundred lines to send a packet that, by design, may not arrive.

- Nothing to install: `node:dgram`, or `Bun.udpSocket`
- [ipaddr.js](https://www.npmjs.com/package/ipaddr.js): validate and classify addresses (multicast ranges, scope ids) before binding. Fits because: pure functions; the only part of the upstream option handling you might miss

Bind, receive as an async iterator, send, and close with the op:

```ts reference
import { createSocket } from "node:dgram";
import { on } from "node:events";

// The error classes and classifiers come from the "Error classification" example of the `DatagramSocket` page.

const listen = (port: number, handle: (msg: Buffer, from: { address: string; port: number }) => void) =>
  op<{ errors: DatagramSocketOpenError }>('bindSocket')(async ({ signal, use }) => {
    const socket = createSocket({ type: "udp4", reuseAddr: true, signal }); // abort closes the socket
    await use(airlock({ classify: (cause) => toDatagramSocketOpenError(cause) })(() => new Promise<void>((resolve, reject) => { socket.once("error", reject); socket.bind(port, resolve); })));
    socket.setBroadcast(true);
    try {
      for await (const [msg, rinfo] of on(socket, "message", { signal })) handle(msg, rinfo);
    } catch (e) {
      if (!signal.aborted) throw e;
    }
  });

// send: await new Promise<void>((resolve, reject) => socket.send(bytes, 41234, "192.0.2.10", (error) => (error ? reject(error) : resolve()))) lifted with toDatagramSocketWriteError(cause, { host, port }) into DatagramSocketWriteError
```

## Notes and gaps

- Coherent with C30 (`socket/DatagramSocket` → `node:dgram`, packets as an async iterable with `on(sock, 'message', { signal })`, a `channel` from `@better-effect/sync` when the consumer can fall behind). Failure classes are C30's: `DatagramSocketOpenError`, `DatagramSocketWriteError`, `DatagramSocketReadError`, `DatagramSocketClosedError`.
- `node:dgram` is the portable choice (C-02: Node ≥ 24, Bun, Deno). `Bun.udpSocket` is faster and has `sendMany`, at the cost of running only on Bun.
- Upstream resolves a host-name peer once when the socket opens and handles IPv6 zone ids itself. `dgram` resolves on each send unless you `connect()`; zone ids go in the address string (`fe80::1%eth0`).
- UDP has no backpressure and no delivery guarantee: a typed "send failed" covers local errors only.
- Target docs page: "Streams", section "Sockets (upstream `Socket`, `DatagramSocket`, `BunDatagramSocket`)".

---
<!-- file: api/packages/platform/bun/BunDns.md -->

# packages/platform/bun/BunDns → better-effect

Upstream purpose: DNS for Bun behind upstream's DNS service: address lookup through Bun's system resolver, record queries through the shared Node resolver (configurable servers, timeout, tries) that lives as long as its scope; a default layer and one that reads the options from configuration.

Module disposition: platform → `node:dns/promises` (`lookup`, `resolve*`, `Resolver`), which Bun implements, lifted with `airlock` into a `NamedError` `DnsError` built by `toDnsError(hostname)` (C23: `net/Dns` → platform); `Bun.dns.lookup` when only Bun matters

Package fate: not needed (`@effect/platform-bun`): no the process-main recipe (`airlocks/main.ts`). Bun runs the `node:*` modules and the Web standards the other batches already map to (C09 to C12, C22, C23); the server is `Bun.serve({ fetch: app.fetch })` with the framework behind the Hono recipe (`airlocks/hono.ts`); the one surviving export is `runMain`, which is the already-proposed `runMain` in the process-main recipe (`airlocks/main.ts`). This is the fate stated once in `packages/platform/bun/index` (batch C33) and followed here unchanged; whether `runMain` is the single entry point for Node, Bun and Deno is Q-C33-01 (recorded in C33 `BunRuntime`)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Options` | re-export | `platform` | `ResolverOptions` from `node:dns` (`{ timeout: 2_000, tries: 2 }`) plus `resolver.setServers(['1.1.1.1', '[2606:4700:4700::1111]:53'])` | Re-export from node-shared: servers, timeout, tries |
| `make` | const | `platform` | `const resolver = new Resolver({ timeout: 2_000, tries: 2 }); const mx = await resolver.resolveMx('example.com')`; addresses: `await lookup(host, { all: true })`; Bun-native: `await Bun.dns.lookup(host, { family: 4 })` | `Resolver` and `lookup` from `node:dns/promises`. Pending queries are dropped with `resolver.cancel()`; wire it to the op's `signal` with `queryDns`, and classify with `toDnsError(host)` (both from the example on `platform/node-shared/NodeDns`) |
| `layer` | const | `not-needed` | Nothing to wire: `await lookup(host)` in the op body; or `wire({ newResolver: () => () => new Resolver() })` if tests replace it | No layers (CC-08); the composition root is `wire()`. The op calls `newResolver()` for a `Resolver` of its own: `queryDns` needs one per op (the note after the example on `platform/node-shared/NodeDns`) |
| `layerConfig` | const | `package` | `wire({ settings: async () => unwrap(await run(config(DnsSettings, envSource()), {})), newResolver: ({ settings }: { settings: Settings }) => () => { const r = new Resolver({ timeout: settings.timeoutMs }); r.setServers(settings.servers); return r } })` | `config` and `envSource` from `@better-effect/config`; `DnsSettings` is a validator (`z.object({ servers: z.array(z.string()), timeoutMs: z.number() })`). Settings are read once at the composition root. The op calls `newResolver()`, as in the `layer` row |

## You already have this

**The platform already does it** (`platform`, 2)

- `BunDns.Options` → `ResolverOptions` from `node:dns` (`{ timeout: 2_000, tries: 2 }`) plus `resolver.setServers(['1.1.1.1', '[2606:4700:4700::1111]:53'])`
- `BunDns.make` → `const resolver = new Resolver({ timeout: 2_000, tries: 2 }); const mx = await resolver.resolveMx('example.com')`; addresses: `await lookup(host, { all: true })`; Bun-native: `await Bun.dns.lookup(host, { family: 4 })`

**The concept is gone; write this instead** (`not-needed`, 1)

- `BunDns.layer` → Nothing to wire: `await lookup(host)` in the op body; or `wire({ newResolver: () => () => new Resolver() })` if tests replace it

**In another `@better-effect/*` package** (`package`, 1)

- `BunDns.layerConfig` → `wire({ settings: async () => unwrap(await run(config(DnsSettings, envSource()), {})), newResolver: ({ settings }: { settings: Settings }) => () => { const r = new Resolver({ timeout: settings.timeoutMs }); r.setServers(settings.servers); return r } })`

## Use these instead

A DNS service whose Bun edition differs from the Node edition by one function call.

- Nothing to install: `node:dns/promises`, or `Bun.dns.lookup` / `Bun.dns.prefetch`
- [cacheable-lookup](https://www.npmjs.com/package/cacheable-lookup): DNS cache that honours TTLs, as a drop-in `lookup`. Fits because: callback and promise forms; plugs into `net`, `http` and `undici`
- [tangerine](https://www.npmjs.com/package/tangerine): DNS over HTTPS resolver with the `dns.promises.Resolver` interface. Fits because: for runtimes or networks without a usable system resolver; uses `fetch`

## Notes and gaps

- Coherent with C23 (`effect/net`): DNS is the runtime's resolver; record shapes follow `node:dns/promises`; failures are one `NamedError` class built from `err.code` (`ENOTFOUND`, `ETIMEOUT`, …).
- `lookup` uses the operating system resolver (hosts file, mDNS, search domains) and runs on the thread pool; `resolve*` talks DNS directly. Upstream mixes them the same way: system lookup for addresses, resolver for records.
- Typed wire failures for a factory that may fail (reading settings) are Q-C09-04, already recorded.

---
<!-- file: api/packages/platform/bun/BunFileSystem.md -->

# packages/platform/bun/BunFileSystem → better-effect

Upstream purpose: The file-system service for Bun: one layer, which is the shared Node implementation (`node:fs`) under a Bun name.

Module disposition: open → Today: `node:fs/promises` (implemented by Bun) lifted with `airlock`, or `Bun.file(path)` / `Bun.write(path, data)`. Whether the process-main recipe (`airlocks/main.ts`) ships pre-lifted fs ops is Q-C09-03; whether that package covers Bun is Q-C33-01 (C33)

Package fate: not needed (`@effect/platform-bun`): no the process-main recipe (`airlocks/main.ts`). Bun runs the `node:*` modules and the Web standards the other batches already map to (C09 to C12, C22, C23); the server is `Bun.serve({ fetch: app.fetch })` with the framework behind the Hono recipe (`airlocks/hono.ts`); the one surviving export is `runMain`, which is the already-proposed `runMain` in the process-main recipe (`airlocks/main.ts`). This is the fate stated once in `packages/platform/bun/index` (batch C33) and followed here unchanged; whether `runMain` is the single entry point for Node, Bun and Deno is Q-C33-01 (recorded in C33 `BunRuntime`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layer` | const | `open` | Q-C09-03 (and Q-C33-01). Today: `import { readFile } from 'node:fs/promises'` + `airlock({ classify: toFsError })((signal) => readFile(path, { signal }))`; Bun-native: `await Bun.file(path).text()`, `await Bun.write(path, data)` | Q-C09-03 (already recorded): does the process-main recipe (`airlocks/main.ts`) ship pre-lifted fs ops and a tagged `FsError`, or is fs left to `airlock` + `node:fs/promises`? Sub-point for Q-C33-01 (recorded in C33 `BunRuntime`: is `runMain` from the process-main recipe (`airlocks/main.ts`) the single entry point for Node, Bun and Deno?), not a new question: if Q-C09-03 says yes, the same runtime coverage has to be stated for the fs ops, which need only `node:fs/promises` (implemented by Bun and Deno). Either way there is no layer and no service tag (CC-08, C-07) |

## You already have this

**Still open; what you write today** (`open`, 1)

- `BunFileSystem.layer` → Q-C09-03 (and Q-C33-01). Today: `import { readFile } from 'node:fs/promises'` + `airlock({ classify: toFsError })((signal) => readFile(path, { signal }))`; Bun-native: `await Bun.file(path).text()`, `await Bun.write(path, data)`

## Use these instead

The Bun file system layer is the Node file system layer. At least nobody pretended otherwise.

- Nothing to install: `node:fs/promises`, `Bun.file`, `Bun.write`, `Bun.Glob`
- [fs-extra](https://www.npmjs.com/package/fs-extra): `copy`, `move`, `ensureDir`, `outputFile`, `readJson`. Fits because: promise-based superset of `node:fs`; runs on Bun
- [chokidar](https://www.npmjs.com/package/chokidar): file watching that behaves the same across platforms. Fits because: the C09 pick for `FileSystem.watch`; event emitter you can read with `on(…, { signal })`

## Notes and gaps

- No new question is asked in this batch. This row is open only because C09 left `FileSystem` open under Q-C09-03 (user-owned: recipes versus recipes, H1 §6). Runtime coverage of the process-main recipe (`airlocks/main.ts`) is Q-C33-01 (C33, related to the user-owned runtime floor); working assumption there and here: one recipe, three runtimes.
- Coherent with C09: `FileSystem` → `node:fs/promises`, error type open under Q-C09-03. Nothing about that answer is Bun-specific.
- `Bun.file(path)` is lazy and is also a `Blob`, so `new Response(Bun.file(path))` streams a file without reading it (see `BunHttpPlatform`). Code that must also run on Node uses `openAsBlob(path)` from `node:fs`.
- Target docs page: "Files, paths and terminals: use the runtime", with a line "On Bun (upstream `BunFileSystem`): the same `node:fs/promises` imports work; `Bun.file` is optional".
- Open (`layer`): Q-C09-03 (already recorded): does the process-main recipe (`airlocks/main.ts`) ship pre-lifted fs ops and a tagged `FsError`, or is fs left to `airlock` + `node:fs/promises`? Sub-point for Q-C33-01 (recorded in C33 `BunRuntime`: is `runMain` from the process-main recipe (`airlocks/main.ts`) the single entry point for Node, Bun and Deno?), not a new question: if Q-C09-03 says yes, the same runtime coverage has to be stated for the fs ops, which need only `node:fs/promises` (implemented by Bun and Deno). Either way there is no layer and no service tag (CC-08, C-07)

---
<!-- file: api/packages/platform/bun/BunHttpClient.md -->

# packages/platform/bun/BunHttpClient → better-effect

Upstream purpose: The HTTP client for Bun: everything from the `fetch`-backed client (re-exported), plus a type for Bun's extra `fetch` options (proxy, TLS, Unix socket, verbose and so on) and a layer that applies such options to every request.

Module disposition: platform → `fetch` from `deps` (C22); Bun's extra options go in the same init object, set once with a wrapper: `withDefaults(fetch, { proxy, tls })`

Package fate: not needed (`@effect/platform-bun`): no the process-main recipe (`airlocks/main.ts`). Bun runs the `node:*` modules and the Web standards the other batches already map to (C09 to C12, C22, C23); the server is `Bun.serve({ fetch: app.fetch })` with the framework behind the Hono recipe (`airlocks/hono.ts`); the one surviving export is `runMain`, which is the already-proposed `runMain` in the process-main recipe (`airlocks/main.ts`). This is the fate stated once in `packages/platform/bun/index` (batch C33) and followed here unchanged; whether `runMain` is the single entry point for Node, Bun and Deno is Q-C33-01 (recorded in C33 `BunRuntime`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `*` (all 4 re-exported symbols) | star-re-export | `platform` | `deps: { fetch: typeof fetch }`, wired as `wire({ fetch: () => globalThis.fetch })`; call `await deps.fetch(url, { signal })` | Star re-export of `effect/http/FetchHttpClient` (4 exports: `Fetch`, `StreamBodyFallback`, `RequestInit`, `layer`; rows in C22). Same answers as there |
| `Options` | type | `platform` | `BunFetchRequestInit` from `bun-types`, minus the per-request fields: `type BunDefaults = Omit<BunFetchRequestInit, 'method' \| 'body' \| 'signal'>` | Bun adds `proxy`, `tls`, `unix`, `verbose`, `s3` to the standard init |
| `layerOptions` | const | `platform` | `const withDefaults = (f: typeof fetch, d: BunFetchRequestInit): typeof fetch => (input, init) => f(input, { ...d, ...init }); wire({ fetch: () => withDefaults(fetch, { proxy: 'http://proxy.internal:8080', tls: { ca: Bun.file('ca.pem') } }) })` | The C22 `withDefaults` wrapper with Bun's init type. Per-call options still win, as upstream |

## You already have this

**The platform already does it** (`platform`, 3)

- `BunHttpClient.*` → `deps: { fetch: typeof fetch }`, wired as `wire({ fetch: () => globalThis.fetch })`; call `await deps.fetch(url, { signal })`
- `BunHttpClient.Options` → `BunFetchRequestInit` from `bun-types`, minus the per-request fields: `type BunDefaults = Omit<BunFetchRequestInit, 'method' | 'body' | 'signal'>`
- `BunHttpClient.layerOptions` → `const withDefaults = (f: typeof fetch, d: BunFetchRequestInit): typeof fetch => (input, init) => f(input, { ...d, ...init }); wire({ fetch: () => withDefaults(fetch, { proxy: 'http://proxy.internal:8080', tls: { ca: Bun.file('ca.pem') } }) })`

## Use these instead

A layer that merges an options object into another options object, with a context lookup in between for suspense.

- Nothing to install: Bun's `fetch` (accepts `proxy`, `tls`, `unix`, `verbose` in the init object)
- [ky](https://www.npmjs.com/package/ky): `fetch` with retries, hooks, timeouts and JSON shortcuts. Fits because: takes a custom `fetch`, so Bun options set in a wrapper still apply
- [msw](https://www.npmjs.com/package/msw): intercept `fetch` in tests. Fits because: or pass a fake `fetch` in `deps`, which needs no library

## Notes and gaps

- Portable code avoids Bun-only init fields: on Node the same needs are met by an `undici` dispatcher (`ProxyAgent`, `Agent({ connect: { ca } })`) set once with `setGlobalDispatcher` (C22 picks).
- Whether better-effect ships a ready-made lifter around `fetch` is Q-C22-01, already recorded.

---
<!-- file: api/packages/platform/bun/BunHttpPlatform.md -->

# packages/platform/bun/BunHttpPlatform → better-effect

Upstream purpose: The Bun implementation of upstream's HTTP platform service: file responses built from `Bun.file` (with byte ranges by slicing), responses from Web `File` objects with a content type guessed from the name, and response compression (gzip, deflate, brotli, zstd).

Module disposition: not-needed → `new Response(Bun.file(path))`; static files and compression through the framework's middleware (`serveStatic` from `hono/bun`, `compress` from `hono/compress`) (C22: `HttpPlatform` → platform)

Package fate: not needed (`@effect/platform-bun`): no the process-main recipe (`airlocks/main.ts`). Bun runs the `node:*` modules and the Web standards the other batches already map to (C09 to C12, C22, C23); the server is `Bun.serve({ fetch: app.fetch })` with the framework behind the Hono recipe (`airlocks/hono.ts`); the one surviving export is `runMain`, which is the already-proposed `runMain` in the process-main recipe (`airlocks/main.ts`). This is the fate stated once in `packages/platform/bun/index` (batch C33) and followed here unchanged; whether `runMain` is the single entry point for Node, Bun and Deno is Q-C33-01 (recorded in C33 `BunRuntime`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layer` | const | `not-needed` | Nothing to wire: `return new Response(Bun.file(path))`; range: `new Response(Bun.file(path).slice(start, end), { status: 206, headers: { 'content-range': `bytes ${start}-${end - 1}/${size}` } })`; whole directory: `app.use('/static/*', serveStatic({ root: './public' }))` | No layers (CC-08); the composition root is `wire()`. Bun sets `content-type` from the file extension; ETag, conditional and range handling come with `serveStatic` |

## You already have this

**The concept is gone; write this instead** (`not-needed`, 1)

- `BunHttpPlatform.layer` → Nothing to wire: `return new Response(Bun.file(path))`; range: `new Response(Bun.file(path).slice(start, end), { status: 206, headers: { 'content-range': `bytes ${start}-${end - 1}/${size}` } })`; whole directory: `app.use('/static/*', serveStatic({ root: './public' }))`

## Use these instead

A platform service that teaches the HTTP server how to return a file on the one runtime where `new Response(file)` already does it.

- Nothing to install: `new Response(Bun.file(path))`, `Bun.file(path).slice(start, end)`, `CompressionStream`
- [hono](https://www.npmjs.com/package/hono): `serveStatic` (`hono/bun`), `compress`, `etag` middleware. Fits because: Web-standard handlers; the framework behind the Hono recipe (`airlocks/hono.ts`)
- [@fastify/static](https://www.npmjs.com/package/@fastify/static): static files with ranges, conditional requests and caching headers on Node. Fits because: the equivalent when the same app also runs under Fastify

## Notes and gaps

- Coherent with C22 `HttpPlatform`: three spellings of "respond with a file", chosen where the process starts (`openAsBlob` on Node, `Bun.file` on Bun, `Deno.open(path).readable` on Deno).
- Compression: `app.use(compress())` negotiates `Accept-Encoding`; by hand `res.body.pipeThrough(new CompressionStream('gzip'))`. Brotli and zstd are in `node:zlib`, which Bun implements.
- ETag for a file is a pure function of size and mtime (C22 `Etag`): `'"' + size.toString(16) + '-' + mtimeMs.toString(16) + '"'`.

---
<!-- file: api/packages/platform/bun/BunHttpServer.md -->

# packages/platform/bun/BunHttpServer → better-effect

Upstream purpose: Upstream's HTTP server service on `Bun.serve`: a scoped server constructor (hostname/port or Unix socket, typed route table, WebSocket tuning) that stops the server when its scope closes with optional graceful-shutdown settings, layers that provide the server alone, the supporting services, or both, a test layer on an ephemeral port with a client attached, and a variant that reads its options from configuration.

Module disposition: out-of-scope (recipe: airlocks/hono.ts; Q-P3-18 open: disposition word) → `Bun.serve({ port, fetch: app.fetch })` with the framework behind the Hono recipe (`airlocks/hono.ts`) (each route calls `run(op, deps, { signal })`); started and stopped from the entry op under `runMain` (C22: `HttpServer` → recipe)

Package fate: not needed (`@effect/platform-bun`): no the process-main recipe (`airlocks/main.ts`). Bun runs the `node:*` modules and the Web standards the other batches already map to (C09 to C12, C22, C23); the server is `Bun.serve({ fetch: app.fetch })` with the framework behind the Hono recipe (`airlocks/hono.ts`); the one surviving export is `runMain`, which is the already-proposed `runMain` in the process-main recipe (`airlocks/main.ts`). This is the fate stated once in `packages/platform/bun/index` (batch C33) and followed here unchanged; whether `runMain` is the single entry point for Node, Bun and Deno is Q-C33-01 (recorded in C33 `BunRuntime`)

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ServeOptions` | type | `platform` | `Parameters<typeof Bun.serve>[0]`: `{ port, hostname }` or `{ unix }`, plus `fetch`, `routes`, `tls`, `websocket` | Bun's own options type (its exported name has changed between `bun-types` versions, so derive it). Typed `routes` are a Bun feature you can use directly; the framework router is the portable choice |
| `WebSocketOptions` | type | `platform` | The `websocket` field of `Bun.serve`: `{ maxPayloadLength, idleTimeout, backpressureLimit, perMessageDeflate, … }`; with Hono: `import { upgradeWebSocket, websocket } from 'hono/bun'` and `Bun.serve({ fetch: app.fetch, websocket })` | Upstream omits the event handlers (it installs its own) and adds a compression threshold and a buffer limit |
| `make` | const | `out-of-scope` | `const server = Bun.serve({ port: 3000, fetch: app.fetch })`; stop with `await server.stop()` | Implementing a server runtime is the runtime's and framework's job; the recipe covers the handler → `run(op, deps, { signal })` → `Response` step; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `layerServer` | const | `not-needed` | Nothing to wire: the `Bun.serve` call in the entry op | No layers (CC-08); the composition root is `wire()` |
| `layerHttpServices` | const | `not-needed` | Nothing to wire: no HTTP platform service, no ETag service, no bundle of Bun services | No layers (CC-08); the composition root is `wire()`. See `BunHttpPlatform`; `BunServices` is in C33 |
| `layer` | const | `out-of-scope` | `await runMain(op<{}>('main')(async ({ signal }) => { const server = Bun.serve({ port, fetch: app.fetch }); await new Promise((r) => signal.addEventListener('abort', r, { once: true })); await server.stop() }), deps)` | Same shape as C22 `HttpServer.serveEffect`; reuses the accepted `runMain` proposal, nothing new proposed. Upstream options: `gracefulShutdownTimeout` → `await Promise.race([server.stop(), sleep(ms)])` then `server.stop(true)`; `disablePreemptiveShutdown` → do not stop on abort; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `layerTest` | const | `out-of-scope` | `const res = await app.request('/users/1')` (no socket); with a real socket: `const server = Bun.serve({ port: 0, fetch: app.fetch }); const res = await fetch(new URL('/users/1', server.url))` | Port 0 picks a free port. Typed test client: `testClient(app)` from `hono/testing` (C22 `layerTestClient`); recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `layerConfig` | const | `package` | `const settings = unwrap(await run(config(z.object({ port: z.number(), hostname: z.prefault(z.string(), '0.0.0.0') }), envSource()), {})); Bun.serve({ ...settings, fetch: app.fetch })` | `config` and `envSource` from `@better-effect/config`; read once in the entry file |

## You already have this

**The platform already does it** (`platform`, 2)

- `BunHttpServer.ServeOptions` → `Parameters<typeof Bun.serve>[0]`: `{ port, hostname }` or `{ unix }`, plus `fetch`, `routes`, `tls`, `websocket`
- `BunHttpServer.WebSocketOptions` → The `websocket` field of `Bun.serve`: `{ maxPayloadLength, idleTimeout, backpressureLimit, perMessageDeflate, … }`; with Hono: `import { upgradeWebSocket, websocket } from 'hono/bun'` and `Bun.serve({ fetch: app.fetch, websocket })`

**The concept is gone; write this instead** (`not-needed`, 2)

- `BunHttpServer.layerServer` → Nothing to wire: the `Bun.serve` call in the entry op
- `BunHttpServer.layerHttpServices` → Nothing to wire: no HTTP platform service, no ETag service, no bundle of Bun services

**In another `@better-effect/*` package** (`package`, 1)

- `BunHttpServer.layerConfig` → `const settings = unwrap(await run(config(z.object({ port: z.number(), hostname: z.prefault(z.string(), '0.0.0.0') }), envSource()), {})); Bun.serve({ ...settings, fetch: app.fetch })`

**Through a recipe** (`out-of-scope`, recipe (Q-P3-18), 3)

- `BunHttpServer.make` → `const server = Bun.serve({ port: 3000, fetch: app.fetch })`; stop with `await server.stop()`
- `BunHttpServer.layer` → `await runMain(op<{}>('main')(async ({ signal }) => { const server = Bun.serve({ port, fetch: app.fetch }); await new Promise((r) => signal.addEventListener('abort', r, { once: true })); await server.stop() }), deps)`
- `BunHttpServer.layerTest` → `const res = await app.request('/users/1')` (no socket); with a real socket: `const server = Bun.serve({ port: 0, fetch: app.fetch }); const res = await fetch(new URL('/users/1', server.url))`

## Use these instead

Eight hundred lines between your handler and a function called `serve` that takes a handler.

- Nothing to install for the listener: `Bun.serve({ fetch })` takes a Web-standard `(Request) => Response`
- [hono](https://www.npmjs.com/package/hono): router, middleware, typed validation, WebSocket helper (`hono/bun`), test client. Fits because: Web-standard `fetch` handler; the same app object runs on Bun, Node, Deno and Workers
- [srvx](https://www.npmjs.com/package/srvx): one `serve({ fetch })` for Node, Bun and Deno. Fits because: when the entry file must not name the runtime; Web-standard handler in, server out
- [@orpc/server](https://www.npmjs.com/package/@orpc/server): contract-first procedures mounted on the same `fetch` handler. Fits because: the RPC and HTTP-API answer of C21 and C27 (the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`))

A Bun entry file: server, graceful stop, deps disposal.

```ts reference
import { Hono } from "hono";
import { op, run } from "@better-effect/core";
import { runMain } from "./airlocks/main.ts"; // Bun support: Q-C33-01

const app = new Hono();
app.get("/users/:id", async (c) => {
  const r = await run(getUser(c.req.param("id")), deps, { signal: c.req.raw.signal });
  return r.kind === 'ok' ? c.json(r.value) : c.json({ error: r.error.name }, r.error.name === "NotFound" ? 404 : 500);
});

const main = op<{}>('main')(async ({ signal }) => {
  const server = Bun.serve({ port: 3000, fetch: app.fetch });
  await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
  await server.stop(); // waits for in-flight requests; server.stop(true) drops them
});

await runMain(main, deps);
```

(The mapping from a typed failure to a status code is what the per-platform packages wrap; exact helper names are Q-C22-04.)

## Notes and gaps

- Coherent with C21, C22 and C27: no `@better-effect/http`; the server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`), RPC and declared APIs are the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`).
- No Bun-specific recipe is proposed: `app.fetch` is a Web-standard handler, and `Bun.serve` takes one. The per-runtime part is the single `serve` line.
- Cancellation: `c.req.raw.signal` aborts when the client disconnects; passing it to `run` stops the op (CC-02). Upstream interrupts the request fiber; same effect.
- WebSocket upgrade upstream goes through the request object; here it is `upgradeWebSocket` from `hono/bun`, or `server.upgrade(req)` in a raw `fetch` handler.
- Who flushes telemetry on shutdown is Q-C24-01, already recorded; the entry op above is where a flush call would go.

---
<!-- file: api/packages/platform/bun/BunHttpServerRequest.md -->

# packages/platform/bun/BunHttpServerRequest → better-effect

Upstream purpose: One accessor: given upstream's server-request wrapper, return the underlying Bun request object (typed with the route pattern).

Module disposition: platform → the request you were given: `req` in a `Bun.serve` handler (`req.params` in typed `routes`), `c.req.raw` in Hono

Package fate: not needed (`@effect/platform-bun`): no the process-main recipe (`airlocks/main.ts`). Bun runs the `node:*` modules and the Web standards the other batches already map to (C09 to C12, C22, C23); the server is `Bun.serve({ fetch: app.fetch })` with the framework behind the Hono recipe (`airlocks/hono.ts`); the one surviving export is `runMain`, which is the already-proposed `runMain` in the process-main recipe (`airlocks/main.ts`). This is the fate stated once in `packages/platform/bun/index` (batch C33) and followed here unchanged; whether `runMain` is the single entry point for Node, Bun and Deno is Q-C33-01 (recorded in C33 `BunRuntime`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `toBunServerRequest` | const | `platform` | Hono: `const req = c.req.raw`; Bun routes: `routes: { '/users/:id': (req) => Response.json({ id: req.params.id }) }` | C22 `HttpServerRequest` → the Web `Request`, read at the edge. Ops never see a request object; they receive validated values |

## You already have this

**The platform already does it** (`platform`, 1)

- `BunHttpServerRequest.toBunServerRequest` → Hono: `const req = c.req.raw`; Bun routes: `routes: { '/users/:id': (req) => Response.json({ id: req.params.id }) }`

## Use these instead

An escape hatch from the wrapper back to the thing that was wrapped.

- Nothing to install: the `Request` argument of your handler
- [hono](https://www.npmjs.com/package/hono): `c.req.raw` is the platform `Request`; `c.req.param()`, `c.req.valid()` for the parsed parts. Fits because: no wrapper to unwrap; validated values are passed to ops as arguments

## Notes and gaps

- The client address, which upstream reads from the Bun server, is `server.requestIP(req)`; with Hono on Bun, `getConnInfo(c)` from `hono/bun`.
