# Conversion bundle C17-effect-crypto-01 (C17-effect-crypto-01 (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/effect/crypto/Aead.md -->

# packages/effect/crypto/Aead → better-effect

Upstream purpose: Authenticated encryption behind a service: AES-128/256-GCM through Web Crypto and ChaCha20-Poly1305 / XChaCha20-Poly1305 through a bundled pure implementation, with an opaque key type, key generation, encrypt and decrypt taking an explicit nonce and optional associated data, and a typed failure when authentication fails.

Module disposition: platform → `crypto.subtle.encrypt` / `decrypt` with `{ name: 'AES-GCM', iv, additionalData }`; `createCipheriv('chacha20-poly1305', …)` from `node:crypto` or `@noble/ciphers` for the ChaCha family; decryption wrapped in `airlock` with a tagged `DecryptFailed`

Package fate: see package summary (`crypto/index`)

## Exports (15)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Implementation` | interface | `not-needed` | Import the function you want: `chacha20poly1305(key, nonce, aad).encrypt(plaintext)` from `@noble/ciphers/chacha.js` | No plug-in slot for synchronous implementations; choosing an implementation is choosing an import |
| `Algorithm` | interface | `platform` | `AesGcmParams` for the call (`{ name: 'AES-GCM', iv: nonce, additionalData: aad }`); key and nonce lengths are facts of the algorithm, not fields to read | The descriptor's `keyLength` / `nonceLength` become literals at the two places they matter: key generation and nonce creation |
| `AesGcm` | interface | `platform` | `AesKeyGenParams`: `{ name: 'AES-GCM', length: 128 \| 256 }` | Lib type from the DOM / `@types/node` typings |
| `aes128Gcm` | const | `platform` | `{ name: 'AES-GCM', length: 128 }` | 16-byte key, 12-byte nonce |
| `aes256Gcm` | const | `platform` | `{ name: 'AES-GCM', length: 256 }` | 32-byte key, 12-byte nonce; the default choice |
| `chacha20Poly1305` | const | `platform` | Node / Bun / Deno: `createCipheriv('chacha20-poly1305', key, nonce, { authTagLength: 16 })` from `node:crypto`. Browsers and edge: `chacha20poly1305(key, nonce, aad).encrypt(plaintext)` from `@noble/ciphers/chacha.js` | Not in Web Crypto. Prefer AES-GCM unless a protocol asks for ChaCha |
| `xchacha20Poly1305` | const | `out-of-scope` | `xchacha20poly1305(key, nonce, aad).encrypt(plaintext)` with a random 24-byte nonce, from `@noble/ciphers/chacha.js` | No runtime ships it. The 24-byte nonce is the reason to pick it: random nonces are safe without a counter |
| `Key` | interface | `platform` | `CryptoKey` (create it with `extractable: false`) | Already opaque: a `CryptoKey` prints its type, algorithm and usages, never its bytes, and a non-extractable one cannot be exported at all. Raw key bytes you must hold yourself go in `redacted(bytes)` from `@better-effect/config` |
| `isKey` | const | `platform` | `k instanceof CryptoKey && k.algorithm.name === 'AES-GCM'` | The key carries its own algorithm and usages; there is one key type, not one per module |
| `Aead` | class | `platform` | Key: `await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])`. Encrypt: `new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: aad }, key, plaintext))`. Decrypt in an op: `await use(airlock({ classify: () => new DecryptFailed() })(() => crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce, additionalData: aad }, key, ciphertext)))` | No service (CC-03). Encrypt has no expected failure, so it is a plain `await`; decrypt has exactly one, declared as `errors: DecryptFailed`. The 16-byte tag is appended to the ciphertext, same layout as upstream |
| `layerWebCryptoWith` | const | `not-needed` | Nothing to configure; to use a different implementation for one algorithm, import it at the call site | No layers (CC-08) and no implementation registry |
| `layerWebCrypto` | const | `not-needed` | Nothing to write | No layers (CC-08). `globalThis.crypto` exists on every target runtime (C-02), so there is nothing to provide |
| `key` | const | `platform` | `await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt'])` | A wrong key length rejects with `DataError`: a defect for your own keys; map it to a tagged `InvalidKey` with `airlock` when the bytes come from outside |
| `fromCryptoKey` | const | `not-needed` | Nothing to convert: pass the `CryptoKey` you already have | There is no second key type to wrap it in. The checks upstream does here (algorithm, usages) are done by `crypto.subtle` on every call |
| `toBytes` | const | `platform` | `new Uint8Array(await crypto.subtle.exportKey('raw', key))` | Only for keys created with `extractable: true`; prefer never exporting and wrapping instead (see `crypto/KeyWrap`) |

## You already have this

An algorithm descriptor, an opaque key, a service and a layer, arranged around `crypto.subtle.encrypt`.

**Already in the language or runtime** (`platform`, 10)

- `Aead.Algorithm` (interface) → `AesGcmParams` for the call (`{ name: 'AES-GCM', iv: nonce, additionalData: aad }`); key and nonce lengths are facts of the algorithm, not fields to read
- `Aead.AesGcm` (interface) → `AesKeyGenParams`: `{ name: 'AES-GCM', length: 128 | 256 }`
- `Aead.aes128Gcm` → `{ name: 'AES-GCM', length: 128 }`
- `Aead.aes256Gcm` → `{ name: 'AES-GCM', length: 256 }`
- `Aead.chacha20Poly1305` → Node / Bun / Deno: `createCipheriv('chacha20-poly1305', key, nonce, { authTagLength: 16 })` from `node:crypto`. Browsers and edge: `chacha20poly1305(key, nonce, aad).encrypt(plaintext)` from `@noble/ciphers/chacha.js`
- `Aead.Key` (interface) → `CryptoKey` (create it with `extractable: false`)
- `Aead.isKey` → `k instanceof CryptoKey && k.algorithm.name === 'AES-GCM'`
- `Aead.Aead` → Key: `await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])`. Encrypt: `new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: aad }, key, plaintext))`. Decrypt in an op: `await use(airlock({ classify: () => new DecryptFailed() })(() => crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce, additionalData: aad }, key, ciphertext)))`
- `Aead.key` → `await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt'])`
- `Aead.toBytes` → `new Uint8Array(await crypto.subtle.exportKey('raw', key))`

**The concept is gone; write this instead** (`not-needed`, 4)

- `Aead.Implementation` (interface) → Import the function you want: `chacha20poly1305(key, nonce, aad).encrypt(plaintext)` from `@noble/ciphers/chacha.js`
- `Aead.layerWebCryptoWith` → Nothing to configure; to use a different implementation for one algorithm, import it at the call site
- `Aead.layerWebCrypto` → Nothing to write
- `Aead.fromCryptoKey` → Nothing to convert: pass the `CryptoKey` you already have

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `Aead.xchacha20Poly1305` → `xchacha20poly1305(key, nonce, aad).encrypt(plaintext)` with a random 24-byte nonce, from `@noble/ciphers/chacha.js`

## Use these instead

`Aead.layerWebCryptoWith({ implementations })`: a registry so a cipher can be swapped at runtime, which is rarely what anyone wants from a cipher.

- Nothing to install: AES-GCM in `crypto.subtle` everywhere; ChaCha20-Poly1305 in `node:crypto` (`createCipheriv` / `createDecipheriv`) on Node, Bun and Deno
- [@noble/ciphers](https://www.npmjs.com/package/@noble/ciphers): audited ChaCha20-Poly1305, XChaCha20-Poly1305, AES-GCM-SIV and friends in pure TypeScript. Fits because: synchronous functions on `Uint8Array`, zero dependencies, works where `node:crypto` does not; `decrypt` throws on a bad tag, which `airlock`/`try` maps to `DecryptFailed`.
- [jose](https://www.npmjs.com/package/jose): JWE when the ciphertext must travel in a standard envelope with its nonce, tag and key id. Fits because: promise API on Web Crypto `CryptoKey`s, runs on every target runtime.

## Notes and gaps

- Nonce discipline is the caller's job in both designs. AES-GCM: a fresh `crypto.getRandomValues(new Uint8Array(12))` per message, stored next to the ciphertext, and never more than about 2^32 messages per key; if that bound is a worry, use XChaCha20-Poly1305 (24-byte nonce) or derive per-message keys with HKDF.
- `key`, `fromCryptoKey`, `toBytes`, `isKey` and the `Key` type repeat in `Aead`, `Cipher`, `Mac` and `KeyWrap` upstream. In better-effect all of them are the one platform type `CryptoKey` with `importKey` / `exportKey`.
- Upstream caches the imported `CryptoKey` per raw-bytes key. Importing once and keeping the `CryptoKey` (in `wire`, or `lazy()` per warm container, B-05) is the same thing without a cache.
- Cancellation: `crypto.subtle` calls take no `AbortSignal`; they are short and CPU-bound, so an aborted op simply stops after the current call (cooperative cancellation, RISK-02).

---
<!-- file: api/packages/effect/crypto/Cipher.md -->

# packages/effect/crypto/Cipher → better-effect

Upstream purpose: Unauthenticated AES in CTR and CBC (PKCS#7) modes behind a service, for protocols and file formats that require them: algorithm descriptors, an opaque key type, key generation, encrypt and decrypt with a 16-byte IV.

Module disposition: platform → `crypto.subtle.encrypt` / `decrypt` with `{ name: 'AES-CTR', counter, length: 128 }` or `{ name: 'AES-CBC', iv }`

Package fate: see package summary (`crypto/index`)

## Exports (12)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Algorithm` | interface | `platform` | `AesCtrParams \| AesCbcParams` for the call; `AesKeyGenParams` for the key | Lib types; the upstream `mode` field is the `name` string |
| `aes128Ctr` | const | `platform` | Key: `{ name: 'AES-CTR', length: 128 }`; call: `{ name: 'AES-CTR', counter: iv, length: 128 }` | The second `length` is the counter width in bits; 128 means the whole block counts, matching upstream |
| `aes256Ctr` | const | `platform` | Key: `{ name: 'AES-CTR', length: 256 }`; call: `{ name: 'AES-CTR', counter: iv, length: 128 }` | Same call parameters, 32-byte key |
| `aes128Cbc` | const | `platform` | Key: `{ name: 'AES-CBC', length: 128 }`; call: `{ name: 'AES-CBC', iv }` | Web Crypto always applies PKCS#7 padding for CBC |
| `aes256Cbc` | const | `platform` | Key: `{ name: 'AES-CBC', length: 256 }`; call: `{ name: 'AES-CBC', iv }` | Same, 32-byte key |
| `Key` | interface | `platform` | `CryptoKey` (create it with `extractable: false`) | Already opaque: a `CryptoKey` prints its type, algorithm and usages, never its bytes, and a non-extractable one cannot be exported at all. Raw key bytes you must hold yourself go in `redacted(bytes)` from `@better-effect/config` |
| `isKey` | const | `platform` | `k instanceof CryptoKey && k.algorithm.name === 'AES-CBC'` | The key carries its own algorithm and usages; there is one key type, not one per module |
| `Cipher` | class | `platform` | Key: `await crypto.subtle.generateKey({ name: 'AES-CBC', length: 256 }, false, ['encrypt', 'decrypt'])`. Encrypt: `new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, key, plaintext))`. Decrypt (CBC, in an op): `await use(airlock({ classify: () => new DecryptFailed() })(() => crypto.subtle.decrypt({ name: 'AES-CBC', iv }, key, data)))` | CTR decryption cannot fail; CBC fails only on bad padding (`OperationError`), which is not an integrity check. Add an HMAC over IV and ciphertext, or use AES-GCM |
| `layerWebCrypto` | const | `not-needed` | Nothing to write | No layers (CC-08). `globalThis.crypto` exists on every target runtime (C-02), so there is nothing to provide |
| `key` | const | `platform` | `await crypto.subtle.importKey('raw', bytes, 'AES-CBC', false, ['encrypt', 'decrypt'])` | A wrong key length rejects with `DataError`: a defect for your own keys; map it to a tagged `InvalidKey` with `airlock` when the bytes come from outside |
| `fromCryptoKey` | const | `not-needed` | Nothing to convert: pass the `CryptoKey` you already have | There is no second key type to wrap it in. The checks upstream does here (algorithm, usages) are done by `crypto.subtle` on every call |
| `toBytes` | const | `platform` | `new Uint8Array(await crypto.subtle.exportKey('raw', key))` | Only for keys created with `extractable: true`; prefer never exporting and wrapping instead (see `crypto/KeyWrap`) |

## You already have this

Encryption without authentication, carefully wrapped in a service so the missing integrity check is at least type-safe.

**Already in the language or runtime** (`platform`, 10)

- `Cipher.Algorithm` (interface) → `AesCtrParams | AesCbcParams` for the call; `AesKeyGenParams` for the key
- `Cipher.aes128Ctr` → Key: `{ name: 'AES-CTR', length: 128 }`; call: `{ name: 'AES-CTR', counter: iv, length: 128 }`
- `Cipher.aes256Ctr` → Key: `{ name: 'AES-CTR', length: 256 }`; call: `{ name: 'AES-CTR', counter: iv, length: 128 }`
- `Cipher.aes128Cbc` → Key: `{ name: 'AES-CBC', length: 128 }`; call: `{ name: 'AES-CBC', iv }`
- `Cipher.aes256Cbc` → Key: `{ name: 'AES-CBC', length: 256 }`; call: `{ name: 'AES-CBC', iv }`
- `Cipher.Key` (interface) → `CryptoKey` (create it with `extractable: false`)
- `Cipher.isKey` → `k instanceof CryptoKey && k.algorithm.name === 'AES-CBC'`
- `Cipher.Cipher` → Key: `await crypto.subtle.generateKey({ name: 'AES-CBC', length: 256 }, false, ['encrypt', 'decrypt'])`. Encrypt: `new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, key, plaintext))`. Decrypt (CBC, in an op): `await use(airlock({ classify: () => new DecryptFailed() })(() => crypto.subtle.decrypt({ name: 'AES-CBC', iv }, key, data)))`
- `Cipher.key` → `await crypto.subtle.importKey('raw', bytes, 'AES-CBC', false, ['encrypt', 'decrypt'])`
- `Cipher.toBytes` → `new Uint8Array(await crypto.subtle.exportKey('raw', key))`

**The concept is gone; write this instead** (`not-needed`, 2)

- `Cipher.layerWebCrypto` → Nothing to write
- `Cipher.fromCryptoKey` → Nothing to convert: pass the `CryptoKey` you already have

## Use these instead

`Cipher`: for when a specification from 2004 insists. The platform already humours it.

- Nothing to install: AES-CTR and AES-CBC in `crypto.subtle` everywhere; `createCipheriv('aes-256-cbc', key, iv)` in `node:crypto` for streaming
- [@noble/ciphers](https://www.npmjs.com/package/@noble/ciphers): AES-CTR/CBC/ECB and stream ciphers in pure TypeScript, synchronous. Fits because: plain functions on `Uint8Array` for the rare runtime or mode Web Crypto lacks.

## Notes and gaps

- Guidance to carry into the docs page: use `Aead` (AES-GCM) unless an external format dictates CTR or CBC. If you must use these, authenticate separately (encrypt-then-MAC with `crypto.subtle.sign('HMAC', …)`) and verify before decrypting.
- A CBC padding failure must not be reported differently from a MAC failure (padding-oracle attacks); map both to the same `DecryptFailed` with no detail.
- Large files: Web Crypto's AES calls are one-shot. For streaming use `createCipheriv` / `createDecipheriv` from `node:crypto` (they are Node streams; bridge with `Readable.toWeb` for `@better-effect/stream`).

---
<!-- file: api/packages/effect/crypto/CryptoError.md -->

# packages/effect/crypto/CryptoError → better-effect

Upstream purpose: The single error type of the upstream crypto modules: a wrapper that records module and method, carrying one of five reasons (rejected argument, rejected key material, failed decryption or unwrap, algorithm not provided, key not extractable), plus two guards.

Module disposition: core → `NamedError` classes from `@better-effect/core` that the app declares for the two failures a caller can act on (failed decryption, rejected external key); wrong arguments and unsupported algorithms stay thrown defects (DL-27)

Package fate: see package summary (`crypto/index`)

## Exports (9)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `InvalidArgument` | class | `platform` | `throw new RangeError('nonce must be 12 bytes')`; Web Crypto itself rejects with a `DOMException` (`OperationError` / `DataError`) | A wrong nonce length is a programming error, so a defect, not a value in `E` (DL-27; same rule as `PlatformError.BadArgument`) |
| `InvalidKey` | class | `core` | `class InvalidKey extends NamedError('InvalidKey')<{ cause: unknown }> {}` and `airlock({ classify: (cause) => new InvalidKey({ cause }) })(() => crypto.subtle.importKey('spki', der, alg, true, ['verify']))` | Typed only when key material comes from outside (an upload, a JWKS endpoint). A bad key from your own config is a defect: let the `DataError` throw |
| `DecryptionFailed` | class | `core` | `class DecryptFailed extends NamedError('DecryptFailed') {}` and `airlock({ classify: () => new DecryptFailed() })(() => crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data))` | The one genuinely expected failure: tampered or mis-keyed ciphertext. Web Crypto reports it as `DOMException` named `OperationError`; carry no detail, on purpose |
| `Unsupported` | class | `platform` | Let it throw: Web Crypto rejects with `DOMException` named `NotSupportedError`. To probe at startup: `await crypto.subtle.generateKey('Ed25519', false, ['sign']).then(() => true, () => false)` | A missing algorithm is a deployment fact, not a per-call outcome; detect once, not in every `E` |
| `NotExtractable` | class | `platform` | `if (!key.extractable) throw new TypeError('key is not extractable')` before `crypto.subtle.exportKey('raw', key)` | Exporting a non-extractable key is a bug in the caller; the runtime also rejects it (`InvalidAccessError`) |
| `CryptoErrorReason` | type | `core` | `type CryptoFailure = DecryptFailed \| InvalidKey` | A flat union of tagged classes; no reason-inside-wrapper nesting |
| `CryptoError` | class | `open` | Today: declare the flat classes in your project and list them in the op spec: `op<{ errors: DecryptFailed }>('loadUser')(async ({ use }) => …)`. Q-C17-01 | Should a `@better-effect/*` package ship `DecryptFailed` / `InvalidKey` plus a `DOMException` → tag mapper, or is this a docs recipe only? |
| `isCryptoError` | const | `platform` | `e instanceof DecryptFailed`, or `e.name === 'DecryptFailed'`; for a raw Web Crypto rejection: `e instanceof DOMException && e.name === 'OperationError'` | `NamedError` classes are plain classes |
| `isCryptoErrorReason` | const | `not-needed` | `recover(op, { DecryptFailed: () => …, InvalidKey: () => … })` | No wrapper/reason split, so there is no second guard; `recover` matches on `name` |

## You already have this

Five reasons inside one wrapper inside one error channel. Two of them are things a caller can handle; the other three are bugs with extra steps.

**Already in the language or runtime** (`platform`, 4)

- `CryptoError.InvalidArgument` → `throw new RangeError('nonce must be 12 bytes')`; Web Crypto itself rejects with a `DOMException` (`OperationError` / `DataError`)
- `CryptoError.Unsupported` → Let it throw: Web Crypto rejects with `DOMException` named `NotSupportedError`. To probe at startup: `await crypto.subtle.generateKey('Ed25519', false, ['sign']).then(() => true, () => false)`
- `CryptoError.NotExtractable` → `if (!key.extractable) throw new TypeError('key is not extractable')` before `crypto.subtle.exportKey('raw', key)`
- `CryptoError.isCryptoError` → `e instanceof DecryptFailed`, or `e.name === 'DecryptFailed'`; for a raw Web Crypto rejection: `e instanceof DOMException && e.name === 'OperationError'`

**The concept is gone; write this instead** (`not-needed`, 1)

- `CryptoError.isCryptoErrorReason` → `recover(op, { DecryptFailed: () => …, InvalidKey: () => … })`

**Undecided; what you write today** (`open`, 1)

- `CryptoError.CryptoError` → Today: declare the flat classes in your project and list them in the op spec: `op<{ errors: DecryptFailed }>('loadUser')(async ({ use }) => …)`. Q-C17-01

**Provided by better-effect** (3)

- `CryptoError.InvalidKey` → `class InvalidKey extends NamedError('InvalidKey')<{ cause: unknown }> {}` and `airlock({ classify: (cause) => new InvalidKey({ cause }) })(() => crypto.subtle.importKey('spki', der, alg, true, ['verify']))` (`core`)
- `CryptoError.DecryptionFailed` → `class DecryptFailed extends NamedError('DecryptFailed') {}` and `airlock({ classify: () => new DecryptFailed() })(() => crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data))` (`core`)
- `CryptoError.CryptoErrorReason` → `type CryptoFailure = DecryptFailed | InvalidKey` (`core`)

## Use these instead

`CryptoError`: an envelope for errors, so each one arrives with a return address of module and method. Stack traces also do this.

- Nothing to install: `DOMException` names from Web Crypto (`OperationError`, `DataError`, `NotSupportedError`, `InvalidAccessError`) and `NamedError` from `@better-effect/core`

## Notes and gaps

- Mapping rule used across this batch: (1) decryption, unwrap and signature-parse failures on untrusted input are typed failures the app declares with `NamedError`; (2) signature and MAC verification return `false`, they do not fail; (3) wrong lengths, missing algorithms and non-extractable keys are defects and keep their native stack (DL-27, CC-01).
- Open question Q-C17-01: does better-effect ship anything here? Options: (a) nothing, a docs recipe on the page "Cryptography: use the platform" (smallest surface, DL-03); (b) two tagged classes and a `fromSubtle(promise)` mapper in an existing package; (c) a tiny a user-owned webcrypto recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/webcrypto.ts`). This batch assumes (a). Related precedent: Q-C09-03 asks the same about a shared `FsError`.
- Upstream records `module` and `method` on the error. In better-effect that information is the span name (`withSpan('aead.decrypt', op)`, CC-07) and the native stack of the `airlock` call site.

---
<!-- file: api/packages/effect/crypto/Digest.md -->

# packages/effect/crypto/Digest → better-effect

Upstream purpose: Message digests behind a service: algorithm descriptors for MD5, SHA-1, SHA-256, SHA-384 and SHA-512 (MD5 with a bundled pure implementation because Web Crypto has none), and a service that hashes bytes to bytes or to a hex string.

Module disposition: platform → `crypto.subtle.digest('SHA-256', data)`; `createHash` / `hash` from `node:crypto` for MD5, hex output or synchronous hashing

Package fate: see package summary (`crypto/index`)

## Exports (9)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Algorithm` | interface | `platform` | The algorithm name itself: `type HashName = 'SHA-1' \| 'SHA-256' \| 'SHA-384' \| 'SHA-512'` | Web Crypto identifies a hash by its string; the output length is `digest.byteLength` |
| `md5` | const | `platform` | `createHash('md5').update(data).digest()` from `node:crypto`; off Node: `md5(data)` from `@noble/hashes/legacy.js` | Not in Web Crypto, deliberately. Checksums and legacy protocols only (ETags, Content-MD5), never security |
| `sha1` | const | `platform` | `new Uint8Array(await crypto.subtle.digest('SHA-1', data))` | Legacy interop only (git object ids, old webhook signatures) |
| `sha256` | const | `platform` | `new Uint8Array(await crypto.subtle.digest('SHA-256', data))` | 32 bytes |
| `sha384` | const | `platform` | `new Uint8Array(await crypto.subtle.digest('SHA-384', data))` | 48 bytes |
| `sha512` | const | `platform` | `new Uint8Array(await crypto.subtle.digest('SHA-512', data))` | 64 bytes |
| `nameSuffix` | const | `not-needed` | Nothing to call; if you want the label: `'SHA-256'.replace('-', '').toLowerCase()` → `'sha256'` | Exists upstream to build names like `hkdfSha256`; with string algorithm names there is nothing to build |
| `Digest` | class | `platform` | Bytes: `new Uint8Array(await crypto.subtle.digest('SHA-256', data))`. Hex: `hash('sha256', data)` from `node:crypto` (Node ≥ 20.12), or `new Uint8Array(await crypto.subtle.digest('SHA-256', data)).toHex()` | No service: a digest has no failure mode and nothing to fake, so it is a plain `await` inside an op body. `bytes.toHex()` on ES2026 runtimes; on Node 24: `Buffer.from(bytes).toString('hex')` |
| `layerWebCrypto` | const | `not-needed` | Nothing to write | No layers (CC-08). `globalThis.crypto` exists on every target runtime (C-02), so there is nothing to provide |

## You already have this

A service, a layer and five descriptor objects in front of one function that takes a string and some bytes.

**Already in the language or runtime** (`platform`, 7)

- `Digest.Algorithm` (interface) → The algorithm name itself: `type HashName = 'SHA-1' | 'SHA-256' | 'SHA-384' | 'SHA-512'`
- `Digest.md5` → `createHash('md5').update(data).digest()` from `node:crypto`; off Node: `md5(data)` from `@noble/hashes/legacy.js`
- `Digest.sha1` → `new Uint8Array(await crypto.subtle.digest('SHA-1', data))`
- `Digest.sha256` → `new Uint8Array(await crypto.subtle.digest('SHA-256', data))`
- `Digest.sha384` → `new Uint8Array(await crypto.subtle.digest('SHA-384', data))`
- `Digest.sha512` → `new Uint8Array(await crypto.subtle.digest('SHA-512', data))`
- `Digest.Digest` → Bytes: `new Uint8Array(await crypto.subtle.digest('SHA-256', data))`. Hex: `hash('sha256', data)` from `node:crypto` (Node ≥ 20.12), or `new Uint8Array(await crypto.subtle.digest('SHA-256', data)).toHex()` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `Buffer.from(bytes).toString('hex')`)

**The concept is gone; write this instead** (`not-needed`, 2)

- `Digest.nameSuffix` → Nothing to call; if you want the label: `'SHA-256'.replace('-', '').toLowerCase()` → `'sha256'`
- `Digest.layerWebCrypto` → Nothing to write

## Use these instead

`Digest.layerWebCrypto`: dependency injection for SHA-256, in case a different SHA-256 comes along.

- Nothing to install: `crypto.subtle.digest` everywhere; `createHash(name)` and one-shot `hash(name, data)` in `node:crypto` (also MD5, SHA-3, BLAKE2)
- [@noble/hashes](https://www.npmjs.com/package/@noble/hashes): MD5, SHA-1/2/3, BLAKE2/3 and RIPEMD in pure TypeScript, for runtimes without `node:crypto`. Fits because: synchronous functions on `Uint8Array`, audited, zero dependencies, import only the hash you use.
- [hash-wasm](https://www.npmjs.com/package/hash-wasm): WebAssembly hashes with streaming `init/update/digest`, fast on large inputs. Fits because: promise API and no native build; works in browsers and edge runtimes.

## Notes and gaps

- Large inputs: `crypto.subtle.digest` takes the whole buffer. For a stream use `createHash('sha256')` with `for await (const chunk of stream) h.update(chunk)` on Node, or `hash-wasm` elsewhere; inside an op pass `signal` to the stream source (CC-02).
- Hex and Base64 output follow the encoding convention of earlier batches: `Uint8Array.prototype.toHex` / `toBase64` (ES2026), with `Buffer` as the Node 24 spelling. C-02's floor is Node ≥ 24, which predates those methods; docs snippets should show both until the floor moves.

---
<!-- file: api/packages/effect/crypto/Kdf.md -->

# packages/effect/crypto/Kdf → better-effect

Upstream purpose: Key derivation behind a service: descriptors for HKDF and PBKDF2 over a chosen hash and for Argon2id with its cost parameters, convenience constants, and one `derive` operation that turns a secret plus salt (and HKDF info) into a requested number of bytes. The Web Crypto layer provides HKDF and PBKDF2 and reports Argon2id as unsupported.

Module disposition: platform → `crypto.subtle.deriveBits` with `{ name: 'HKDF', hash, salt, info }` or `{ name: 'PBKDF2', hash, salt, iterations }`; an Argon2 library (or `argon2` from `node:crypto` on Node ≥ 24.7) for Argon2id

Package fate: see package summary (`crypto/index`)

## Exports (14)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Hkdf` | interface | `platform` | `HkdfParams`: `{ name: 'HKDF', hash: 'SHA-256', salt, info }` | Lib type. `info` is required by Web Crypto; pass `new Uint8Array(0)` when you have none |
| `Pbkdf2` | interface | `platform` | `Pbkdf2Params`: `{ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600_000 }` | Lib type |
| `Argon2id` | interface | `out-of-scope` | The library's options object: `{ memoryCost: 65_536, timeCost: 3, parallelism: 4, outputLen: 32 }` for `@node-rs/argon2` | Not in Web Crypto. Memory is in KiB in both spellings |
| `Algorithm` | type | `platform` | `HkdfParams \| Pbkdf2Params` | A union of two lib types; Argon2id lives with its library |
| `hkdf` | const | `platform` | `{ name: 'HKDF', hash: 'SHA-256', salt, info }` with the hash you want | A function from hash to descriptor becomes a string field |
| `pbkdf2` | const | `platform` | `{ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }` | Same |
| `hkdfSha1` | const | `platform` | `{ name: 'HKDF', hash: 'SHA-1', salt, info }` | Legacy interop only |
| `hkdfSha256` | const | `platform` | `{ name: 'HKDF', hash: 'SHA-256', salt, info }` | The default |
| `hkdfSha384` | const | `platform` | `{ name: 'HKDF', hash: 'SHA-384', salt, info }` |  |
| `hkdfSha512` | const | `platform` | `{ name: 'HKDF', hash: 'SHA-512', salt, info }` |  |
| `pbkdf2Sha256` | const | `platform` | `{ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600_000 }` | 600 000 is the OWASP figure upstream also uses; write the number where the reviewer can see it |
| `argon2id` | const | `out-of-scope` | `await hashRaw(secret, { salt, memoryCost: 65_536, timeCost: 3, parallelism: 4, outputLen: 32 })` from `@node-rs/argon2`; portable: `argon2id({ password, salt, memorySize: 65_536, iterations: 3, parallelism: 4, hashLength: 32, outputType: 'binary' })` from `hash-wasm` | Same defaults as upstream (64 MiB, 3 passes, 4 lanes). Node ≥ 24.7 also has `argon2('argon2id', { message, nonce, memory, passes, parallelism, tagLength }, cb)` in `node:crypto` |
| `Kdf` | class | `platform` | `const ikm = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits'])` then `new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, ikm, length * 8))`. PBKDF2: import with `'PBKDF2'` and pass `{ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600_000 }` | No service. Lengths are in bits. Out-of-range lengths or iteration counts reject with `OperationError`: defects. To get a key rather than bytes use `deriveKey(params, ikm, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])` |
| `layerWebCrypto` | const | `not-needed` | Nothing to write | No layers (CC-08). `globalThis.crypto` exists on every target runtime (C-02), so there is nothing to provide |

## You already have this

Three algorithms, one service, and a layer whose answer to the third algorithm is a typed "no".

**Already in the language or runtime** (`platform`, 11)

- `Kdf.Hkdf` (interface) → `HkdfParams`: `{ name: 'HKDF', hash: 'SHA-256', salt, info }`
- `Kdf.Pbkdf2` (interface) → `Pbkdf2Params`: `{ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600_000 }`
- `Kdf.Algorithm` (type) → `HkdfParams | Pbkdf2Params`
- `Kdf.hkdf` → `{ name: 'HKDF', hash: 'SHA-256', salt, info }` with the hash you want
- `Kdf.pbkdf2` → `{ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }`
- `Kdf.hkdfSha1` → `{ name: 'HKDF', hash: 'SHA-1', salt, info }`
- `Kdf.hkdfSha256` → `{ name: 'HKDF', hash: 'SHA-256', salt, info }`
- `Kdf.hkdfSha384` → `{ name: 'HKDF', hash: 'SHA-384', salt, info }`
- `Kdf.hkdfSha512` → `{ name: 'HKDF', hash: 'SHA-512', salt, info }`
- `Kdf.pbkdf2Sha256` → `{ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600_000 }`
- `Kdf.Kdf` → `const ikm = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits'])` then `new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, ikm, length * 8))`. PBKDF2: import with `'PBKDF2'` and pass `{ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600_000 }`

**The concept is gone; write this instead** (`not-needed`, 1)

- `Kdf.layerWebCrypto` → Nothing to write

**Not ours to ship; write or use this instead** (`out-of-scope`, 2)

- `Kdf.Argon2id` (interface) → The library's options object: `{ memoryCost: 65_536, timeCost: 3, parallelism: 4, outputLen: 32 }` for `@node-rs/argon2`
- `Kdf.argon2id` → `await hashRaw(secret, { salt, memoryCost: 65_536, timeCost: 3, parallelism: 4, outputLen: 32 })` from `@node-rs/argon2`; portable: `argon2id({ password, salt, memorySize: 65_536, iterations: 3, parallelism: 4, hashLength: 32, outputType: 'binary' })` from `hash-wasm`

## Use these instead

`Kdf.layerWebCrypto`: provides the `Kdf` service, except for the algorithm you probably wanted for passwords.

- Nothing to install: HKDF and PBKDF2 in `crypto.subtle.deriveBits` / `deriveKey` everywhere; `scrypt`, `hkdf`, `pbkdf2` (and `argon2` from Node 24.7) in `node:crypto`
- [@node-rs/argon2](https://www.npmjs.com/package/@node-rs/argon2): Argon2 hashing with prebuilt native binaries (no node-gyp). Fits because: promise API, runs off the main thread, `hashRaw` returns the derived bytes; Node and Bun.
- [hash-wasm](https://www.npmjs.com/package/hash-wasm): Argon2, scrypt, PBKDF2 and bcrypt in WebAssembly. Fits because: promise API with no native build, so it runs in browsers and edge runtimes.
- [@noble/hashes](https://www.npmjs.com/package/@noble/hashes): HKDF, PBKDF2, scrypt and Argon2 in pure TypeScript. Fits because: audited, synchronous, zero dependencies; fine for HKDF, slow for Argon2 at production costs.

## Notes and gaps

- HKDF is for high-entropy input (shared secrets, master keys). PBKDF2 and Argon2id are for low-entropy input (passwords); for passwords see `crypto/Password`.
- Argon2id at 64 MiB blocks for tens of milliseconds. A native library runs it on a thread pool; a WebAssembly or pure-TS one blocks the event loop, so on a server run it in a worker. An op wrapping it should pass no `signal` expectation: the call is not cancellable (RISK-02).
- Deriving several keys from one secret: one HKDF call per purpose with a different `info` label (`enc.encode('myapp v1 session-encryption')`), never slicing one long output by hand.

---
<!-- file: api/packages/effect/crypto/KeyAgreement.md -->

# packages/effect/crypto/KeyAgreement → better-effect

Upstream purpose: Diffie–Hellman key agreement behind a service: X25519 and ECDH on P-256/P-384/P-521, opaque private and public key types, key-pair generation, deriving the raw shared secret, recomputing a public key from a private one, and constructors from raw bytes or existing `CryptoKey`s.

Module disposition: platform → `crypto.subtle.generateKey` and `crypto.subtle.deriveBits({ name: 'X25519', public: peerKey }, privateKey, 256)` (or `{ name: 'ECDH', public }`), followed by HKDF

Package fate: see package summary (`crypto/index`)

## Exports (21)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Curve` | type | `platform` | `'P-256' \| 'P-384' \| 'P-521'` | The `namedCurve` strings Web Crypto already uses |
| `X25519` | interface | `platform` | The algorithm name `'X25519'` | No parameters |
| `Ecdh` | interface | `platform` | `EcKeyGenParams`: `{ name: 'ECDH', namedCurve: 'P-256' }` | Lib type |
| `Algorithm` | type | `platform` | `'X25519' \| EcKeyGenParams` | What `generateKey` / `importKey` accept |
| `x25519` | const | `platform` | `'X25519'` | 32-byte shared secret; the default choice |
| `ecdhP256` | const | `platform` | `{ name: 'ECDH', namedCurve: 'P-256' }` | 32-byte shared secret (`deriveBits(…, 256)`) |
| `ecdhP384` | const | `platform` | `{ name: 'ECDH', namedCurve: 'P-384' }` | 48 bytes (`deriveBits(…, 384)`) |
| `ecdhP521` | const | `platform` | `{ name: 'ECDH', namedCurve: 'P-521' }` | 66 bytes (`deriveBits(…, 528)`) |
| `PrivateKey` | interface | `platform` | `CryptoKey` with `key.type === 'private'` | Opaque by construction; generate or import with `extractable: false` |
| `PublicKey` | interface | `platform` | `CryptoKey` with `key.type === 'public'` | Public keys are extractable by nature |
| `KeyPair` | interface | `platform` | `CryptoKeyPair` (`{ privateKey, publicKey }`) | Lib type, same field names |
| `isPrivateKey` | const | `platform` | `k instanceof CryptoKey && k.type === 'private'` | Add `&& k.usages.includes('deriveBits')` to tell it from a key for another purpose |
| `isPublicKey` | const | `platform` | `k instanceof CryptoKey && k.type === 'public'` | One guard for every algorithm |
| `family` | const | `not-needed` | Nothing to call | Internal plumbing that upstream exports so its `KeyFormat` module can reach it; with one `CryptoKey` type there is no per-module family table |
| `KeyAgreement` | class | `platform` | Pair: `await crypto.subtle.generateKey('X25519', false, ['deriveBits']) as CryptoKeyPair`. Secret: `new Uint8Array(await crypto.subtle.deriveBits({ name: 'X25519', public: peerKey }, pair.privateKey, 256))`. In an op with an untrusted peer key: wrap the `importKey` of the peer bytes in `airlock({ classify: (cause) => new InvalidKey({ cause }) })(…)` | No service. Never use the shared secret directly as a key: feed it to HKDF (`importKey('raw', secret, 'HKDF', …)` then `deriveKey`). `publicKeyOf` is in the notes; normally you keep the pair |
| `layerWebCrypto` | const | `not-needed` | Nothing to write | No layers (CC-08). `globalThis.crypto` exists on every target runtime (C-02), so there is nothing to provide |
| `privateKey` | const | `platform` | `await crypto.subtle.importKey('pkcs8', Uint8Array.fromHex('302e020100300506032b656e04220420' + seed.toHex()), 'X25519', false, ['deriveBits'])` | Web Crypto imports private keys as PKCS#8, not raw; for X25519 that is a fixed 16-byte header in front of the 32 bytes. Or skip Web Crypto: `x25519.getSharedSecret(priv, peerPub)` from `@noble/curves/ed25519.js` Node 24 (C-02; floor is Node ≥ 24, DL-36): `Buffer.from(bytes).toString('hex')`; `new Uint8Array(Buffer.from(s, 'hex'))`. |
| `publicKey` | const | `platform` | `await crypto.subtle.importKey('raw', bytes, 'X25519', true, [])`; ECDH: `importKey('raw', point, { name: 'ECDH', namedCurve: 'P-256' }, true, [])` with the uncompressed point | Invalid points reject with `DataError`; type it as `InvalidKey` when the bytes come from a peer |
| `privateKeyFromCryptoKey` | const | `not-needed` | Nothing to convert: pass the private `CryptoKey` you already have | There is no second key type to wrap it in; `crypto.subtle` checks algorithm, type and usages on every call |
| `publicKeyFromCryptoKey` | const | `not-needed` | Nothing to convert: pass the public `CryptoKey` you already have | There is no second key type to wrap it in; `crypto.subtle` checks algorithm, type and usages on every call |
| `toBytes` | const | `platform` | Public: `new Uint8Array(await crypto.subtle.exportKey('raw', publicKey))`. Private (extractable X25519): `new Uint8Array(await crypto.subtle.exportKey('pkcs8', privateKey)).slice(-32)` | Exporting private keys should be rare; prefer `wrapKey` |

## You already have this

Two parties agree on a secret; upstream first asks them to agree on a service, a layer and a family object.

**Already in the language or runtime** (`platform`, 17)

- `KeyAgreement.Curve` (type) → `'P-256' | 'P-384' | 'P-521'`
- `KeyAgreement.X25519` (interface) → The algorithm name `'X25519'`
- `KeyAgreement.Ecdh` (interface) → `EcKeyGenParams`: `{ name: 'ECDH', namedCurve: 'P-256' }`
- `KeyAgreement.Algorithm` (type) → `'X25519' | EcKeyGenParams`
- `KeyAgreement.x25519` → `'X25519'`
- `KeyAgreement.ecdhP256` → `{ name: 'ECDH', namedCurve: 'P-256' }`
- `KeyAgreement.ecdhP384` → `{ name: 'ECDH', namedCurve: 'P-384' }`
- `KeyAgreement.ecdhP521` → `{ name: 'ECDH', namedCurve: 'P-521' }`
- `KeyAgreement.PrivateKey` (interface) → `CryptoKey` with `key.type === 'private'`
- `KeyAgreement.PublicKey` (interface) → `CryptoKey` with `key.type === 'public'`
- `KeyAgreement.KeyPair` (interface) → `CryptoKeyPair` (`{ privateKey, publicKey }`)
- `KeyAgreement.isPrivateKey` → `k instanceof CryptoKey && k.type === 'private'`
- `KeyAgreement.isPublicKey` → `k instanceof CryptoKey && k.type === 'public'`
- `KeyAgreement.KeyAgreement` → Pair: `await crypto.subtle.generateKey('X25519', false, ['deriveBits']) as CryptoKeyPair`. Secret: `new Uint8Array(await crypto.subtle.deriveBits({ name: 'X25519', public: peerKey }, pair.privateKey, 256))`. In an op with an untrusted peer key: wrap the `importKey` of the peer bytes in `airlock({ classify: (cause) => new InvalidKey({ cause }) })(…)`
- `KeyAgreement.privateKey` → `await crypto.subtle.importKey('pkcs8', Uint8Array.fromHex('302e020100300506032b656e04220420' + seed.toHex()), 'X25519', false, ['deriveBits'])` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `Buffer.from(bytes).toString('hex')`; `new Uint8Array(Buffer.from(s, 'hex'))`)
- `KeyAgreement.publicKey` → `await crypto.subtle.importKey('raw', bytes, 'X25519', true, [])`; ECDH: `importKey('raw', point, { name: 'ECDH', namedCurve: 'P-256' }, true, [])` with the uncompressed point
- `KeyAgreement.toBytes` → Public: `new Uint8Array(await crypto.subtle.exportKey('raw', publicKey))`. Private (extractable X25519): `new Uint8Array(await crypto.subtle.exportKey('pkcs8', privateKey)).slice(-32)`

**The concept is gone; write this instead** (`not-needed`, 4)

- `KeyAgreement.family` → Nothing to call
- `KeyAgreement.layerWebCrypto` → Nothing to write
- `KeyAgreement.privateKeyFromCryptoKey` → Nothing to convert: pass the private `CryptoKey` you already have
- `KeyAgreement.publicKeyFromCryptoKey` → Nothing to convert: pass the public `CryptoKey` you already have

## Use these instead

`KeyAgreement.family`: an export that exists so another module can reach inside this one. Encapsulation, but make it public.

- Nothing to install: X25519 and ECDH (P-256/384/521) in `crypto.subtle`; `diffieHellman({ privateKey, publicKey })` in `node:crypto`
- [@noble/curves](https://www.npmjs.com/package/@noble/curves): X25519, X448 and NIST / secp256k1 ECDH on raw byte keys, pure TypeScript. Fits because: audited, synchronous, raw 32-byte keys in and out with no PKCS#8 wrapping; covers runtimes whose Web Crypto lacks X25519.
- [jose](https://www.npmjs.com/package/jose): ECDH-ES key agreement inside JWE, with key ids and standard envelopes. Fits because: works on `CryptoKey`s with a promise API.

## Notes and gaps

- `publicKeyOf(privateKey)` in Web Crypto, for an extractable private key: `const { d, ...pub } = await crypto.subtle.exportKey('jwk', privateKey); const publicKey = await crypto.subtle.importKey('jwk', { ...pub, key_ops: [] }, 'X25519', true, [])`. On Node: `createPublicKey(KeyObject.from(privateKey))`. For non-extractable keys, store the public key when you generate the pair.
- X25519 in Web Crypto: Node ≥ 24, Deno, Bun, Cloudflare Workers and current browsers have it; older browsers do not. Probe once (see `CryptoError.Unsupported`) or use `@noble/curves`.
- `Uint8Array.fromHex` / `toHex` are ES2026; on Node 24 write `Buffer.from(hex, 'hex')` and `Buffer.from(bytes).toString('hex')`.
- Upstream rejects an all-zero X25519 shared secret (a low-order peer key) as an invalid peer. Web Crypto implementations do the same check and reject with `OperationError`; map that to `InvalidKey` when the peer key is untrusted.

---
<!-- file: api/packages/effect/crypto/KeyFormat.md -->

# packages/effect/crypto/KeyFormat → better-effect

Upstream purpose: Reading and writing keys in interchange formats: SPKI and PKCS#8 DER, JWK, read-only PKCS#1 and SEC1 DER, and PEM armour over any DER format, with phantom-typed format descriptors so the compiler knows which roles and directions a format allows, type-level maps from algorithm to key type, and decode/encode functions for public, private and secret keys.

Module disposition: platform → `crypto.subtle.importKey` / `exportKey` with `'spki'`, `'pkcs8'`, `'jwk'` or `'raw'`; `createPrivateKey` from `node:crypto` for PKCS#1 and SEC1; a two-line Base64 strip (or `jose`) for PEM

Package fate: see package summary (`crypto/index`)

## Exports (21)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Role` | type | `platform` | `KeyType` (`'public' \| 'private' \| 'secret'`), read from `key.type` | Lib type, same three values |
| `Direction` | type | `not-needed` | Nothing to model: `importKey` reads, `exportKey` writes | Two functions instead of a type parameter |
| `JsonWebKey` | interface | `platform` | The global `JsonWebKey` type | Lib type from the DOM / `@types/node` typings |
| `Format` | interface | `platform` | `KeyFormat` (`'jwk' \| 'pkcs8' \| 'raw' \| 'spki'`) | Lib type; a string, not a descriptor object |
| `spki` | const | `platform` | `'spki'`: `await crypto.subtle.importKey('spki', der, { name: 'ECDSA', namedCurve: 'P-256' }, true, ['verify'])` | Public keys, DER bytes |
| `pkcs8` | const | `platform` | `'pkcs8'`: `await crypto.subtle.importKey('pkcs8', der, 'Ed25519', false, ['sign'])` | Private keys, DER bytes |
| `jwk` | const | `platform` | `'jwk'`: `await crypto.subtle.importKey('jwk', jwk, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])` | Every role; the only standard format for secret keys besides `'raw'` |
| `pkcs1` | const | `platform` | `createPrivateKey({ key: der, format: 'der', type: 'pkcs1' }).export({ format: 'der', type: 'pkcs8' })` from `node:crypto`, then `importKey('pkcs8', …)` | Read only, as upstream. Not in Web Crypto; off Node convert the file once with `openssl pkcs8 -topk8 -nocrypt` |
| `sec1` | const | `platform` | `createPrivateKey({ key: der, format: 'der', type: 'sec1' }).export({ format: 'der', type: 'pkcs8' })` from `node:crypto`, then `importKey('pkcs8', …)` | Read only; same route as PKCS#1 |
| `pem` | const | `platform` | Read: `Uint8Array.fromBase64(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''))`. Write: `'-----BEGIN PUBLIC KEY-----\n' + der.toBase64().match(/.{1,64}/g)!.join('\n') + '\n-----END PUBLIC KEY-----\n'`. Or `importSPKI(pem, 'ES256')` / `exportSPKI(key)` from `jose` | PEM is Base64 between two marker lines. `fromBase64` / `toBase64` are ES2026; Node 24: `Buffer.from(b64, 'base64')`. `createPublicKey(pem)` in `node:crypto` reads any PEM directly |
| `AsymmetricAlgorithm` | type | `platform` | The import parameter you pass: `'Ed25519' \| 'X25519' \| EcKeyImportParams \| RsaHashedImportParams` | Lib types |
| `SecretAlgorithm` | type | `platform` | `'AES-GCM' \| 'AES-CTR' \| 'AES-CBC' \| 'AES-KW' \| HmacImportParams` | Lib types |
| `PublicKey` | type | `platform` | `CryptoKey` (`key.type === 'public'`) | One key type; the algorithm is `key.algorithm`, checked at each use |
| `PrivateKey` | type | `platform` | `CryptoKey` (`key.type === 'private'`) | Same |
| `SecretKey` | type | `platform` | `CryptoKey` (`key.type === 'secret'`) | Same |
| `Key` | type | `platform` | `CryptoKey` | The union collapses to the one type |
| `RoleOf` | type | `not-needed` | `key.type` at runtime | A type-level lookup from key type to role; with a single key type there is nothing to look up |
| `decodePublic` | const | `platform` | `await crypto.subtle.importKey('spki', der, { name: 'ECDSA', namedCurve: 'P-256' }, true, ['verify'])`; from an untrusted source, in an op: `await use(airlock({ classify: (cause) => new InvalidKey({ cause }) })(() => crypto.subtle.importKey(…)))` | The algorithm is checked against the key's own identifier; a mismatch rejects with `DataError` |
| `decodePrivate` | const | `platform` | `await crypto.subtle.importKey('pkcs8', der, 'Ed25519', false, ['sign'])` | Import with `extractable: false` unless you must re-export |
| `decodeSecret` | const | `platform` | `await crypto.subtle.importKey('jwk', jwk, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])` | JWK `k` is base64url; `importKey('raw', bytes, …)` when you already have bytes |
| `encode` | const | `platform` | `await crypto.subtle.exportKey('jwk', key)`; DER: `new Uint8Array(await crypto.subtle.exportKey('spki', publicKey))` or `exportKey('pkcs8', privateKey)` | Extractable keys only |

## You already have this

Phantom types that prove at compile time you cannot export a PKCS#1 key. The platform proves it at runtime by not having the option.

**Already in the language or runtime** (`platform`, 19)

- `KeyFormat.Role` (type) → `KeyType` (`'public' | 'private' | 'secret'`), read from `key.type`
- `KeyFormat.JsonWebKey` (interface) → The global `JsonWebKey` type
- `KeyFormat.Format` (interface) → `KeyFormat` (`'jwk' | 'pkcs8' | 'raw' | 'spki'`)
- `KeyFormat.spki` → `'spki'`: `await crypto.subtle.importKey('spki', der, { name: 'ECDSA', namedCurve: 'P-256' }, true, ['verify'])`
- `KeyFormat.pkcs8` → `'pkcs8'`: `await crypto.subtle.importKey('pkcs8', der, 'Ed25519', false, ['sign'])`
- `KeyFormat.jwk` → `'jwk'`: `await crypto.subtle.importKey('jwk', jwk, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])`
- `KeyFormat.pkcs1` → `createPrivateKey({ key: der, format: 'der', type: 'pkcs1' }).export({ format: 'der', type: 'pkcs8' })` from `node:crypto`, then `importKey('pkcs8', …)`
- `KeyFormat.sec1` → `createPrivateKey({ key: der, format: 'der', type: 'sec1' }).export({ format: 'der', type: 'pkcs8' })` from `node:crypto`, then `importKey('pkcs8', …)`
- `KeyFormat.pem` → Read: `Uint8Array.fromBase64(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''))`. Write: `'-----BEGIN PUBLIC KEY-----\n' + der.toBase64().match(/.{1,64}/g)!.join('\n') + '\n-----END PUBLIC KEY-----\n'`. Or `importSPKI(pem, 'ES256')` / `exportSPKI(key)` from `jose` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `Buffer.from(bytes).toString('base64')`; `new Uint8Array(Buffer.from(s, 'base64'))`)
- `KeyFormat.AsymmetricAlgorithm` (type) → The import parameter you pass: `'Ed25519' | 'X25519' | EcKeyImportParams | RsaHashedImportParams`
- `KeyFormat.SecretAlgorithm` (type) → `'AES-GCM' | 'AES-CTR' | 'AES-CBC' | 'AES-KW' | HmacImportParams`
- `KeyFormat.PublicKey` (type) → `CryptoKey` (`key.type === 'public'`)
- `KeyFormat.PrivateKey` (type) → `CryptoKey` (`key.type === 'private'`)
- `KeyFormat.SecretKey` (type) → `CryptoKey` (`key.type === 'secret'`)
- `KeyFormat.Key` (type) → `CryptoKey`
- `KeyFormat.decodePublic` → `await crypto.subtle.importKey('spki', der, { name: 'ECDSA', namedCurve: 'P-256' }, true, ['verify'])`; from an untrusted source, in an op: `await use(airlock({ classify: (cause) => new InvalidKey({ cause }) })(() => crypto.subtle.importKey(…)))`
- `KeyFormat.decodePrivate` → `await crypto.subtle.importKey('pkcs8', der, 'Ed25519', false, ['sign'])`
- `KeyFormat.decodeSecret` → `await crypto.subtle.importKey('jwk', jwk, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])`
- `KeyFormat.encode` → `await crypto.subtle.exportKey('jwk', key)`; DER: `new Uint8Array(await crypto.subtle.exportKey('spki', publicKey))` or `exportKey('pkcs8', privateKey)`

**The concept is gone; write this instead** (`not-needed`, 2)

- `KeyFormat.Direction` (type) → Nothing to model: `importKey` reads, `exportKey` writes
- `KeyFormat.RoleOf` (type) → `key.type` at runtime

## Use these instead

`KeyFormat.pem(KeyFormat.pkcs8)`: function composition, for removing two lines of dashes.

- Nothing to install: `importKey` / `exportKey` with SPKI, PKCS#8, JWK and raw in `crypto.subtle`; `createPublicKey` / `createPrivateKey` in `node:crypto` for PEM, PKCS#1, SEC1 and encrypted PEM
- [jose](https://www.npmjs.com/package/jose): `importSPKI`, `importPKCS8`, `importJWK`, `exportJWK`, `exportSPKI`, `exportPKCS8`, JWK thumbprints and remote JWKS. Fits because: PEM and JWK in one promise-returning call per key, on every target runtime, returning plain `CryptoKey`s.
- [@noble/curves](https://www.npmjs.com/package/@noble/curves): raw-byte key encoding and point compression for elliptic-curve keys. Fits because: when a protocol wants compressed points or raw scalars that Web Crypto will not import.

## Notes and gaps

- Validation: a JWK from outside (a JWKS endpoint, a client registration) is untrusted JSON. Validate its shape with a Standard Schema validator first (`decode(jwkSchema)(input)` from `@better-effect/schema`), then import; both failures are typed (`ParseError`, `InvalidKey`).
- PKCS#1 (`BEGIN RSA PRIVATE KEY`) and SEC1 (`BEGIN EC PRIVATE KEY`) are legacy OpenSSL outputs. Upstream parses them in TypeScript; better-effect points at `node:crypto`, or at converting the file once. No ASN.1 parser is shipped or proposed.
- Encrypted PEM (`BEGIN ENCRYPTED PRIVATE KEY`) is not handled upstream either; on Node: `createPrivateKey({ key: pem, passphrase })`.
- Key usages are part of import (`['verify']`, `['sign']`, …) in Web Crypto, where upstream infers them from the algorithm's module. Listing them is one more argument and one less surprise.

---
<!-- file: api/packages/effect/crypto/KeyWrap.md -->

# packages/effect/crypto/KeyWrap → better-effect

Upstream purpose: Encrypting one key under another behind a service: AES-KW (128/256-bit key-encryption keys) and RSA-OAEP (SHA-256 or SHA-1, 3072-bit presets), opaque key types for the wrapping keys, generation of wrapping keys and key pairs, `wrap` of any symmetric key and `unwrap` back into a typed key for a named target algorithm, plus the usual constructors and a few plumbing exports.

Module disposition: platform → `crypto.subtle.wrapKey('raw', key, wrappingKey, 'AES-KW' | { name: 'RSA-OAEP' })` and `crypto.subtle.unwrapKey(…)`; unwrap wrapped in `airlock` with a tagged failure

Package fate: see package summary (`crypto/index`)

## Exports (27)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `AesKw` | interface | `platform` | `AesKeyGenParams`: `{ name: 'AES-KW', length: 256 }`; the call takes just `'AES-KW'` | Lib type |
| `RsaOaep` | interface | `platform` | Key: `RsaHashedKeyGenParams` `{ name: 'RSA-OAEP', hash: 'SHA-256', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }`; call: `{ name: 'RSA-OAEP' }` | The hash is fixed on the key |
| `Algorithm` | type | `platform` | `AesKeyGenParams \| RsaHashedKeyGenParams` | What `generateKey` accepts |
| `aes128Kw` | const | `platform` | `{ name: 'AES-KW', length: 128 }` | JOSE A128KW |
| `aes256Kw` | const | `platform` | `{ name: 'AES-KW', length: 256 }` | JOSE A256KW; the default |
| `rsaOaep` | const | `platform` | `{ name: 'RSA-OAEP', hash, modulusLength, publicExponent: new Uint8Array([1, 0, 1]) }` | A builder becomes an object literal |
| `rsaOaepSha256` | const | `platform` | `{ name: 'RSA-OAEP', hash: 'SHA-256', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }` | JOSE RSA-OAEP-256 |
| `rsaOaepSha1` | const | `platform` | `{ name: 'RSA-OAEP', hash: 'SHA-1', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }` | JOSE RSA-OAEP; interop with older systems only |
| `Key` | interface | `platform` | `CryptoKey` with usages `['wrapKey', 'unwrapKey']` | Opaque by construction; create with `extractable: false` |
| `PrivateKey` | interface | `platform` | `CryptoKey` with `type === 'private'` and usage `'unwrapKey'` |  |
| `PublicKey` | interface | `platform` | `CryptoKey` with `type === 'public'` and usage `'wrapKey'` |  |
| `KeyPair` | interface | `platform` | `CryptoKeyPair` | Lib type |
| `WrapKey` | type | `platform` | `CryptoKey` where `key.usages.includes('wrapKey')` | The usage list on the key replaces the conditional type |
| `UnwrapKey` | type | `platform` | `CryptoKey` where `key.usages.includes('unwrapKey')` | Same |
| `isKey` | const | `platform` | `k instanceof CryptoKey && k.algorithm.name === 'AES-KW'` |  |
| `isPrivateKey` | const | `platform` | `k instanceof CryptoKey && k.type === 'private' && k.algorithm.name === 'RSA-OAEP'` |  |
| `isPublicKey` | const | `platform` | `k instanceof CryptoKey && k.type === 'public' && k.algorithm.name === 'RSA-OAEP'` |  |
| `family` | const | `not-needed` | Nothing to call | Internal plumbing that upstream exports so its `KeyFormat` module can reach it; with one `CryptoKey` type there is no per-module family table |
| `SecretFamily` | interface | `not-needed` | Nothing to declare | A record of each module's `key` / `toBytes` pair so `unwrap` can build the right opaque key; `unwrapKey` takes the target algorithm as an argument instead |
| `secretFamily` | const | `not-needed` | Nothing to call: name the target in the call, `unwrapKey('raw', wrapped, kek, 'AES-KW', { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])` | Dispatch from algorithm descriptor to module; the target-algorithm argument does this |
| `KeyWrap` | class | `platform` | KEK: `await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, ['wrapKey', 'unwrapKey'])`. Wrap: `new Uint8Array(await crypto.subtle.wrapKey('raw', dataKey, kek, 'AES-KW'))`. Unwrap in an op: `await use(airlock({ classify: () => new DecryptFailed() })(() => crypto.subtle.unwrapKey('raw', wrapped, kek, 'AES-KW', { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])))` | No service. The key being wrapped must be extractable; the unwrapped one need not be, which is the point. A failed integrity check rejects with `OperationError`. RSA-OAEP: same calls with the public / private key and `{ name: 'RSA-OAEP' }`; HMAC target: `{ name: 'HMAC', hash: 'SHA-256' }` |
| `layerWebCrypto` | const | `not-needed` | Nothing to write | No layers (CC-08). `globalThis.crypto` exists on every target runtime (C-02), so there is nothing to provide |
| `key` | const | `platform` | `await crypto.subtle.importKey('raw', bytes, 'AES-KW', false, ['wrapKey', 'unwrapKey'])` | 16 or 32 bytes; anything else rejects with `DataError` |
| `fromCryptoKey` | const | `not-needed` | Nothing to convert: pass the AES-KW `CryptoKey` you already have | There is no second key type to wrap it in; `crypto.subtle` checks algorithm, type and usages on every call |
| `privateKeyFromCryptoKey` | const | `not-needed` | Nothing to convert: pass the RSA-OAEP private `CryptoKey` you already have | There is no second key type to wrap it in; `crypto.subtle` checks algorithm, type and usages on every call |
| `publicKeyFromCryptoKey` | const | `not-needed` | Nothing to convert: pass the RSA-OAEP public `CryptoKey` you already have | There is no second key type to wrap it in; `crypto.subtle` checks algorithm, type and usages on every call |
| `toBytes` | const | `platform` | AES-KW key: `new Uint8Array(await crypto.subtle.exportKey('raw', kek))`; RSA: `exportKey('spki', publicKey)` / `exportKey('pkcs8', privateKey)` | Extractable keys only; a key-encryption key should almost never be one |

## You already have this

`SecretFamily`, `secretFamily`, `family`: three exports documenting that the modules needed to talk to each other.

**Already in the language or runtime** (`platform`, 20)

- `KeyWrap.AesKw` (interface) → `AesKeyGenParams`: `{ name: 'AES-KW', length: 256 }`; the call takes just `'AES-KW'`
- `KeyWrap.RsaOaep` (interface) → Key: `RsaHashedKeyGenParams` `{ name: 'RSA-OAEP', hash: 'SHA-256', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }`; call: `{ name: 'RSA-OAEP' }`
- `KeyWrap.Algorithm` (type) → `AesKeyGenParams | RsaHashedKeyGenParams`
- `KeyWrap.aes128Kw` → `{ name: 'AES-KW', length: 128 }`
- `KeyWrap.aes256Kw` → `{ name: 'AES-KW', length: 256 }`
- `KeyWrap.rsaOaep` → `{ name: 'RSA-OAEP', hash, modulusLength, publicExponent: new Uint8Array([1, 0, 1]) }`
- `KeyWrap.rsaOaepSha256` → `{ name: 'RSA-OAEP', hash: 'SHA-256', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }`
- `KeyWrap.rsaOaepSha1` → `{ name: 'RSA-OAEP', hash: 'SHA-1', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }`
- `KeyWrap.Key` (interface) → `CryptoKey` with usages `['wrapKey', 'unwrapKey']`
- `KeyWrap.PrivateKey` (interface) → `CryptoKey` with `type === 'private'` and usage `'unwrapKey'`
- `KeyWrap.PublicKey` (interface) → `CryptoKey` with `type === 'public'` and usage `'wrapKey'`
- `KeyWrap.KeyPair` (interface) → `CryptoKeyPair`
- `KeyWrap.WrapKey` (type) → `CryptoKey` where `key.usages.includes('wrapKey')`
- `KeyWrap.UnwrapKey` (type) → `CryptoKey` where `key.usages.includes('unwrapKey')`
- `KeyWrap.isKey` → `k instanceof CryptoKey && k.algorithm.name === 'AES-KW'`
- `KeyWrap.isPrivateKey` → `k instanceof CryptoKey && k.type === 'private' && k.algorithm.name === 'RSA-OAEP'`
- `KeyWrap.isPublicKey` → `k instanceof CryptoKey && k.type === 'public' && k.algorithm.name === 'RSA-OAEP'`
- `KeyWrap.KeyWrap` → KEK: `await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, ['wrapKey', 'unwrapKey'])`. Wrap: `new Uint8Array(await crypto.subtle.wrapKey('raw', dataKey, kek, 'AES-KW'))`. Unwrap in an op: `await use(airlock({ classify: () => new DecryptFailed() })(() => crypto.subtle.unwrapKey('raw', wrapped, kek, 'AES-KW', { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])))`
- `KeyWrap.key` → `await crypto.subtle.importKey('raw', bytes, 'AES-KW', false, ['wrapKey', 'unwrapKey'])`
- `KeyWrap.toBytes` → AES-KW key: `new Uint8Array(await crypto.subtle.exportKey('raw', kek))`; RSA: `exportKey('spki', publicKey)` / `exportKey('pkcs8', privateKey)`

**The concept is gone; write this instead** (`not-needed`, 7)

- `KeyWrap.family` → Nothing to call
- `KeyWrap.SecretFamily` (interface) → Nothing to declare
- `KeyWrap.secretFamily` → Nothing to call: name the target in the call, `unwrapKey('raw', wrapped, kek, 'AES-KW', { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])`
- `KeyWrap.layerWebCrypto` → Nothing to write
- `KeyWrap.fromCryptoKey` → Nothing to convert: pass the AES-KW `CryptoKey` you already have
- `KeyWrap.privateKeyFromCryptoKey` → Nothing to convert: pass the RSA-OAEP private `CryptoKey` you already have
- `KeyWrap.publicKeyFromCryptoKey` → Nothing to convert: pass the RSA-OAEP public `CryptoKey` you already have

## Use these instead

`KeyWrap`: envelope encryption, enveloped.

- Nothing to install: `crypto.subtle.wrapKey` / `unwrapKey` with AES-KW, RSA-OAEP (and AES-GCM as a wrapping algorithm) everywhere
- [jose](https://www.npmjs.com/package/jose): JWE with A256KW, RSA-OAEP-256 and ECDH-ES key management when wrapped keys must travel in a standard format. Fits because: promise API on `CryptoKey`s; saves hand-rolling the envelope layout.
- [@noble/ciphers](https://www.npmjs.com/package/@noble/ciphers): AES-KW and AES-KWP in pure TypeScript on raw bytes. Fits because: synchronous, zero dependencies, for runtimes or flows where the key material is already bytes.

## Notes and gaps

- Envelope encryption recipe for the docs: one long-lived non-extractable KEK (from a KMS, or imported once in `wire`), a fresh AES-GCM data key per object generated with `extractable: true`, `wrapKey` it, store the wrapped key next to the ciphertext, and on read `unwrapKey` with `extractable: false`.
- With a cloud KMS the wrap and unwrap calls are network calls to the provider's SDK, not Web Crypto. Those are ordinary ops: `airlock({ classify: … })((signal) => kms.send(new DecryptCommand(…), { abortSignal: signal }))` with `retry` from `@better-effect/schedule` (CC-06).
- RSA-OAEP can wrap only short inputs (upstream checks this and reports an invalid argument); Web Crypto rejects with `OperationError`. Any AES or HMAC-SHA-256 key fits under a 2048-bit key or larger.

---
<!-- file: api/packages/effect/crypto/Mac.md -->

# packages/effect/crypto/Mac → better-effect

Upstream purpose: HMAC behind a service: descriptors for HMAC with SHA-1/256/384/512, an opaque key type, key generation, tag computation and constant-time tag verification, an optional synchronous HMAC implementation hook, and a standalone constant-time byte comparison.

Module disposition: platform → `crypto.subtle.sign('HMAC', key, data)` and `crypto.subtle.verify('HMAC', key, tag, data)`; `createHmac` / `timingSafeEqual` from `node:crypto` for synchronous code

Package fate: see package summary (`crypto/index`)

## Exports (14)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Algorithm` | interface | `platform` | `HmacImportParams`: `{ name: 'HMAC', hash: 'SHA-256' }` | Lib type; the hash is a string |
| `hmacSha1` | const | `platform` | `{ name: 'HMAC', hash: 'SHA-1' }` | 20-byte tag; legacy webhooks only |
| `hmacSha256` | const | `platform` | `{ name: 'HMAC', hash: 'SHA-256' }` | 32-byte tag; the default |
| `hmacSha384` | const | `platform` | `{ name: 'HMAC', hash: 'SHA-384' }` | 48-byte tag |
| `hmacSha512` | const | `platform` | `{ name: 'HMAC', hash: 'SHA-512' }` | 64-byte tag |
| `Key` | interface | `platform` | `CryptoKey` (create it with `extractable: false`) | Already opaque: a `CryptoKey` prints its type, algorithm and usages, never its bytes, and a non-extractable one cannot be exported at all. Raw key bytes you must hold yourself go in `redacted(bytes)` from `@better-effect/config` |
| `isKey` | const | `platform` | `k instanceof CryptoKey && k.algorithm.name === 'HMAC'` | The key carries its own algorithm and usages; there is one key type, not one per module |
| `Mac` | class | `platform` | Key: `await crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])`. Tag: `new Uint8Array(await crypto.subtle.sign('HMAC', key, data))`. Check: `await crypto.subtle.verify('HMAC', key, tag, data)` | No service. `verify` returns a boolean and compares in constant time; turn `false` into a failure where it matters: `if (!ok) return fail(new BadSignature())` |
| `layerWebCryptoWith` | const | `not-needed` | For synchronous HMAC call it directly: `createHmac('sha256', keyBytes).update(data).digest()` from `node:crypto`, or `hmac(sha256, keyBytes, data)` from `@noble/hashes/hmac.js` | No implementation hook; pick the function at the call site |
| `layerWebCrypto` | const | `not-needed` | Nothing to write | No layers (CC-08). `globalThis.crypto` exists on every target runtime (C-02), so there is nothing to provide |
| `key` | const | `platform` | `await crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])` | A wrong key length rejects with `DataError`: a defect for your own keys; map it to a tagged `InvalidKey` with `airlock` when the bytes come from outside |
| `fromCryptoKey` | const | `not-needed` | Nothing to convert: pass the `CryptoKey` you already have | There is no second key type to wrap it in. The checks upstream does here (algorithm, usages) are done by `crypto.subtle` on every call |
| `toBytes` | const | `platform` | `new Uint8Array(await crypto.subtle.exportKey('raw', key))` | Only for keys created with `extractable: true`; prefer never exporting and wrapping instead (see `crypto/KeyWrap`) |
| `timingSafeEqual` | const | `platform` | `a.length === b.length && timingSafeEqual(a, b)` from `node:crypto` (it throws on unequal lengths); for MAC tags prefer `crypto.subtle.verify('HMAC', key, tag, data)`, which is portable | Cloudflare Workers also has `crypto.subtle.timingSafeEqual`. Never compare secrets with `===` on hex strings |

## You already have this

Webhook signature checking, the most common three lines in backend code, now available as a layer that requires another layer.

**Already in the language or runtime** (`platform`, 11)

- `Mac.Algorithm` (interface) → `HmacImportParams`: `{ name: 'HMAC', hash: 'SHA-256' }`
- `Mac.hmacSha1` → `{ name: 'HMAC', hash: 'SHA-1' }`
- `Mac.hmacSha256` → `{ name: 'HMAC', hash: 'SHA-256' }`
- `Mac.hmacSha384` → `{ name: 'HMAC', hash: 'SHA-384' }`
- `Mac.hmacSha512` → `{ name: 'HMAC', hash: 'SHA-512' }`
- `Mac.Key` (interface) → `CryptoKey` (create it with `extractable: false`)
- `Mac.isKey` → `k instanceof CryptoKey && k.algorithm.name === 'HMAC'`
- `Mac.Mac` → Key: `await crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])`. Tag: `new Uint8Array(await crypto.subtle.sign('HMAC', key, data))`. Check: `await crypto.subtle.verify('HMAC', key, tag, data)`
- `Mac.key` → `await crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])`
- `Mac.toBytes` → `new Uint8Array(await crypto.subtle.exportKey('raw', key))`
- `Mac.timingSafeEqual` → `a.length === b.length && timingSafeEqual(a, b)` from `node:crypto` (it throws on unequal lengths); for MAC tags prefer `crypto.subtle.verify('HMAC', key, tag, data)`, which is portable

**The concept is gone; write this instead** (`not-needed`, 3)

- `Mac.layerWebCryptoWith` → For synchronous HMAC call it directly: `createHmac('sha256', keyBytes).update(data).digest()` from `node:crypto`, or `hmac(sha256, keyBytes, data)` from `@noble/hashes/hmac.js`
- `Mac.layerWebCrypto` → Nothing to write
- `Mac.fromCryptoKey` → Nothing to convert: pass the `CryptoKey` you already have

## Use these instead

`Mac.timingSafeEqual`: re-exported from a MAC module, re-implemented from `node:crypto`, re-discovered by every project eventually.

- Nothing to install: HMAC in `crypto.subtle` everywhere; `createHmac` and `timingSafeEqual` in `node:crypto`
- [@noble/hashes](https://www.npmjs.com/package/@noble/hashes): synchronous HMAC over any of its hashes. Fits because: one function, `hmac(sha256, key, data)`, for code paths that cannot be async.
- [jose](https://www.npmjs.com/package/jose): HS256/384/512 JWS and JWT when the MAC is part of a token. Fits because: works on `CryptoKey`s, promise API, every target runtime.

## Notes and gaps

- Webhook recipe for the docs (R3's Stripe router does exactly this): import the secret once with `importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])` in `wire`, then per request `crypto.subtle.verify('HMAC', key, Uint8Array.fromHex(signature), rawBody)` and `fail(new BadSignature())` on `false`. Timestamp tolerance uses the ambient `now()` (CC-04, B-03).
- Upstream's `verify` fails with a typed error only for a malformed key and returns `false` for a wrong tag. Same split here: `false` is a value, a broken key is a defect.
- `Uint8Array.fromHex` is ES2026; on Node 24 write `Buffer.from(signature, 'hex')`.

---
<!-- file: api/packages/effect/crypto/Password.md -->

# packages/effect/crypto/Password → better-effect

Upstream purpose: Password hashing as a service on top of the KDF service: hash a password (plain or redacted) with Argon2id or PBKDF2 and a fresh 16-byte salt into a PHC-format string, verify a password against a stored string in constant time, report whether a stored hash was made with outdated parameters, plus a parser and formatter for the PHC string.

Module disposition: out-of-scope → a password-hashing library that produces and verifies PHC strings (`hash` / `verify` from `@node-rs/argon2`; `hash-wasm` off Node), called from an op through `airlock`; `reveal(secret)` from `@better-effect/config` at the call

Package fate: see package summary (`crypto/index`)

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Algorithm` | type | `out-of-scope` | The library's options: `const params = { memoryCost: 65_536, timeCost: 3, parallelism: 4 }` (one `const`, used by `hash` and by the rehash check) | Argon2id unless a compliance rule forces PBKDF2 |
| `PasswordHash` | interface | `not-needed` | `type StoredPassword = string` (the PHC string, e.g. `$argon2id$v=19$m=65536,t=3,p=4$<salt>$<hash>`) | The string is the record: algorithm, costs, salt and hash travel together, so there is no parsed struct to pass around |
| `decode` | const | `out-of-scope` | Not needed for verifying (`verify` parses it). To read the parameters: `const [, id, version, params] = stored.split('$')` | Libraries parse PHC internally; a hand parse is only for the rehash check or migrations |
| `encode` | const | `out-of-scope` | `await hash(password, params)` already returns the PHC string | Formatting is the library's job; hand-built PHC strings are how incompatible hashes happen |
| `Password` | class | `out-of-scope` | Hash: `await hash(reveal(password), params)`. Verify: `await verify(stored, reveal(password))` → `boolean`. Rehash check: `!stored.startsWith('$argon2id$v=19$m=65536,t=3,p=4$')`. Inside an op body these are plain `await`s: `const ok = await verify(stored, reveal(password))` | Note the argument order: stored hash first. A wrong password is `false`, not a failure; turn it into `fail(new InvalidCredentials())` in the login op. A malformed stored string throws: a defect, your database is corrupt |
| `layer` | const | `not-needed` | `wire({ passwords: () => ({ hash: (p: string) => hash(p, params), verify: (stored: string, p: string) => verify(stored, p) }) })` if you want it as a dep; tests pass a fast fake | No layers (CC-08). Declaring it in `deps` is worth it here: tests should not spend 100 ms per login on real Argon2 |

## You already have this

A service that depends on a service that, by default, does not support the algorithm this service recommends.

**The concept is gone; write this instead** (`not-needed`, 2)

- `Password.PasswordHash` (interface) → `type StoredPassword = string` (the PHC string, e.g. `$argon2id$v=19$m=65536,t=3,p=4$<salt>$<hash>`)
- `Password.layer` → `wire({ passwords: () => ({ hash: (p: string) => hash(p, params), verify: (stored: string, p: string) => verify(stored, p) }) })` if you want it as a dep; tests pass a fast fake

**Not ours to ship; write or use this instead** (`out-of-scope`, 4)

- `Password.Algorithm` (type) → The library's options: `const params = { memoryCost: 65_536, timeCost: 3, parallelism: 4 }` (one `const`, used by `hash` and by the rehash check)
- `Password.decode` → Not needed for verifying (`verify` parses it). To read the parameters: `const [, id, version, params] = stored.split('$')`
- `Password.encode` → `await hash(password, params)` already returns the PHC string
- `Password.Password` → Hash: `await hash(reveal(password), params)`. Verify: `await verify(stored, reveal(password))` → `boolean`. Rehash check: `!stored.startsWith('$argon2id$v=19$m=65536,t=3,p=4$')`. Inside an op body these are plain `await`s: `const ok = await verify(stored, reveal(password))`

## Use these instead

`effect/crypto/Password`: because the one thing everybody agrees you should not write yourself deserved a fresh implementation.

- Nothing to install: PBKDF2 through `crypto.subtle.deriveBits` if you can install nothing (you format and compare the stored value yourself); `scrypt` in `node:crypto`
- [@node-rs/argon2](https://www.npmjs.com/package/@node-rs/argon2): Argon2id `hash` / `verify` producing standard PHC strings, prebuilt native binaries. Fits because: promise API on a thread pool, no build step, sensible defaults; the pick for Node and Bun servers.
- [hash-wasm](https://www.npmjs.com/package/hash-wasm): Argon2id, bcrypt and scrypt in WebAssembly with `argon2Verify`. Fits because: runs on Cloudflare Workers and in browsers where native modules cannot; promise API.
- [@noble/hashes](https://www.npmjs.com/package/@noble/hashes): pure-TypeScript Argon2id, scrypt and PBKDF2. Fits because: audited fallback with zero dependencies when neither native nor WebAssembly is allowed.

## Notes and gaps

- Password hashing is application security, not effect composition; better-effect ships none (DL-03, DL-05). The docs page "Cryptography: use the platform" should carry a short recipe: hash on sign-up, verify on login, rehash on successful login when the stored parameters are older than `params`.
- Secrets: accept `Redacted<string>` at the boundary and call `reveal` only inside the hashing call (existing `redacted` / `reveal` proposal in `@better-effect/config`). Wiping is the recorded Q-C11-01.
- Edge runtimes: Cloudflare Workers limits CPU time per request; Argon2id at 64 MiB may not fit. Use lower-memory parameters there, or do password verification in a service that can afford it. This is a deployment note for the docs, not an API question.
- Upstream's PBKDF2 PHC variant (`$pbkdf2-sha256$i=…,l=…$salt$hash`) is its own dialect; hashes written by it need a small custom verifier during migration (PBKDF2 via `deriveBits`, then a constant-time compare).

---
<!-- file: api/packages/effect/crypto/SecureRandom.md -->

# packages/effect/crypto/SecureRandom → better-effect

Upstream purpose: Cryptographically secure randomness as a service: random bytes, an unbiased integer in a range, a shuffle, UUID v4, monotonic UUID v7 and ULID generators (string or 16-byte form), with a constructor from any byte source and synchronous variants bound to the global crypto object.

Module disposition: platform → `crypto.getRandomValues`, `crypto.randomUUID`, `randomInt` from `node:crypto`; `uuid` and `ulid` packages for UUID v7 and ULID

Package fate: see package summary (`crypto/index`)

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `UuidGenerator` | interface | `not-needed` | `() => string`; for the 16-byte form: `parse(id)` from `uuid` | An overloaded generator type for string-or-bytes output; two tiny functions say the same thing |
| `SecureRandom` | class | `platform` | `crypto.getRandomValues(new Uint8Array(32))`, `randomInt(min, max)` from `node:crypto` (max exclusive), `crypto.randomUUID()`. Where tests must pin ids: a declared dep `deps: { newId: () => string }`, real value `crypto.randomUUID` | No service (CC-03). The only reason to inject randomness is reproducible tests, and then you inject the one function you call. Ambient random is the recorded Q-C10-05; it would be non-cryptographic and does not replace this |
| `make` | const | `not-needed` | A fake is an object literal: `fakeDeps({ newId: () => '00000000-0000-4000-8000-000000000000' })`, or a counter | No constructor from a byte source; fake the function the code under test actually calls |
| `layerWebCrypto` | const | `not-needed` | Nothing to write | No layers (CC-08). `globalThis.crypto` exists on every target runtime (C-02), so there is nothing to provide |
| `randomBytesUnsafe` | const | `platform` | `crypto.getRandomValues(new Uint8Array(size))` | Web Crypto caps one call at 65 536 bytes (`QuotaExceededError`); beyond that use `randomBytes(size)` from `node:crypto` or fill in chunks |
| `uuidV4Unsafe` | const | `platform` | `crypto.randomUUID()`; as 16 bytes: `v4({}, new Uint8Array(16))` from `uuid` | Built in on every target runtime |
| `uuidV7Unsafe` | const | `out-of-scope` | `import { v7 as uuidv7 } from 'uuid'` then `uuidv7()`; under a fake clock: `uuidv7({ msecs: now() })` | No platform built-in yet. The `uuid` package keeps the same-millisecond counter that makes v7 ids sort; passing the op's ambient `now()` keeps tests deterministic (CC-04) |
| `ulidUnsafe` | const | `out-of-scope` | `import { monotonicFactory } from 'ulid'`; `const nextUlid = monotonicFactory()` once, then `nextUlid(now())` | No platform built-in. The factory holds the monotonic state, so create it once per process (in `wire`), not per call |

## You already have this

`uuidV4Unsafe`: named "unsafe" because it is a normal function. The safe one is the same call wearing a service.

**Already in the language or runtime** (`platform`, 3)

- `SecureRandom.SecureRandom` → `crypto.getRandomValues(new Uint8Array(32))`, `randomInt(min, max)` from `node:crypto` (max exclusive), `crypto.randomUUID()`. Where tests must pin ids: a declared dep `deps: { newId: () => string }`, real value `crypto.randomUUID`
- `SecureRandom.randomBytesUnsafe` → `crypto.getRandomValues(new Uint8Array(size))`
- `SecureRandom.uuidV4Unsafe` → `crypto.randomUUID()`; as 16 bytes: `v4({}, new Uint8Array(16))` from `uuid`

**The concept is gone; write this instead** (`not-needed`, 3)

- `SecureRandom.UuidGenerator` (interface) → `() => string`; for the 16-byte form: `parse(id)` from `uuid`
- `SecureRandom.make` → A fake is an object literal: `fakeDeps({ newId: () => '00000000-0000-4000-8000-000000000000' })`, or a counter
- `SecureRandom.layerWebCrypto` → Nothing to write

**Not ours to ship; write or use this instead** (`out-of-scope`, 2)

- `SecureRandom.uuidV7Unsafe` → `import { v7 as uuidv7 } from 'uuid'` then `uuidv7()`; under a fake clock: `uuidv7({ msecs: now() })`
- `SecureRandom.ulidUnsafe` → `import { monotonicFactory } from 'ulid'`; `const nextUlid = monotonicFactory()` once, then `nextUlid(now())`

## Use these instead

`SecureRandom`: `crypto.getRandomValues` with a layer, for programs that find globals too easy to reach.

- Nothing to install: `crypto.getRandomValues(typedArray)`, `crypto.randomUUID()`, and on Node `randomInt(min, max)` / `randomBytes(n)` from `node:crypto`
- [uuid](https://www.npmjs.com/package/uuid): UUID v1–v7 generation, parsing and validation. Fits because: plain functions, RFC 9562 v7 with a monotonic counter, accepts `msecs` so the op's `now()` can drive it.
- [ulid](https://www.npmjs.com/package/ulid): ULID generation with a monotonic factory. Fits because: one function, takes a seed time, no dependencies.
- [nanoid](https://www.npmjs.com/package/nanoid): short URL-safe random ids when you do not need UUID shape. Fits because: one tiny function over `crypto.getRandomValues`.

## Notes and gaps

- Service members and what to write instead: `randomBytes(n)` → `crypto.getRandomValues(new Uint8Array(n))`; `intBetween(min, max)` → `randomInt(min, max + 1)` on Node (upstream's default range is inclusive; `halfOpen: true` is `randomInt(min, max)`), off Node use rejection sampling over `crypto.getRandomValues(new Uint32Array(1))[0]`; `shuffle(xs)` → Fisher–Yates on a copy with `randomInt(i + 1)` as the index source; `uuidV4` → `crypto.randomUUID()`; `uuidV7` → `uuidv7()` from `uuid`; `ulid` → `nextUlid()` from `ulid`.
- Never `Math.random()` for tokens, ids that must be unguessable, salts, nonces or keys. The `Random` module (batch C10) covers non-security randomness and says the same from the other side.
- Determinism in tests: time-ordered ids depend on the clock and on random bytes. Feed the clock from the context (`uuidv7({ msecs: now() })`) and, where a test asserts on exact ids, declare `newId` in `deps` and pass a fake. No new `@better-effect/test` API is proposed.
- UUID v7 and ULID are marked `out-of-scope` rather than `platform` because no runtime ships them; better-effect does not add an id generator (DL-03).

---
<!-- file: api/packages/effect/crypto/Signature.md -->

# packages/effect/crypto/Signature → better-effect

Upstream purpose: Digital signatures behind a service: Ed25519, ECDSA on P-256/P-384/P-521 with the matching SHA-2 hash and raw `r‖s` signatures, RSA-PSS and RSASSA-PKCS1-v1_5 over a chosen hash and modulus size (3072-bit presets named after their JOSE identifiers), opaque key types, key-pair generation, sign, verify returning a boolean, public-key recomputation and constructors from bytes or `CryptoKey`s.

Module disposition: platform → `crypto.subtle.generateKey`, `crypto.subtle.sign(params, privateKey, data)` and `crypto.subtle.verify(params, publicKey, signature, data)` with `'Ed25519'`, `{ name: 'ECDSA', hash }`, `{ name: 'RSA-PSS', saltLength }` or `'RSASSA-PKCS1-v1_5'`

Package fate: see package summary (`crypto/index`)

## Exports (31)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Curve` | type | `platform` | `'P-256' \| 'P-384' \| 'P-521'` | The `namedCurve` strings |
| `Ed25519` | interface | `platform` | The algorithm name `'Ed25519'` | No parameters; 64-byte signatures |
| `Ecdsa` | interface | `platform` | Key: `EcKeyGenParams` `{ name: 'ECDSA', namedCurve: 'P-256' }`; call: `EcdsaParams` `{ name: 'ECDSA', hash: 'SHA-256' }` | Web Crypto ECDSA signatures are already raw `r‖s` (IEEE P1363), same as upstream and JOSE |
| `RsaPss` | interface | `platform` | Key: `RsaHashedKeyGenParams` `{ name: 'RSA-PSS', hash: 'SHA-256', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }`; call: `RsaPssParams` `{ name: 'RSA-PSS', saltLength: 32 }` | Salt length equals the hash output length, as upstream defaults |
| `RsaPkcs1v15` | interface | `platform` | Key: `{ name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }`; call: `'RSASSA-PKCS1-v1_5'` | The hash is fixed on the key |
| `Algorithm` | type | `platform` | `'Ed25519' \| EcKeyGenParams \| RsaHashedKeyGenParams` | What `generateKey` / `importKey` accept |
| `ed25519` | const | `platform` | `'Ed25519'` | The default choice for new systems |
| `ecdsaP256` | const | `platform` | Key `{ name: 'ECDSA', namedCurve: 'P-256' }`, call `{ name: 'ECDSA', hash: 'SHA-256' }` | JOSE ES256; 64-byte signature |
| `ecdsaP384` | const | `platform` | Key `{ name: 'ECDSA', namedCurve: 'P-384' }`, call `{ name: 'ECDSA', hash: 'SHA-384' }` | JOSE ES384; 96 bytes |
| `ecdsaP521` | const | `platform` | Key `{ name: 'ECDSA', namedCurve: 'P-521' }`, call `{ name: 'ECDSA', hash: 'SHA-512' }` | JOSE ES512; 132 bytes |
| `rsaPss` | const | `platform` | `{ name: 'RSA-PSS', hash, modulusLength, publicExponent: new Uint8Array([1, 0, 1]) }` and `{ name: 'RSA-PSS', saltLength }` | A builder function becomes two object literals |
| `rsaPkcs1v15` | const | `platform` | `{ name: 'RSASSA-PKCS1-v1_5', hash, modulusLength, publicExponent: new Uint8Array([1, 0, 1]) }` | Same |
| `rsaPssSha256` | const | `platform` | `{ name: 'RSA-PSS', hash: 'SHA-256', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }`; sign with `{ name: 'RSA-PSS', saltLength: 32 }` | JOSE PS256 |
| `rsaPssSha384` | const | `platform` | `{ name: 'RSA-PSS', hash: 'SHA-384', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }`; sign with `{ name: 'RSA-PSS', saltLength: 48 }` | JOSE PS384 |
| `rsaPssSha512` | const | `platform` | `{ name: 'RSA-PSS', hash: 'SHA-512', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }`; sign with `{ name: 'RSA-PSS', saltLength: 64 }` | JOSE PS512 |
| `rsaPkcs1v15Sha256` | const | `platform` | `{ name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }` | JOSE RS256; verify-only in new designs |
| `rsaPkcs1v15Sha384` | const | `platform` | `{ name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-384', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }` | JOSE RS384 |
| `rsaPkcs1v15Sha512` | const | `platform` | `{ name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-512', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }` | JOSE RS512 |
| `PrivateKey` | interface | `platform` | `CryptoKey` with `key.type === 'private'` | Opaque by construction; generate or import with `extractable: false` |
| `PublicKey` | interface | `platform` | `CryptoKey` with `key.type === 'public'` | Public keys are extractable by nature |
| `KeyPair` | interface | `platform` | `CryptoKeyPair` (`{ privateKey, publicKey }`) | Lib type, same field names |
| `isPrivateKey` | const | `platform` | `k instanceof CryptoKey && k.type === 'private'` | Add `&& k.usages.includes('sign')` to tell it from a key for another purpose |
| `isPublicKey` | const | `platform` | `k instanceof CryptoKey && k.type === 'public'` | One guard for every algorithm |
| `family` | const | `not-needed` | Nothing to call | Internal plumbing that upstream exports so its `KeyFormat` module can reach it; with one `CryptoKey` type there is no per-module family table |
| `Signature` | class | `platform` | Pair: `await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify']) as CryptoKeyPair`. Sign: `new Uint8Array(await crypto.subtle.sign('Ed25519', pair.privateKey, data))`. Verify: `await crypto.subtle.verify('Ed25519', publicKey, signature, data)` | No service. `verify` returns a boolean, for wrong-length signatures too; in an op: `if (!ok) return fail(new BadSignature())`. Signing has no expected failure |
| `layerWebCrypto` | const | `not-needed` | Nothing to write | No layers (CC-08). `globalThis.crypto` exists on every target runtime (C-02), so there is nothing to provide |
| `privateKey` | const | `platform` | `await crypto.subtle.importKey('pkcs8', Uint8Array.fromHex('302e020100300506032b657004220420' + seed.toHex()), 'Ed25519', false, ['sign'])` | PKCS#8 header plus the 32-byte seed (Web Crypto has no raw private import). Or `ed25519.sign(data, seed)` from `@noble/curves/ed25519.js` Node 24 (C-02; floor is Node ≥ 24, DL-36): `Buffer.from(bytes).toString('hex')`; `new Uint8Array(Buffer.from(s, 'hex'))`. |
| `publicKey` | const | `platform` | `await crypto.subtle.importKey('raw', bytes, 'Ed25519', true, ['verify'])`; ECDSA: `importKey('raw', point, { name: 'ECDSA', namedCurve: 'P-256' }, true, ['verify'])` | RSA public keys have no raw form: import `spki` or `jwk` (see `crypto/KeyFormat`) |
| `privateKeyFromCryptoKey` | const | `not-needed` | Nothing to convert: pass the private `CryptoKey` you already have | There is no second key type to wrap it in; `crypto.subtle` checks algorithm, type and usages on every call |
| `publicKeyFromCryptoKey` | const | `not-needed` | Nothing to convert: pass the public `CryptoKey` you already have | There is no second key type to wrap it in; `crypto.subtle` checks algorithm, type and usages on every call |
| `toBytes` | const | `platform` | Public: `new Uint8Array(await crypto.subtle.exportKey('raw', publicKey))`. Private (extractable Ed25519): `new Uint8Array(await crypto.subtle.exportKey('pkcs8', privateKey)).slice(-32)` | RSA keys export as `spki` / `pkcs8` / `jwk` only |

## You already have this

Eighteen algorithm exports to spell what Web Crypto spells with four names and a hash string.

**Already in the language or runtime** (`platform`, 27)

- `Signature.Curve` (type) → `'P-256' | 'P-384' | 'P-521'`
- `Signature.Ed25519` (interface) → The algorithm name `'Ed25519'`
- `Signature.Ecdsa` (interface) → Key: `EcKeyGenParams` `{ name: 'ECDSA', namedCurve: 'P-256' }`; call: `EcdsaParams` `{ name: 'ECDSA', hash: 'SHA-256' }`
- `Signature.RsaPss` (interface) → Key: `RsaHashedKeyGenParams` `{ name: 'RSA-PSS', hash: 'SHA-256', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }`; call: `RsaPssParams` `{ name: 'RSA-PSS', saltLength: 32 }`
- `Signature.RsaPkcs1v15` (interface) → Key: `{ name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }`; call: `'RSASSA-PKCS1-v1_5'`
- `Signature.Algorithm` (type) → `'Ed25519' | EcKeyGenParams | RsaHashedKeyGenParams`
- `Signature.ed25519` → `'Ed25519'`
- `Signature.ecdsaP256` → Key `{ name: 'ECDSA', namedCurve: 'P-256' }`, call `{ name: 'ECDSA', hash: 'SHA-256' }`
- `Signature.ecdsaP384` → Key `{ name: 'ECDSA', namedCurve: 'P-384' }`, call `{ name: 'ECDSA', hash: 'SHA-384' }`
- `Signature.ecdsaP521` → Key `{ name: 'ECDSA', namedCurve: 'P-521' }`, call `{ name: 'ECDSA', hash: 'SHA-512' }`
- `Signature.rsaPss` → `{ name: 'RSA-PSS', hash, modulusLength, publicExponent: new Uint8Array([1, 0, 1]) }` and `{ name: 'RSA-PSS', saltLength }`
- `Signature.rsaPkcs1v15` → `{ name: 'RSASSA-PKCS1-v1_5', hash, modulusLength, publicExponent: new Uint8Array([1, 0, 1]) }`
- `Signature.rsaPssSha256` → `{ name: 'RSA-PSS', hash: 'SHA-256', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }`; sign with `{ name: 'RSA-PSS', saltLength: 32 }`
- `Signature.rsaPssSha384` → `{ name: 'RSA-PSS', hash: 'SHA-384', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }`; sign with `{ name: 'RSA-PSS', saltLength: 48 }`
- `Signature.rsaPssSha512` → `{ name: 'RSA-PSS', hash: 'SHA-512', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }`; sign with `{ name: 'RSA-PSS', saltLength: 64 }`
- `Signature.rsaPkcs1v15Sha256` → `{ name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }`
- `Signature.rsaPkcs1v15Sha384` → `{ name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-384', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }`
- `Signature.rsaPkcs1v15Sha512` → `{ name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-512', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }`
- `Signature.PrivateKey` (interface) → `CryptoKey` with `key.type === 'private'`
- `Signature.PublicKey` (interface) → `CryptoKey` with `key.type === 'public'`
- `Signature.KeyPair` (interface) → `CryptoKeyPair` (`{ privateKey, publicKey }`)
- `Signature.isPrivateKey` → `k instanceof CryptoKey && k.type === 'private'`
- `Signature.isPublicKey` → `k instanceof CryptoKey && k.type === 'public'`
- `Signature.Signature` → Pair: `await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify']) as CryptoKeyPair`. Sign: `new Uint8Array(await crypto.subtle.sign('Ed25519', pair.privateKey, data))`. Verify: `await crypto.subtle.verify('Ed25519', publicKey, signature, data)`
- `Signature.privateKey` → `await crypto.subtle.importKey('pkcs8', Uint8Array.fromHex('302e020100300506032b657004220420' + seed.toHex()), 'Ed25519', false, ['sign'])` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `Buffer.from(bytes).toString('hex')`; `new Uint8Array(Buffer.from(s, 'hex'))`)
- `Signature.publicKey` → `await crypto.subtle.importKey('raw', bytes, 'Ed25519', true, ['verify'])`; ECDSA: `importKey('raw', point, { name: 'ECDSA', namedCurve: 'P-256' }, true, ['verify'])`
- `Signature.toBytes` → Public: `new Uint8Array(await crypto.subtle.exportKey('raw', publicKey))`. Private (extractable Ed25519): `new Uint8Array(await crypto.subtle.exportKey('pkcs8', privateKey)).slice(-32)`

**The concept is gone; write this instead** (`not-needed`, 4)

- `Signature.family` → Nothing to call
- `Signature.layerWebCrypto` → Nothing to write
- `Signature.privateKeyFromCryptoKey` → Nothing to convert: pass the private `CryptoKey` you already have
- `Signature.publicKeyFromCryptoKey` → Nothing to convert: pass the public `CryptoKey` you already have

## Use these instead

`rsaPkcs1v15Sha384`: a constant for everyone who was about to type `'SHA-384'` and lost their nerve.

- Nothing to install: Ed25519, ECDSA, RSA-PSS and RSASSA-PKCS1-v1_5 in `crypto.subtle`; `sign` / `verify` in `node:crypto` (also DER-encoded ECDSA)
- [jose](https://www.npmjs.com/package/jose): JWS, JWT and JWKS: sign and verify tokens, fetch and cache remote key sets. Fits because: the usual reason anyone signs in a web service; promise API on `CryptoKey`s, every target runtime.
- [@noble/curves](https://www.npmjs.com/package/@noble/curves): Ed25519, ECDSA (NIST curves, secp256k1) and Schnorr on raw byte keys. Fits because: audited, synchronous, no key-import step; covers secp256k1 and runtimes without Ed25519.

## Notes and gaps

- `publicKeyOf(privateKey)`: same JWK technique as in `crypto/KeyAgreement` (export as JWK, drop `d` and for RSA also `p`, `q`, `dp`, `dq`, `qi`, set `key_ops: ['verify']` and import with `['verify']`); on Node `createPublicKey(KeyObject.from(privateKey))`.
- DER-encoded ECDSA signatures (X.509, some payment APIs) are not what Web Crypto produces. On Node use `sign('sha256', data, { key, dsaEncoding: 'der' })` from `node:crypto`; elsewhere `@noble/curves` converts between the two forms.
- RSA key generation at 3072 bits takes hundreds of milliseconds and is not cancellable; generate keys at provisioning time, not in a request path.
- Ed25519 in Web Crypto: Node ≥ 24, Deno, Bun, Cloudflare Workers and current browsers. P-521 is missing in some browser engines; probe or use P-256 / P-384.

---
<!-- file: api/packages/effect/crypto/WebCrypto.md -->

# packages/effect/crypto/WebCrypto → better-effect

Upstream purpose: A swappable reference to the runtime's Web Crypto object (defaulting to the global one), a layer that replaces it, and a structural copy of the `CryptoKey` type so declarations compile without DOM typings.

Module disposition: platform → `globalThis.crypto` (`crypto.subtle`, `crypto.getRandomValues`, `crypto.randomUUID`); a `crypto: Crypto` field in `deps` only where a test must substitute it

Package fate: see package summary (`crypto/index`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `WebCrypto` | const | `platform` | `globalThis.crypto`, usually just `crypto.subtle.digest('SHA-256', data)`. To substitute it: declare `deps: { crypto: Crypto }` and call `deps.crypto.subtle…` | No service references (CC-03). Most code never needs to swap the implementation; tests can use the real one, it is deterministic for everything except random bytes |
| `layer` | const | `not-needed` | Nothing to write; or, when it is a declared dep: `run(op, { crypto: globalThis.crypto })` / `wire({ crypto: () => globalThis.crypto })` | No layers (CC-08). `globalThis.crypto` exists on every target runtime (C-02), so there is nothing to provide |
| `CryptoKey` | interface | `platform` | The global `CryptoKey` type (from `lib.dom.d.ts`, or `import type { webcrypto } from 'node:crypto'` → `webcrypto.CryptoKey`) | The type already ships with TypeScript's DOM lib and with `@types/node`; no structural copy |

## You already have this

A reference to a global, so the global can be provided. `globalThis.crypto` has been waiting patiently the whole time.

**Already in the language or runtime** (`platform`, 2)

- `WebCrypto.WebCrypto` → `globalThis.crypto`, usually just `crypto.subtle.digest('SHA-256', data)`. To substitute it: declare `deps: { crypto: Crypto }` and call `deps.crypto.subtle…`
- `WebCrypto.CryptoKey` (interface) → The global `CryptoKey` type (from `lib.dom.d.ts`, or `import type { webcrypto } from 'node:crypto'` → `webcrypto.CryptoKey`)

**The concept is gone; write this instead** (`not-needed`, 1)

- `WebCrypto.layer` → Nothing to write; or, when it is a declared dep: `run(op, { crypto: globalThis.crypto })` / `wire({ crypto: () => globalThis.crypto })`

## Use these instead

`WebCrypto.WebCrypto`: the Web Crypto API, now also available through the Web Crypto API.

- Nothing to install: `globalThis.crypto` on Node ≥ 24, Bun, Deno, browsers, Cloudflare Workers and Lambda; `node:crypto` for the few things Web Crypto lacks
- [@noble/hashes](https://www.npmjs.com/package/@noble/hashes): audited pure-TypeScript hashes, HMAC and KDFs for anything a runtime's Web Crypto does not implement. Fits because: plain synchronous functions on `Uint8Array`, zero dependencies, tree-shakable per algorithm.

## Notes and gaps

- CC-03 says dependencies are a plain declared object. `crypto` is a platform global like `fetch`: reach for it directly, and declare it in `deps` only when a test needs to control it (in practice: random bytes, see `crypto/SecureRandom`).
- Typings: a library that must compile without the DOM lib imports the type from `node:crypto` (`webcrypto.CryptoKey`) or adds `"lib": ["DOM"]`; better-effect itself ships no crypto typings.

---
<!-- file: api/packages/effect/crypto/index.md -->

# packages/effect/crypto/index → better-effect

Upstream purpose: The entry point of the `effect/crypto` subpath: re-exports the thirteen crypto modules as namespaces. Together they wrap Web Crypto (and bundled pure implementations of MD5 and the ChaCha20 family) as services with layers, opaque typed keys, one wrapped error type, key-format parsing, password hashing and secure id generation.

Module disposition: platform → `globalThis.crypto` (Web Crypto) and `node:crypto` called directly from op bodies, `airlock` + `NamedError` for the few expected failures; no `@better-effect/crypto` package; docs page "Cryptography: use the platform"

Package fate: not needed (the `effect/crypto` subpath of the `effect` package). The platform already is the API: Web Crypto on every target runtime (C-02, C-03, DL-03), `node:crypto` for MD5, ChaCha20-Poly1305, PKCS#1/SEC1 and synchronous variants. From better-effect it uses only `airlock` and `NamedError` (`@better-effect/core`) for typed failures, `redacted` / `reveal` (`@better-effect/config`) for raw secrets and `wire` / `lazy` (`@better-effect/wire`) to import keys once. `Password`, Argon2id, XChaCha20-Poly1305, UUID v7 and ULID are out of scope with npm picks. The only undecided point is Q-C17-01 (ship tagged crypto failures, or docs recipe only)

## Exports (13)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Aead` | namespace-re-export | `platform` | No namespace to import; see `crypto/Aead`: `await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, plaintext)` | No namespace barrels (C-06); the platform call is the API |
| `Cipher` | namespace-re-export | `platform` | No namespace to import; see `crypto/Cipher`: `await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, key, plaintext)` | No namespace barrels (C-06); the platform call is the API |
| `CryptoError` | namespace-re-export | `core` | No namespace to import; see `crypto/CryptoError`: `class DecryptFailed extends NamedError('DecryptFailed') {}` with `NamedError` from `@better-effect/core` | Flat tagged classes the app declares; everything else is a defect. Q-C17-01 asks whether to ship them |
| `Digest` | namespace-re-export | `platform` | No namespace to import; see `crypto/Digest`: `await crypto.subtle.digest('SHA-256', data)` | No namespace barrels (C-06); the platform call is the API |
| `Kdf` | namespace-re-export | `platform` | No namespace to import; see `crypto/Kdf`: `await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, ikm, 256)` | No namespace barrels (C-06); the platform call is the API |
| `KeyAgreement` | namespace-re-export | `platform` | No namespace to import; see `crypto/KeyAgreement`: `await crypto.subtle.deriveBits({ name: 'X25519', public: peerKey }, privateKey, 256)` | No namespace barrels (C-06); the platform call is the API |
| `KeyFormat` | namespace-re-export | `platform` | No namespace to import; see `crypto/KeyFormat`: `await crypto.subtle.importKey('spki', der, alg, true, ['verify'])` | No namespace barrels (C-06); the platform call is the API |
| `KeyWrap` | namespace-re-export | `platform` | No namespace to import; see `crypto/KeyWrap`: `await crypto.subtle.wrapKey('raw', dataKey, kek, 'AES-KW')` | No namespace barrels (C-06); the platform call is the API |
| `Mac` | namespace-re-export | `platform` | No namespace to import; see `crypto/Mac`: `await crypto.subtle.verify('HMAC', key, tag, data)` | No namespace barrels (C-06); the platform call is the API |
| `Password` | namespace-re-export | `out-of-scope` | No namespace to import; see `crypto/Password`: `await hash(reveal(password), params)` / `await verify(stored, reveal(password))` from `@node-rs/argon2` | Password hashing is a library pick, not something better-effect ships |
| `SecureRandom` | namespace-re-export | `platform` | No namespace to import; see `crypto/SecureRandom`: `crypto.getRandomValues(new Uint8Array(32))`, `crypto.randomUUID()` | No namespace barrels (C-06); the platform call is the API |
| `Signature` | namespace-re-export | `platform` | No namespace to import; see `crypto/Signature`: `await crypto.subtle.sign('Ed25519', privateKey, data)` | No namespace barrels (C-06); the platform call is the API |
| `WebCrypto` | namespace-re-export | `platform` | No namespace to import; see `crypto/WebCrypto`: `globalThis.crypto` | No namespace barrels (C-06); the platform call is the API |

## You already have this

Thirteen namespaces, each a service with a layer, in front of an API whose own name is `SubtleCrypto`. Subtlety was not preserved.

**Already in the language or runtime** (`platform`, 11)

- `index.Aead` → No namespace to import; see `crypto/Aead`: `await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, plaintext)`
- `index.Cipher` → No namespace to import; see `crypto/Cipher`: `await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, key, plaintext)`
- `index.Digest` → No namespace to import; see `crypto/Digest`: `await crypto.subtle.digest('SHA-256', data)`
- `index.Kdf` → No namespace to import; see `crypto/Kdf`: `await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, ikm, 256)`
- `index.KeyAgreement` → No namespace to import; see `crypto/KeyAgreement`: `await crypto.subtle.deriveBits({ name: 'X25519', public: peerKey }, privateKey, 256)`
- `index.KeyFormat` → No namespace to import; see `crypto/KeyFormat`: `await crypto.subtle.importKey('spki', der, alg, true, ['verify'])`
- `index.KeyWrap` → No namespace to import; see `crypto/KeyWrap`: `await crypto.subtle.wrapKey('raw', dataKey, kek, 'AES-KW')`
- `index.Mac` → No namespace to import; see `crypto/Mac`: `await crypto.subtle.verify('HMAC', key, tag, data)`
- `index.SecureRandom` → No namespace to import; see `crypto/SecureRandom`: `crypto.getRandomValues(new Uint8Array(32))`, `crypto.randomUUID()`
- `index.Signature` → No namespace to import; see `crypto/Signature`: `await crypto.subtle.sign('Ed25519', privateKey, data)`
- `index.WebCrypto` → No namespace to import; see `crypto/WebCrypto`: `globalThis.crypto`

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `index.Password` → No namespace to import; see `crypto/Password`: `await hash(reveal(password), params)` / `await verify(stored, reveal(password))` from `@node-rs/argon2`

**Provided by better-effect** (1)

- `index.CryptoError` → No namespace to import; see `crypto/CryptoError`: `class DecryptFailed extends NamedError('DecryptFailed') {}` with `NamedError` from `@better-effect/core` (`core`)

## Use these instead

`effect/crypto`: a standard library's standard library for the part of the platform that was already standardised.

- Nothing to install: Web Crypto (`crypto.subtle`, `crypto.getRandomValues`, `crypto.randomUUID`) on every target runtime, plus `node:crypto` on Node, Bun, Deno and Workers with Node compatibility
- [jose](https://www.npmjs.com/package/jose): JWT, JWS, JWE, JWK and JWKS on top of Web Crypto. Fits because: the usual application-level need behind "crypto"; promise API, `CryptoKey`s in and out, every target runtime.
- [@noble/hashes](https://www.npmjs.com/package/@noble/hashes): audited pure-TypeScript hashes, HMAC, HKDF, PBKDF2, scrypt, Argon2. Fits because: fills Web Crypto's gaps (MD5, SHA-3, BLAKE) with synchronous functions and zero dependencies.
- [@noble/ciphers](https://www.npmjs.com/package/@noble/ciphers): audited pure-TypeScript ChaCha20-Poly1305, XChaCha20-Poly1305 and AES modes. Fits because: the ciphers Web Crypto lacks, as plain functions on `Uint8Array`.

## Notes and gaps

- Package fate: not needed. G2 has no crypto package and this batch proposes none. Reasons: C-03 and DL-03 (standards over own implementations), QG-08 (footprint), and the security argument that a thin typed layer over audited primitives adds risk without adding guarantees.
- Suggested docs page (platform-note): "Cryptography: use the platform". Sections named after the upstream modules so migrants can find them (Aead, Cipher, Digest, Kdf, KeyAgreement, KeyFormat, KeyWrap, Mac, Password, SecureRandom, Signature, WebCrypto, CryptoError), each showing the upstream call next to the `crypto.subtle` / `node:crypto` line, and the three recipes from this batch: webhook HMAC verification, envelope encryption, password hash-verify-rehash.
- What better-effect contributes around the platform calls: (1) `airlock({ classify: () => new DecryptFailed() })(() => crypto.subtle.decrypt(…))` turns the one expected rejection into a declared error; (2) `wire` / `lazy()` import keys once per process or warm container (B-05); (3) `redacted` / `reveal` keep raw secrets out of logs; (4) the ambient `now()` drives timestamp tolerances and time-ordered ids so tests stay deterministic (B-03).
- Open question Q-C17-01 (see `crypto/CryptoError`): ship `DecryptFailed` / `InvalidKey` and a `DOMException` mapper in a `@better-effect/*` package, or keep it a docs recipe. This batch assumes recipe only.
- Runtime floor and snippets: several snippets use `Uint8Array.prototype.toHex` / `fromHex` / `toBase64` / `fromBase64` (ES2026), which Node 24 (the DL-36 floor) does not have; each module file gives the `Buffer` spelling. All `crypto.subtle` snippets in this batch were run on Node 22.
- Other upstream subpaths build on this one (`effect/jose`, `effect/encoding`, event-log encryption, the chat webhook verifiers, the Bedrock SigV4 signer). Their batches should point here for primitives and at `jose` for tokens.
- Codemod note for `@better-effect/cli`: these mappings are not mechanical (services become direct calls, key objects become `CryptoKey`s with explicit usages). Flag `effect/crypto` imports for manual migration with a link to the docs page rather than rewriting them.
