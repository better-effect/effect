# Conversion bundle C34-platform-03 (platform-deno part 2, platform-node-shared part 1 (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/platform/deno/DenoHttpClient.md -->

# packages/platform/deno/DenoHttpClient → better-effect

Upstream purpose: Makes the Fetch-based HTTP client usable with a custom `Deno.HttpClient` (proxy, client certificates, connection pool settings). It re-exports the whole Fetch client module, adds a scoped constructor that closes the Deno client when done, and a layer that attaches the client to every request.

Module disposition: platform → `fetch(url, { client, signal })` with a `Deno.HttpClient` created once in `wire` and closed on disposal; plain `fetch` in `deps` otherwise

Package fate: see package summary (`index`)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `*` | star-re-export | `platform` | `deps: { fetch: typeof fetch }` and `await deps.fetch(url, { signal })`; every re-exported name is mapped in `packages/effect/http/FetchHttpClient` (C22) | Star re-export of the Fetch client module: `Fetch` → the `fetch` dep, `RequestInit` → a defaults wrapper function, `layer` → nothing to wire. Not repeated here |
| `Options` | type | `platform` | `Deno.CreateHttpClientOptions` (`{ proxy, caCerts, cert, key, poolMaxIdlePerHost, poolIdleTimeout, http1, http2 }`) | The runtime's own options type |
| `makeClient` | const | `platform` | `using client = Deno.createHttpClient({ proxy: { url: proxyUrl } }); const res = await fetch(url, { client, signal })` | `Deno.HttpClient` is disposable, so `using` closes it (CC-05). Long-lived: `resource(async () => Deno.createHttpClient(options), (c) => c.close())` in `wire` |
| `layerOptions` | const | `platform` | `wire({ fetch: () => { const client = Deno.createHttpClient(options); return ((input, init) => fetch(input, { ...init, client })) as typeof fetch } })` | The whole layer is a closure over `fetch`. Ops keep declaring `deps: { fetch: typeof fetch }` and never learn which runtime they are on. No layers (CC-08); the composition root is `wire({ … })` |

## You already have this

A layer that adds one property to the second argument of `fetch`. The property was already documented.

**The platform already does it** (`platform`, 4)

- `DenoHttpClient.*` (everything re-exported from `effect/http/FetchHttpClient`) → `deps: { fetch: typeof fetch }` and `await deps.fetch(url, { signal })`; every re-exported name is mapped in `packages/effect/http/FetchHttpClient` (C22)
- `DenoHttpClient.Options` → `Deno.CreateHttpClientOptions` (`{ proxy, caCerts, cert, key, poolMaxIdlePerHost, poolIdleTimeout, http1, http2 }`)
- `DenoHttpClient.makeClient` → `using client = Deno.createHttpClient({ proxy: { url: proxyUrl } }); const res = await fetch(url, { client, signal })`
- `DenoHttpClient.layerOptions` → `wire({ fetch: () => { const client = Deno.createHttpClient(options); return ((input, init) => fetch(input, { ...init, client })) as typeof fetch } })`

## Use these instead

Nothing to install: `fetch` and `Deno.createHttpClient` are built in.

- [ky](https://www.npmjs.com/package/ky): small `fetch` wrapper with retries, hooks and JSON helpers. Fits because: takes a `fetch` option, so the dep you inject stays the seam for tests; MIT.
- [undici](https://www.npmjs.com/package/undici): the HTTP client under Node's `fetch`, with pools, proxies and interceptors. Fits because: configure a dispatcher once, keep calling `fetch(url, { signal })`; MIT.

## Notes and gaps

- The `client` option of `fetch` is Deno-only. Code that must also run on Node sets a proxy through an undici dispatcher (`setGlobalDispatcher(new EnvHttpProxyAgent())`) at the entry point; the op is identical on both because it only sees `deps.fetch`.
- Retries, timeouts and typed failures around `fetch` are `@better-effect/core` (`retry`, `timeout`, `airlock`), as shown in C22 `http/HttpClient`.

---
<!-- file: api/packages/platform/deno/DenoHttpPlatform.md -->

# packages/platform/deno/DenoHttpPlatform → better-effect

Upstream purpose: The Deno implementation of the HTTP platform service: turns a file path or a `File` into a response body (with byte ranges, content type guessed from the extension and a content length), and compresses responses with the Web compression stream for gzip/deflate and `node:zlib` for brotli and zstd.

Module disposition: platform → `new Response((await Deno.open(path)).readable)`; static-file middleware (`serveStatic` from `hono/deno`) for ranges, ETags and content types; `CompressionStream` or `compress()` middleware

Package fate: see package summary (`index`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `make` | const | `platform` | `const file = await Deno.open(path); return new Response(file.readable, { headers: { 'content-type': 'application/pdf', 'content-length': String((await file.stat()).size) } })` | The readable closes the file when the body is consumed or cancelled. A byte range: `await file.seek(start, Deno.SeekMode.Start)` and stop after `end - start + 1` bytes; in practice `app.use('/static/*', serveStatic({ root: './public' }))` from `hono/deno` does ranges, ETags and types. A `File` or `Blob`: `new Response(blob.slice(offset, offset + length))` |
| `layer` | const | `not-needed` | Nothing to wire: the handler returns the `Response` | No layers (CC-08); the composition root is `wire({ … })`. Compression: `app.use(compress())` from `hono/compress`, or `body.pipeThrough(new CompressionStream('gzip'))` (C22 `http/HttpPlatform`) |

## You already have this

A service for "open file, put it in a Response". Deno calls that `file.readable`.

**The platform already does it** (`platform`, 1)

- `DenoHttpPlatform.make` → `const file = await Deno.open(path); return new Response(file.readable, { headers: { 'content-type': 'application/pdf', 'content-length': String((await file.stat()).size) } })`

**The concept is gone; write this instead** (`not-needed`, 1)

- `DenoHttpPlatform.layer` → Nothing to wire: the handler returns the `Response`

## Use these instead

Nothing to install for the basics: `Deno.open`, `Response`, `CompressionStream`.

- [hono](https://www.npmjs.com/package/hono): web framework on the Fetch API; `Deno.serve(app.fetch)` is the whole Deno integration. Fits because: handlers are plain async functions that call `run(op, deps)`; same app on Node, Bun, Deno and Workers; MIT.
- [fflate](https://www.npmjs.com/package/fflate): fast pure-JS gzip, deflate and zip. Fits because: for runtimes without `node:zlib` when `CompressionStream` is not enough; MIT.

## Notes and gaps

- Content type from a file extension: the static middleware does it; standalone, `contentType(extname(path))` from the JSR packages `@std/media-types` and `@std/path` (Deno standard library, MIT, not on npm).
- ETag generation is C22 `http/Etag` → platform (a string built from size and mtime).
- Brotli and zstd on Deno go through `node:zlib` exactly as on Node; see `node-shared/NodeHttpCompression` in this batch.

---
<!-- file: api/packages/platform/deno/DenoHttpServer.md -->

# packages/platform/deno/DenoHttpServer → better-effect

Upstream purpose: Runs the upstream HTTP server abstraction on `Deno.serve`: TCP, TLS or Unix socket listeners, a swappable request handler that answers 503 until an app is mounted, WebSocket upgrades, client-abort propagation into the handler and graceful shutdown with a time limit when the scope closes. Layers bundle the server with file, path, ETag and platform services, read options from config, or start a throwaway loopback server with a client for tests.

Module disposition: out-of-scope (recipe: airlocks/hono.ts; Q-P3-18 open: disposition word) → `Deno.serve({ port, signal }, app.fetch)` with a Fetch-style framework (Hono through the Hono recipe (`airlocks/hono.ts`)) whose handlers call `run(op, deps, { signal: c.req.raw.signal })`; `await server.shutdown()` for graceful stop

Package fate: see package summary (`index`)

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ServeOptions` | type | `platform` | `Deno.ServeTcpOptions \| (Deno.ServeTcpOptions & Deno.TlsCertifiedKeyPem) \| Deno.ServeUnixOptions`, e.g. `{ port: 8443, cert, key }` or `{ path: '/run/app.sock' }` | The runtime's own types. `signal` and `onError` stay available because nothing wraps them |
| `WebSocketOptions` | type | `platform` | `const { socket, response } = Deno.upgradeWebSocket(req, { protocol, idleTimeout }); socket.onmessage = (e) => handle(e.data); return response` | `Deno.UpgradeWebSocketOptions`. With Hono: `upgradeWebSocket` from `hono/deno`. Bounded inbox for a slow consumer: `channel` from `@better-effect/sync`, as in C30 `socket/Socket`; a shipped bridge is Q-C30-02 |
| `make` | const | `out-of-scope` | `const server = Deno.serve({ port: 8000, signal, onListen: ({ port }) => console.info('listening on', port) }, app.fetch); await server.finished` | `app` is a Hono app whose routes run ops through the Hono recipe (`airlocks/hono.ts`) (C22 `http/HttpServer` → recipe). Aborting `signal` stops accepting and `finished` resolves once in-flight requests end; `await server.shutdown()` does the same on demand. The bound address is `server.addr`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `layerServer` | const | `not-needed` | `await runMain(op<{}>('main')(async ({ signal }) => { await Deno.serve({ port, signal }, app.fetch).finished }), deps)` | No layers (CC-08); the composition root is `wire({ … })`. `runMain` is the accepted the process-main recipe (`airlocks/main.ts`) proposal; its status on Deno is Q-C33-01 (see `DenoRuntime`). Upstream's 20-second shutdown limit is `timeout` around `server.shutdown()` |
| `layerHttpServices` | const | `not-needed` | Nothing to provide | Bundles file-system, path, ETag, platform and process services for upstream handlers. None of them exist as services here: handlers import `node:fs/promises` or declare a port in `deps` |
| `layer` | const | `not-needed` | `Deno.serve({ port }, app.fetch)` in the entry point, deps from `wire({ … })` | No layers (CC-08); the composition root is `wire({ … })` |
| `layerTest` | const | `out-of-scope` | `const res = await app.request('/users/1')` (no socket). With a real listener: `const server = Deno.serve({ hostname: '127.0.0.1', port: 0, onListen() {} }, app.fetch); const res = await fetch('http://127.0.0.1:' + server.addr.port + '/users/1'); await server.shutdown()` | Port 0 asks the system for a free port, as upstream does. `await using` works too: `Deno.HttpServer` is async-disposable. Ops under the handlers get `fakeDeps` from `@better-effect/test`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `layerConfig` | const | `package` | `const cfg = await use(config(ServerConfig, envSource(Deno.env.toObject()))); Deno.serve({ port: cfg.PORT, hostname: cfg.HOST, signal }, app.fetch)` with `const ServerConfig = z.object({ PORT: z.pipe(z.pipe(z.string(), z.transform(Number)), z.int()), HOST: z.prefault(z.string(), '0.0.0.0') })` | `@better-effect/config` reads and validates, then the values are ordinary arguments (`config(schema, source)` and `envSource` as spelled in CONVENTIONS; valibot here, any Standard Schema validator works). A bad value is a typed config failure before the listener starts |

## You already have this

Seven hundred lines to give `Deno.serve` a handler. It takes one as its second argument.

**In another `@better-effect/*` package** (`package`, 1)

- `DenoHttpServer.layerConfig` → `const cfg = await use(config(ServerConfig, envSource(Deno.env.toObject()))); Deno.serve({ port: cfg.PORT, hostname: cfg.HOST, signal }, app.fetch)` with `const ServerConfig = z.object({ PORT: z.pipe(z.pipe(z.string(), z.transform(Number)), z.int()), HOST: z.prefault(z.string(), '0.0.0.0') })`

**The platform already does it** (`platform`, 2)

- `DenoHttpServer.ServeOptions` → `Deno.ServeTcpOptions | (Deno.ServeTcpOptions & Deno.TlsCertifiedKeyPem) | Deno.ServeUnixOptions`, e.g. `{ port: 8443, cert, key }` or `{ path: '/run/app.sock' }`
- `DenoHttpServer.WebSocketOptions` → `const { socket, response } = Deno.upgradeWebSocket(req, { protocol, idleTimeout }); socket.onmessage = (e) => handle(e.data); return response`

**A recipe (user-owned airlock) over a library** (`out-of-scope`, recipe (Q-P3-18), 2)

- `DenoHttpServer.make` → `const server = Deno.serve({ port: 8000, signal, onListen: ({ port }) => console.info('listening on', port) }, app.fetch); await server.finished`
- `DenoHttpServer.layerTest` → `const res = await app.request('/users/1')` (no socket). With a real listener: `const server = Deno.serve({ hostname: '127.0.0.1', port: 0, onListen() {} }, app.fetch); const res = await fetch('http://127.0.0.1:' + server.addr.port + '/users/1'); await server.shutdown()`

**The concept is gone; write this instead** (`not-needed`, 3)

- `DenoHttpServer.layerServer` → `await runMain(op<{}>('main')(async ({ signal }) => { await Deno.serve({ port, signal }, app.fetch).finished }), deps)`
- `DenoHttpServer.layerHttpServices` → Nothing to provide
- `DenoHttpServer.layer` → `Deno.serve({ port }, app.fetch)` in the entry point, deps from `wire({ … })`

## Use these instead

Nothing to install for the listener: `Deno.serve`.

- [hono](https://www.npmjs.com/package/hono): web framework on the Fetch API; `Deno.serve(app.fetch)` is the whole Deno integration. Fits because: handlers are plain async functions that call `run(op, deps)`; same app on Node, Bun, Deno and Workers; MIT.
- [crossws](https://www.npmjs.com/package/crossws): one WebSocket server handler API across Node, Bun, Deno and Workers. Fits because: hooks are plain async functions, each a natural place to call `run(op, deps)`; MIT.
- [valibot](https://www.npmjs.com/package/valibot): Standard Schema validator. Fits because: validates config and message shapes through `decode(schema)(input)`; MIT.

## Notes and gaps

- Client aborts: Deno aborts `request.signal` when the client disconnects; passing it to `run(op, deps, { signal })` cancels the op (CC-02). Upstream wires the same event to a fiber interrupt.
- The "503 until an app is mounted" handler stack exists so upstream layers can swap apps at run time. With one `app.fetch` there is nothing to swap; for blue/green inside one process, keep `let handler = appA.fetch` and serve `(req, info) => handler(req, info)`.
- `CONNECT` requests are answered 501 upstream; Hono answers 404 for unrouted methods. If a proxy probes you with `CONNECT`, add the one-line guard before `app.fetch`.
- HTTP API definitions on top of the server are C21 (recipe: oRPC, Hono, Fastify).

---
<!-- file: api/packages/platform/deno/DenoHttpServerRequest.md -->

# packages/platform/deno/DenoHttpServerRequest → better-effect

Upstream purpose: One accessor that returns the Web `Request` hidden inside the upstream server-request wrapper when running on Deno.

Module disposition: platform → the Web `Request` itself: the handler's first argument (`c.req.raw` in Hono)

Package fate: see package summary (`index`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `toDenoServerRequest` | const | `platform` | `Deno.serve((req, info) => handle(req, info.remoteAddr))`; in Hono `c.req.raw` | Nothing was wrapped, so nothing to unwrap (C22 `http/HttpServerRequest` → platform). The peer address is the handler's second argument |

## You already have this

An escape hatch back to the object you were handed before it was wrapped.

**The platform already does it** (`platform`, 1)

- `DenoHttpServerRequest.toDenoServerRequest` → `Deno.serve((req, info) => handle(req, info.remoteAddr))`; in Hono `c.req.raw`

## Use these instead

Nothing to install: `Request` is a global.

- [hono](https://www.npmjs.com/package/hono): web framework on the Fetch API; `Deno.serve(app.fetch)` is the whole Deno integration. Fits because: handlers are plain async functions that call `run(op, deps)`; same app on Node, Bun, Deno and Workers; MIT.

## Notes and gaps

- Ops never receive the `Request`: the handler decodes what it needs with `decode(schema)(input)` and passes values (CC-04).

---
<!-- file: api/packages/platform/deno/DenoKeyValueStore.md -->

# packages/platform/deno/DenoKeyValueStore → better-effect

Upstream purpose: Two layers that back the upstream key-value service with Deno's `localStorage` (kept between runs, per origin or entry point) and `sessionStorage` (kept for the process lifetime).

Module disposition: platform → `localStorage` / `sessionStorage` behind an app-defined three-method port in `deps` (C25 `persistence/KeyValueStore`); the exported port type is Q-C25-01

Package fate: see package summary (`index`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layerLocalStorage` | const | `platform` | `wire({ store: () => storageKeyValueStore(localStorage) })`; underneath `localStorage.getItem(key) ?? undefined`, `localStorage.setItem(key, value)`, `localStorage.removeItem(key)` | `storageKeyValueStore` is the ten-line recipe from C25 `KeyValueStore.layerStorage`. Whether a `@better-effect/*` package exports the `KeyValueStore` port type is Q-C25-01 (open). No layers (CC-08); the composition root is `wire({ … })` |
| `layerSessionStorage` | const | `platform` | `wire({ store: () => storageKeyValueStore(sessionStorage) })`; in a server process a `new Map<string, string>()` does the same job | Process-lifetime storage. Typed values: `decode(Schema)(JSON.parse(raw))` |

## You already have this

Two layers, each a lambda returning a global.

**The platform already does it** (`platform`, 2)

- `DenoKeyValueStore.layerLocalStorage` → `wire({ store: () => storageKeyValueStore(localStorage) })`; underneath `localStorage.getItem(key) ?? undefined`, `localStorage.setItem(key, value)`, `localStorage.removeItem(key)`
- `DenoKeyValueStore.layerSessionStorage` → `wire({ store: () => storageKeyValueStore(sessionStorage) })`; in a server process a `new Map<string, string>()` does the same job

## Use these instead

Nothing to install: `localStorage` and `sessionStorage` are Deno globals.

- [keyv](https://www.npmjs.com/package/keyv): key-value interface over memory, Redis, SQL and files, with TTL. Fits because: promise API that sits behind a three-method port in `deps`; MIT.
- [@upstash/redis](https://www.npmjs.com/package/@upstash/redis): Redis over HTTP for fetch-only runtimes. Fits because: no sockets, so it works on Deno Deploy and Workers; plain promises; MIT.

## Notes and gaps

- Deno also ships a real key-value database, `Deno.openKv()` (atomic operations, queues, watch). It is unrelated to this module; check its stability flag for your Deno version before depending on it.
- `setItem` throws when the quota (about 10 MB in Deno) is exceeded: lift it with `airlock` into a `NamedError` failure if the op should recover, otherwise it is a defect (DL-27).

---
<!-- file: api/packages/platform/deno/DenoMultipart.md -->

# packages/platform/deno/DenoMultipart → better-effect

Upstream purpose: Parses the body of a Web `Request` as multipart form data: either as a stream of parts (fields and files) or persisted, with files written to a temporary directory that is removed when the scope closes.

Module disposition: platform → `await request.formData()` for ordinary forms; a streaming parser library for uploads too large to buffer (C22 `http/Multipart`)

Package fate: see package summary (`index`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `stream` | const | `out-of-scope` | `for await (const part of parseMultipartRequest(request, { maxFileSize })) { if (part.isFile) await save(part); else fields[part.name!] = part.text }` from `@remix-run/multipart-parser`; small forms: `const form = await request.formData()` | A multipart parser is not ours to ship (C22 `http/MultipartParser` → out-of-scope). Size-limit and malformed-body errors from the parser become a `NamedError` `MultipartError` with its `kind` through `airlock` |
| `persisted` | const | `out-of-scope` | `const dir = await Deno.makeTempDir({ prefix: 'upload-' }); await using _ = { [Symbol.asyncDispose]: () => Deno.remove(dir, { recursive: true }) }; for await (const part of parseMultipartRequest(request)) if (part.isFile) await Deno.writeFile(dir + '/' + crypto.randomUUID(), part.bytes)` | Same shape as C22 `Multipart.toPersisted`, with Deno's file calls. The directory goes away when the block exits (CC-05). Never use the client's file name as a path |

## You already have this

The `Request` was already carrying a `formData()` method. It just was not asked.

**Not our product area; write this instead** (`out-of-scope`, 2)

- `DenoMultipart.stream` → `for await (const part of parseMultipartRequest(request, { maxFileSize })) { if (part.isFile) await save(part); else fields[part.name!] = part.text }` from `@remix-run/multipart-parser`; small forms: `const form = await request.formData()`
- `DenoMultipart.persisted` → `const dir = await Deno.makeTempDir({ prefix: 'upload-' }); await using _ = { [Symbol.asyncDispose]: () => Deno.remove(dir, { recursive: true }) }; for await (const part of parseMultipartRequest(request)) if (part.isFile) await Deno.writeFile(dir + '/' + crypto.randomUUID(), part.bytes)`

## Use these instead

Nothing to install for ordinary forms: `request.formData()`.

- [@remix-run/multipart-parser](https://www.npmjs.com/package/@remix-run/multipart-parser): streaming multipart parser for any Fetch `Request`. Fits because: an async iterator of parts with backpressure; runtime-neutral; MIT.
- [hono](https://www.npmjs.com/package/hono): web framework on the Fetch API; `Deno.serve(app.fetch)` is the whole Deno integration. Fits because: handlers are plain async functions that call `run(op, deps)`; same app on Node, Bun, Deno and Workers; MIT.
- [valibot](https://www.npmjs.com/package/valibot): Standard Schema validator. Fits because: validates config and message shapes through `decode(schema)(input)`; MIT.

## Notes and gaps

- Field validation after parsing: `decode(UploadForm)(Object.fromEntries(form))` with any Standard Schema validator.
- Hono: `await c.req.parseBody()` wraps `formData()`; it buffers, so the streaming parser is still the answer for large files.

---
<!-- file: api/packages/platform/deno/DenoPath.md -->

# packages/platform/deno/DenoPath → better-effect

Upstream purpose: Provides the upstream path service on Deno from the Deno standard library: host-default, POSIX and Windows flavours, plus conversion between file URLs and paths that reports a bad URL as a typed argument error.

Module disposition: platform → `node:path` (works on Deno), with `posix` / `win32` for a fixed flavour and `fileURLToPath` / `pathToFileURL` from `node:url`; or the JSR package `@std/path` in Deno-only code

Package fate: see package summary (`index`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layerPosix` | const | `platform` | `import { posix } from 'node:path'; posix.join('a', 'b')` | For paths that must use `/` whatever the host is (URLs, archive entries, container paths) |
| `layerWin32` | const | `platform` | `import { win32 } from 'node:path'; win32.normalize('C:\\Users\\x\\..\\y')` | For manipulating Windows paths from any host |
| `layer` | const | `not-needed` | `import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url'` | An import, not a service lookup (C10 `Path` → platform). No layers (CC-08); the composition root is `wire({ … })`. `fileURLToPath` throws a `TypeError` on a non-file URL: a wrong argument is a defect (DL-27), as in C10 `PlatformError.BadArgument` |

## You already have this

Dependency injection for `join`.

**The platform already does it** (`platform`, 2)

- `DenoPath.layerPosix` → `import { posix } from 'node:path'; posix.join('a', 'b')`
- `DenoPath.layerWin32` → `import { win32 } from 'node:path'; win32.normalize('C:\\Users\\x\\..\\y')`

**The concept is gone; write this instead** (`not-needed`, 1)

- `DenoPath.layer` → `import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url'`

## Use these instead

Nothing to install: `node:path` and `node:url` are available on Deno.

- [pathe](https://www.npmjs.com/package/pathe): path functions that always use forward slashes. Fits because: drop-in for `node:path` when Windows separators must never appear (config files, URLs); MIT.

## Notes and gaps

- In Deno-only code the standard library spelling is `import { join, fromFileUrl, toFileUrl } from 'jsr:@std/path'` (MIT, on JSR rather than npm). Library code that should run everywhere (C-02) uses `node:path`.
- Module-relative paths need no path library at all: `new URL('./data.json', import.meta.url)`, or `import.meta.dirname`.

---
<!-- file: api/packages/platform/deno/DenoRedis.md -->

# packages/platform/deno/DenoRedis → better-effect

Upstream purpose: Connects the upstream Redis service to the `@db/redis` client on Deno: builds the client from a URL or individual options, exposes the raw client with a helper that turns rejected promises into a Redis error, opens extra connections for pooled and pub/sub use, and closes everything with the scope. A second layer reads the options from config.

Module disposition: out-of-scope → the Redis client itself in `deps` (`ioredis` through an `npm:` specifier, or `@upstash/redis` on fetch-only deployments), calls lifted with `airlock`; a thin a user-owned redis recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/redis.ts`) is Q-C25-02 (current assumption: recipe)

Package fate: see package summary (`index`)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `RedisOptions` | type | `out-of-scope` | `new Redis(Deno.env.get('REDIS_URL')!)` or `new Redis({ host, port, username, password, tls: {} })` (`RedisOptions` from `ioredis`) | The driver's own options type. A URL and separate fields are both accepted by the driver; no merging code needed |
| `DenoRedis` | class | `out-of-scope` | `deps: { redis: Redis }` and `await use(airlock({ classify: (cause) => new RedisFailed({ cause }) })(() => deps.redis.get(key)))` | The upstream service is "the raw client plus a `use` helper"; `airlock` is that helper. `class RedisFailed extends NamedError('RedisFailed')<{ cause: unknown }> {}` as in C25. No service tags (CC-03, CC-08). Whether a recipe ships these lines is Q-C25-02 (open, user-owned) |
| `layer` | const | `out-of-scope` | `wire({ redis: () => resource(async () => new Redis(url), (r) => r.quit()) })` | Connect once, quit on disposal (CC-05). Pub/sub needs its own connection: `const sub = deps.redis.duplicate(); await sub.subscribe(channel); sub.on('message', onMessage)`. Dedicated-connection pools: Q-C10-02. No layers (CC-08); the composition root is `wire({ … })` |
| `layerConfig` | const | `out-of-scope` | `wire({ config: () => config(z.object({ REDIS_URL: z.url() }), envSource(Deno.env.toObject())), redis: ({ config }: { config: Config }) => resource(async () => new Redis(config.REDIS_URL), (r) => r.quit()) })` | Config is a dep like any other (`@better-effect/config`); the Redis factory reads it. Spelling of `config` / `envSource` as in CONVENTIONS |

## You already have this

A Redis client wrapped so it can be handed back to you as `client`.

**Not our product area; write this instead** (`out-of-scope`, 4)

- `DenoRedis.RedisOptions` → `new Redis(Deno.env.get('REDIS_URL')!)` or `new Redis({ host, port, username, password, tls: {} })` (`RedisOptions` from `ioredis`)
- `DenoRedis.DenoRedis` → `deps: { redis: Redis }` and `await use(airlock({ classify: (cause) => new RedisFailed({ cause }) })(() => deps.redis.get(key)))`
- `DenoRedis.layer` → `wire({ redis: () => resource(async () => new Redis(url), (r) => r.quit()) })`
- `DenoRedis.layerConfig` → `wire({ config: () => config(z.object({ REDIS_URL: z.url() }), envSource(Deno.env.toObject())), redis: ({ config }: { config: Config }) => resource(async () => new Redis(config.REDIS_URL), (r) => r.quit()) })`

## Use these instead

- [ioredis](https://www.npmjs.com/package/ioredis): Redis client with cluster, sentinel, pipelines and pub/sub. Fits because: promise API lifted with `airlock`; runs on Node, Bun and Deno (`npm:` specifier); MIT.
- [@upstash/redis](https://www.npmjs.com/package/@upstash/redis): Redis over HTTP for fetch-only runtimes. Fits because: no sockets, so it works on Deno Deploy and Workers; plain promises; MIT.
- [keyv](https://www.npmjs.com/package/keyv): key-value interface over memory, Redis, SQL and files, with TTL. Fits because: promise API that sits behind a three-method port in `deps`; MIT.

## Notes and gaps

- Fate follows C25 `persistence/Redis` → out-of-scope, docs page "Queues and Redis: bring a client library". Nothing here is Deno-specific once the client comes from npm.
- The Deno-native client upstream uses lives on JSR (`@db/redis`), not npm; it works the same way behind `airlock` if you prefer it.
- Redis as a cache backend for `memo` is Q-C11-03 (memo store port); as a KV port it is Q-C25-01.

---
<!-- file: api/packages/platform/deno/DenoRuntime.md -->

# packages/platform/deno/DenoRuntime → better-effect

Upstream purpose: The process entry point for Deno: runs a program, interrupts it on SIGINT or SIGTERM, lets a teardown function choose the exit code, and exits explicitly when a signal arrived or the code is non-zero.

Module disposition: new-in-be → `runMain(op, deps, { exitCode? })` from the proposed the process-main recipe (`airlocks/main.ts`) (proposal from P01/C11, reused; it uses only `node:process`, which Deno implements)

Package fate: see package summary (`index`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `runMain` | const | `new-in-be` | `import { runMain } from './airlocks/main.ts'` then `await runMain(main, deps)`. By hand, Deno-native: `const c = new AbortController(); for (const s of ['SIGINT', 'SIGTERM'] as const) Deno.addSignalListener(s, () => c.abort()); const r = await run(main, deps, { signal: c.signal }); Deno.exitCode = r.kind === 'ok' ? 0 : 1` | Reuses the accepted `runMain` proposal (P01, C11 `Runtime`); not a new proposal. Whether it is tested and documented for Deno: Q-C33-01 (open, recorded by C33 for `BunRuntime`; covers the unnumbered open item of P03 `platform/runtime.mdx`): is the process-main recipe (`airlocks/main.ts`) `runMain` the single tested and documented entry point for Node, Bun and Deno (it touches only `node:process` signals and `process.exitCode`), or do Bun and Deno users get the hand-written version only? Working assumption there: one `runMain`, three runtimes. Upstream options map as in C11 `Runtime`: `teardown` → `exitCode: (outcome) => number \| undefined`, `disableErrorReporting` → `report: false` (Q-C11-04) |

## You already have this

The one export of the platform packages that earns its keep: thirty lines everyone gets slightly wrong.

**Proposed for better-effect** (`new-in-be`, 1)

- `DenoRuntime.runMain` → `import { runMain } from './airlocks/main.ts'` then `await runMain(main, deps)`. By hand, Deno-native: `const c = new AbortController(); for (const s of ['SIGINT', 'SIGTERM'] as const) Deno.addSignalListener(s, () => c.abort()); const r = await run(main, deps, { signal: c.signal }); Deno.exitCode = r.kind === 'ok' ? 0 : 1`

## Use these instead

Nothing to install for the hand-written version: `Deno.addSignalListener`, `Deno.exitCode`, `AbortController`.

- [close-with-grace](https://www.npmjs.com/package/close-with-grace): graceful shutdown on signals and fatal errors, with a deadline. Fits because: what to use today, before `runMain` exists: one async callback where you abort your controller; MIT.
- [signal-exit](https://www.npmjs.com/package/signal-exit): fire a handler however the process ends. Fits because: the primitive most CLIs already depend on; ISC.

## Notes and gaps

- What `runMain` must do (from P01/C11): link SIGINT/SIGTERM to an `AbortController`, await disposal of the deps, set the exit code from the outcome (0 ok, 1 failure or defect, 128 + signal number when aborted by a signal), print a defect once.
- On Windows Deno delivers only SIGINT and SIGBREAK; registering SIGTERM there throws, so the hand-written loop needs a platform check. One more reason to want this in a package.
- Same fate as `bun/BunRuntime` (batch C33) and `node-shared/NodeRuntime` (this batch): one `runMain`, in the process-main recipe (`airlocks/main.ts`).

---
<!-- file: api/packages/platform/deno/DenoServices.md -->

# packages/platform/deno/DenoServices → better-effect

Upstream purpose: A convenience bundle: one type naming the five core services a Deno program usually needs (process spawning, file system, path, terminal, stdio) and one layer that provides all of their Deno implementations.

Module disposition: not-needed → nothing to bundle: ops declare the few ports they use in `deps`, the entry point builds them with `wire({ … })`, and everything else is an import

Package fate: see package summary (`index`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `DenoServices` | type | `not-needed` | `type AppDeps = { files: Files; exec: Exec; io: Io }`: the deps type you declare, containing only what your ops name | A union of service tags becomes an object type with named fields (CC-03). Most programs need none of the five as deps: they import `node:fs/promises` and `node:path` directly |
| `layer` | const | `not-needed` | `const deps = await wire({ files: () => ({ read: (p, signal) => readFile(p, { encoding: 'utf8', signal }) }), exec: () => exec, io: () => ({ args: Deno.args, out: (s: string) => console.log(s) }) })` | No layers (CC-08); the composition root is `wire({ … })`. `Files`, `Exec` and `Io` are the small app-owned ports from C09 `FileSystem`, C30 `ChildProcessSpawner` and C11 `Stdio`; shipped versions are Q-C09-03 and Q-C30-01 |

## You already have this

A starter pack of five services so that `readFile` can be reached in only two steps.

**The concept is gone; write this instead** (`not-needed`, 2)

- `DenoServices.DenoServices` → `type AppDeps = { files: Files; exec: Exec; io: Io }`: the deps type you declare, containing only what your ops name
- `DenoServices.layer` → `const deps = await wire({ files: () => ({ read: (p, signal) => readFile(p, { encoding: 'utf8', signal }) }), exec: () => exec, io: () => ({ args: Deno.args, out: (s: string) => console.log(s) }) })`

## Use these instead

Nothing to install: `node:fs/promises`, `node:path`, `node:child_process`, `node:readline/promises` all run on Deno.

- [execa](https://www.npmjs.com/package/execa): process execution with templates, pipes and line iteration. Fits because: promise API with `cancelSignal`, argument arrays by default; MIT.
- [@clack/prompts](https://www.npmjs.com/package/@clack/prompts): styled interactive prompts. Fits because: plain async functions with a cancel symbol you map to a `NamedError` failure; MIT.
- [std-env](https://www.npmjs.com/package/std-env): runtime and environment detection (`isDeno`, `isBun`, `isCI`, `hasTTY`). Fits because: constants, no API to learn; MIT.

## Notes and gaps

- The five underlying modules: `DenoChildProcessSpawner` and `DenoFileSystem` (batch C33), `DenoPath`, `DenoStdio`, `DenoTerminal` (this batch). All are platform.

---
<!-- file: api/packages/platform/deno/DenoSocket.md -->

# packages/platform/deno/DenoSocket → better-effect

Upstream purpose: Client sockets on Deno in the upstream socket shape: wraps a `Deno.Conn` (TCP or Unix) as a socket with a reader, a writer, half-close and an in-place TLS upgrade; opens connections with optional no-delay, keep-alive and open timeout; exposes the same as a channel and as layers; and provides WebSocket client layers on the global `WebSocket`.

Module disposition: platform → `Deno.connect` (its `readable` / `writable` are already Web Streams), `Deno.startTls` for upgrades, the global `WebSocket` for messages; opened inside an op, failures as the flat `NamedError` union from C30

Package fate: see package summary (`index`)

## Exports (9)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ConnectOptions` | type | `platform` | `Deno.ConnectOptions \| Deno.UnixConnectOptions`, then `conn.setNoDelay(true); conn.setKeepAlive(true)` | The two socket flags are methods on `Deno.TcpConn`, called after connecting |
| `TcpOptions` | type | `platform` | `const conn = await use(openConn({ hostname, port }, 5_000))` | Connect options plus an open timeout: the second argument of the `openConn` recipe below. A bare `timeout(op, ms)` and its error type are Q-C08-01 |
| `Conn` | class | `not-needed` | A field in the op's declared deps: `deps: { conn: Deno.Conn }` | No service tags (CC-03, CC-08) |
| `fromConn` | const | `platform` | `for await (const chunk of conn.readable) handle(chunk)`; `const w = conn.writable.getWriter(); await w.write(bytes)`; half-close `await conn.closeWrite()`; TLS in place: `const tls = await Deno.startTls(conn, { hostname })` | The connection already is `{ readable, writable }`, the neutral byte-socket shape of C30 `socket/Socket`. Read and write failures: `airlock` into `SocketReadFailed` / `SocketWriteFailed`; a failed upgrade into `TlsUpgradeFailed` (C30 tags). `startTls` needs a TCP connection that has no locked reader or writer |
| `makeTcp` | const | `platform` | `using conn = await use(openConn({ hostname: 'db.internal', port: 5432 }))` | `Deno.Conn` is disposable: `using` closes it when the block exits (CC-05). Unix sockets: `Deno.connect({ transport: 'unix', path })` |
| `makeTcpChannel` | const | `platform` | `const { readable, writable } = conn`, used directly or passed to `@better-effect/stream` operators (`splitLines(readable.pipeThrough(new TextDecoderStream()))`) | No Channel type (C12). The stream pair is the duplex |
| `layerTcp` | const | `package` | `wire({ conn: () => resource(async () => unwrap(await run(openConn({ hostname, port }), {})), (c) => c.close()) })`, or more often open it in the op that uses it with `using` | `@better-effect/wire` builds it once, `resource` (`@better-effect/core`, CC-05) closes it with the deps. a failed open is a `failure` result of `run` at the composition root (DL-27): check `r.kind` there and stop start-up. No layers (CC-08); the composition root is `wire({ … })` |
| `layerWebSocket` | const | `platform` | `const ws = await use(openWebSocket('wss://example.com/feed'))` | The `openWebSocket` recipe from C30 `socket/Socket` (open timeout, typed failure, the op's signal) runs unchanged on Deno. Incoming messages as a bounded stream: Q-C30-02 (open) |
| `layerWebSocketConstructor` | const | `not-needed` | `new WebSocket(url, protocols)` | Nothing to provide: the constructor is a global on Deno. Where a test must not dial: `deps: { dial: (url: string) => WebSocket }` (C30) |

## You already have this

A recipe that turns a pair of Web Streams into a reader and a writer, so a later recipe can turn them back.

**In another `@better-effect/*` package** (`package`, 1)

- `DenoSocket.layerTcp` → `wire({ conn: () => resource(async () => unwrap(await run(openConn({ hostname, port }), {})), (c) => c.close()) })`, or more often open it in the op that uses it with `using`

**The platform already does it** (`platform`, 6)

- `DenoSocket.ConnectOptions` → `Deno.ConnectOptions | Deno.UnixConnectOptions`, then `conn.setNoDelay(true); conn.setKeepAlive(true)`
- `DenoSocket.TcpOptions` → `const conn = await use(openConn({ hostname, port }, 5_000))`
- `DenoSocket.fromConn` → `for await (const chunk of conn.readable) handle(chunk)`; `const w = conn.writable.getWriter(); await w.write(bytes)`; half-close `await conn.closeWrite()`; TLS in place: `const tls = await Deno.startTls(conn, { hostname })`
- `DenoSocket.makeTcp` → `using conn = await use(openConn({ hostname: 'db.internal', port: 5432 }))`
- `DenoSocket.makeTcpChannel` → `const { readable, writable } = conn`, used directly or passed to `@better-effect/stream` operators (`splitLines(readable.pipeThrough(new TextDecoderStream()))`)
- `DenoSocket.layerWebSocket` → `const ws = await use(openWebSocket('wss://example.com/feed'))`

**The concept is gone; write this instead** (`not-needed`, 2)

- `DenoSocket.Conn` → A field in the op's declared deps: `deps: { conn: Deno.Conn }`
- `DenoSocket.layerWebSocketConstructor` → `new WebSocket(url, protocols)`

## Use these instead

Nothing to install: `Deno.connect`, `Deno.startTls`, `WebSocket`.

- [partysocket](https://www.npmjs.com/package/partysocket): reconnecting WebSocket client. Fits because: same interface as `WebSocket`, so the `openWebSocket` recipe is unchanged; MIT.
- [crossws](https://www.npmjs.com/package/crossws): one WebSocket server handler API across Node, Bun, Deno and Workers. Fits because: hooks are plain async functions, each a natural place to call `run(op, deps)`; MIT.

## Notes and gaps

Recipe used by the rows (better-effect TypeScript, a sketch against the `@better-effect/core` prototype; the failure tag is the one from C30 `socket/Socket`):

```ts reference
import { NamedError, op } from '@better-effect/core';

class SocketOpenFailed extends NamedError('SocketOpenFailed')<{ kind: 'timeout' | 'unknown'; cause: unknown }> {}

// Open a TCP connection inside an op: typed failure, open timeout, cancellation through the op's signal.
export const openConn = (options: Deno.ConnectOptions, openTimeout = 10_000) =>
  op<{ errors: SocketOpenFailed; deps: {} }>('openConn')(async ({ fail, signal }) => {
    const timer = AbortSignal.timeout(openTimeout);
    const until = AbortSignal.any([signal, timer]);
    const pending = Deno.connect(options);
    const gaveUp = new Promise<never>((_, reject) =>
      until.addEventListener('abort', () => reject(until.reason), { once: true }));
    try {
      return await Promise.race([pending, gaveUp]);
    } catch (cause) {
      pending.then((late) => late.close(), () => {}); // a connection that arrives after we gave up must not leak
      signal.throwIfAborted(); // the caller cancelled: not a failure
      return fail(new SocketOpenFailed({ kind: timer.aborted ? 'timeout' : 'unknown', cause }));
    }
  });
```

- `AbortSignal.timeout` does not follow `fakeClock` (Q-P03-04, open).
- Portable code (C-02) uses `node:net` / `node:tls` with `Duplex.toWeb(socket)` instead of `Deno.connect`; it runs on Deno through Node compatibility and gives the same `{ readable, writable }` pair. That spelling is C30 `socket/Socket` and `node-shared/NodeSocket` (batch C35).
- Close semantics: upstream reports a normal end of stream as a close error with code 1000. Here the `for await` loop simply ends; an op that needs to distinguish "peer closed" from "we closed" checks its own `signal.aborted`.
- Fate follows C30 `socket/index`: no `@better-effect/socket`.

---
<!-- file: api/packages/platform/deno/DenoSocketServer.md -->

# packages/platform/deno/DenoSocketServer → better-effect

Upstream purpose: Re-exports the Node socket-server implementation (TCP and WebSocket listeners built on `node:net` and `ws`) for use on Deno through Node compatibility.

Module disposition: platform → `Deno.listen({ port })` with one op per connection inside a `scope` (or `net.createServer`, identical on Deno); WebSocket servers through `Deno.upgradeWebSocket` in `Deno.serve`

Package fate: see package summary (`index`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `*` | star-re-export | `platform` | `const listener = Deno.listen({ port: 8080 }); signal.addEventListener('abort', () => listener.close(), { once: true }); await scope(async (group) => { for await (const conn of listener) group.spawn(handleConn(conn)) }, { onExit: 'abort' })` | Star re-export of `node-shared/NodeSocketServer`, whose exports are mapped one by one in batch C35 (same fate as C30 `socket/SocketServer` → platform: `net.createServer`, or `WebSocketServer` from `ws`). `scope` joins and aborts the per-connection ops (CC-02). Listen failure: `Deno.listen` throws `Deno.errors.AddrInUse` → `ListenFailed` (C30 tag) if you want it typed |

## You already have this

One line of code, and it is `export *` from the Node package. Deno compatibility in its purest form.

**The platform already does it** (`platform`, 1)

- `DenoSocketServer.*` (everything re-exported from `@effect/platform-node-shared/NodeSocketServer`) → `const listener = Deno.listen({ port: 8080 }); signal.addEventListener('abort', () => listener.close(), { once: true }); await scope(async (group) => { for await (const conn of listener) group.spawn(handleConn(conn)) }, { onExit: 'abort' })`

## Use these instead

Nothing to install: `Deno.listen`, `Deno.serve`, `Deno.upgradeWebSocket`.

- [crossws](https://www.npmjs.com/package/crossws): one WebSocket server handler API across Node, Bun, Deno and Workers. Fits because: hooks are plain async functions, each a natural place to call `run(op, deps)`; MIT.
- [ws](https://www.npmjs.com/package/ws): WebSocket server (and a client with headers, ping/pong) for Node. Fits because: the server half the platform does not ship; browser-style events; MIT.

## Notes and gaps

- WebSocket server on Deno without `ws`: `Deno.serve((req) => { if (req.headers.get('upgrade') !== 'websocket') return new Response(null, { status: 426 }); const { socket, response } = Deno.upgradeWebSocket(req); socket.onmessage = (e) => handle(e.data); return response })`.
- TLS listener: `Deno.listenTls({ port, cert, key })`, same loop.

---
<!-- file: api/packages/platform/deno/DenoStdio.md -->

# packages/platform/deno/DenoStdio → better-effect

Upstream purpose: Provides the upstream stdio service on Deno: command-line arguments, whether each standard stream is a terminal, stdin as a byte stream and stdout/stderr as sinks that accept strings or bytes and optionally close the stream at the end.

Module disposition: platform → `Deno.args`, `Deno.stdin.readable`, `Deno.stdout.writable`, `Deno.stderr.writable`, `Deno.stdin.isTerminal()`; or the `process.*` spellings, which also work on Deno; a small `Io` port in `deps` when it must be faked

Package fate: see package summary (`index`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layer` | const | `platform` | `wire({ io: () => ({ args: Deno.args, out: (s: string) => console.log(s), err: (s: string) => console.error(s) }) })`; streams: `await source.pipeThrough(new TextEncoderStream()).pipeTo(Deno.stdout.writable, { preventClose: true, signal })`, `for await (const chunk of Deno.stdin.readable) …` | Same `Io` port as C11 `Stdio`. `preventClose` is upstream's "do not end stdout when done" default. Terminal checks: `Deno.stdout.isTerminal()`. Portable spelling: `process.argv.slice(2)`, `process.stdout.write(s)`, `process.stdout.isTTY`. No layers (CC-08); the composition root is `wire({ … })` |

## You already have this

Standard output, now available as a dependency.

**The platform already does it** (`platform`, 1)

- `DenoStdio.layer` → `wire({ io: () => ({ args: Deno.args, out: (s: string) => console.log(s), err: (s: string) => console.error(s) }) })`; streams: `await source.pipeThrough(new TextEncoderStream()).pipeTo(Deno.stdout.writable, { preventClose: true, signal })`, `for await (const chunk of Deno.stdin.readable) …`

## Use these instead

Nothing to install: `Deno.args`, `Deno.stdin`, `Deno.stdout`, `Deno.stderr`.

- [get-stdin](https://www.npmjs.com/package/get-stdin): read all of stdin as a string or buffer. Fits because: one promise; nothing to wrap; MIT.
- [std-env](https://www.npmjs.com/package/std-env): runtime and environment detection (`isDeno`, `isBun`, `isCI`, `hasTTY`). Fits because: constants, no API to learn; MIT.

## Notes and gaps

- Lines from stdin: `splitLines(Deno.stdin.readable.pipeThrough(new TextDecoderStream()))` with `@better-effect/stream` (N-C08-05), or `for await (const line of createInterface({ input: process.stdin }))`.
- Test double: `const io = { args: [], out: (s: string) => void lines.push(s), err: () => {} }` passed to `run(op, { io })`.

---
<!-- file: api/packages/platform/deno/DenoTerminal.md -->

# packages/platform/deno/DenoTerminal → better-effect

Upstream purpose: Provides the upstream terminal service on Deno by reusing the Node implementation: read a line, read key presses with a configurable quit key, write text, query the size.

Module disposition: platform → `node:readline/promises` and `process.stdin` / `process.stdout` (both work on Deno), or Deno's `prompt()` / `confirm()` globals for one question; a prompt library for anything richer (C12 `Terminal`)

Package fate: see package summary (`index`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `make` | const | `platform` | `const rl = createInterface({ input: process.stdin, output: process.stdout }); const name = await rl.question('name? ', { signal }); rl.close()`; one-off: `const name = prompt('name?') ?? ''` | `createInterface` from `node:readline/promises`. Key presses: `emitKeypressEvents(process.stdin); process.stdin.setRawMode(true); for await (const [str, key] of on(process.stdin, 'keypress', { signal })) { if (key.ctrl && key.name === 'c') break; … }` (the quit predicate is the `if`). Size: `Deno.consoleSize()` or `process.stdout.columns` |
| `layer` | const | `not-needed` | Nothing to wire; where a test must answer the prompts: `deps: { term: Term }` with `interface Term { readLine(prompt: string, signal: AbortSignal): Promise<string>; write(text: string): void }` | No layers (CC-08); the composition root is `wire({ … })`. The port is the one from C12 |

## You already have this

Deno ships `prompt()` as a global. This is the long way round.

**The platform already does it** (`platform`, 1)

- `DenoTerminal.make` → `const rl = createInterface({ input: process.stdin, output: process.stdout }); const name = await rl.question('name? ', { signal }); rl.close()`; one-off: `const name = prompt('name?') ?? ''`

**The concept is gone; write this instead** (`not-needed`, 1)

- `DenoTerminal.layer` → Nothing to wire; where a test must answer the prompts: `deps: { term: Term }` with `interface Term { readLine(prompt: string, signal: AbortSignal): Promise<string>; write(text: string): void }`

## Use these instead

Nothing to install for a question and an answer: `node:readline/promises`, `prompt()`.

- [@clack/prompts](https://www.npmjs.com/package/@clack/prompts): styled interactive prompts. Fits because: plain async functions with a cancel symbol you map to a `NamedError` failure; MIT.
- [@inquirer/prompts](https://www.npmjs.com/package/@inquirer/prompts): the classic prompt set, one function per prompt. Fits because: each prompt takes `{ signal }`, so the op's signal cancels it; MIT.

## Notes and gaps

- A user pressing Ctrl+C at a prompt: with `{ signal }` from the op, `runMain` aborts the signal and the `question` promise rejects with an `AbortError`, which the op treats as cancellation. A dedicated `Quit` failure (C12 `Terminal.QuitError`) is `class Quit extends NamedError('Quit') {}` raised from the keypress loop.
- The Node implementation this module forwards to is `node-shared/NodeTerminal` (batch C35).

---
<!-- file: api/packages/platform/deno/DenoWorker.md -->

# packages/platform/deno/DenoWorker → better-effect

Upstream purpose: The parent-side worker platform for Deno: listens for messages and error events on a `Worker` or `MessagePort`, reports an error event as a receive failure, and sends a close message when the scope ends. A helper layer adds a spawner function.

Module disposition: platform → `new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })` with `postMessage` / `message` events and `terminate()`, held with `resource`; pools through a library (Q-C10-02); typed calls through the oRPC message-port link (C27)

Package fate: see package summary (`index`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layer` | const | `package` | `wire({ worker: () => resource(async () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }), (w) => w.terminate()) })` | Same as C30 `Worker.layerSpawner`: `@better-effect/wire` builds it once and `resource` (`@better-effect/core`, CC-05) terminates it with the deps. A factory in deps where tests must not start threads: `deps: { spawnWorker: () => Worker }`. No layers (CC-08); the composition root is `wire({ … })` |
| `layerPlatform` | const | `not-needed` | `const reply = await new Promise<Out>((resolve, reject) => { worker.addEventListener('message', (e) => resolve(e.data), { once: true, signal }); worker.addEventListener('error', (e) => reject(e.error ?? e.message), { once: true, signal }); worker.postMessage(job, transfer) })`, lifted with `airlock` into `WorkerFailed { phase: 'receive', cause }` | The platform service is two listeners and a close message. Failure tag from C30 `workers/WorkerError`. A pool of such workers is Q-C10-02 (open since C10); today `tinypool` / `piscina` on Node, one `Worker` per job type on Deno R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |

## You already have this

Wraps `addEventListener('message')` so that it can be provided.

**In another `@better-effect/*` package** (`package`, 1)

- `DenoWorker.layer` → `wire({ worker: () => resource(async () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }), (w) => w.terminate()) })`

**The platform already does it** (`platform`, 1)

- `DenoWorker.layerPlatform` → `const reply = await new Promise<Out>((resolve, reject) => { worker.addEventListener('message', (e) => resolve(e.data), { once: true, signal }); worker.addEventListener('error', (e) => reject(e.error ?? e.message), { once: true, signal }); worker.postMessage(job, transfer) })`, lifted with `airlock` into `WorkerFailed { phase: 'receive', cause }`

## Use these instead

Nothing to install: `Worker`, `MessageChannel`, `structuredClone` semantics on `postMessage`.

- [comlink](https://www.npmjs.com/package/comlink): call functions in a worker as if they were local async functions. Fits because: works on `Worker` and `MessagePort` in Deno, browsers and Node; Apache-2.0.
- [@orpc/server](https://www.npmjs.com/package/@orpc/server): typed RPC with a `MessagePort` transport. Fits because: what the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) builds on (C27); typed procedures across a worker boundary; MIT.
- [valibot](https://www.npmjs.com/package/valibot): Standard Schema validator. Fits because: validates config and message shapes through `decode(schema)(input)`; MIT.

## Notes and gaps

- Request/response correlation over one worker (several jobs in flight) is what `comlink` or the oRPC `message-port` link give you; writing ids by hand is the usual source of bugs.
- Deno workers need `{ type: 'module' }` and take permissions through `deno: { permissions }` in the constructor options.
- Fate follows C30 `workers/index`: no `@better-effect/workers`.

---
<!-- file: api/packages/platform/deno/DenoWorkerRunner.md -->

# packages/platform/deno/DenoWorkerRunner → better-effect

Upstream purpose: The worker-side runner for Deno: receives request messages on the global scope, a `MessagePort` or the ports of a shared worker, runs a handler per message, tracks ports and disconnects, logs unhandled handler failures, and shuts down on a close message or an error event.

Module disposition: platform → `self.onmessage` (or `port.onmessage`) calling `run(op, deps)` per message and posting the `Result` back; `@orpc/server/message-port` when the worker serves several typed procedures

Package fate: see package summary (`index`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `make` | const | `platform` | `self.onmessage = async (e: MessageEvent<Job>) => { const r = await run(resize(e.data), deps); self.postMessage(r, r.kind === 'ok' ? [r.value.buffer] : []) }` | The `Result` is plain data and clones as is (C30 `WorkerRunner`). A given port instead of the global: `port.onmessage = …; port.start()`. Shared-worker style connections: `self.onconnect = (e) => serve(e.ports[0])`. A handler that throws is a defect: log it once in the listener |
| `layer` | const | `not-needed` | Nothing to provide: `self` is a global in the worker | No layers (CC-08); the composition root is `wire({ … })`. Deps for the worker's ops are built at the top of the worker module: `const deps = await wire({ … })` |
| `layerMessagePort` | const | `out-of-scope` | `new RPCHandler(router).upgrade(port)` with `RPCHandler` from `@orpc/server/message-port` and `router` built from the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) handlers | When the port carries several typed procedures, the RPC recipe is the runner (C27, C30 `WorkerRunner.WorkerRunnerPlatform`). For one job type the three-line listener above is enough; recipe: airlocks/orpc-client.ts (Q-P3-18 open: disposition word) |

## You already have this

A platform service for the global variable `self`.

**The platform already does it** (`platform`, 1)

- `DenoWorkerRunner.make` → `self.onmessage = async (e: MessageEvent<Job>) => { const r = await run(resize(e.data), deps); self.postMessage(r, r.kind === 'ok' ? [r.value.buffer] : []) }`

**A recipe (user-owned airlock) over a library** (`out-of-scope`, recipe (Q-P3-18), 1)

- `DenoWorkerRunner.layerMessagePort` → `new RPCHandler(router).upgrade(port)` with `RPCHandler` from `@orpc/server/message-port` and `router` built from the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) handlers

**The concept is gone; write this instead** (`not-needed`, 1)

- `DenoWorkerRunner.layer` → Nothing to provide: `self` is a global in the worker

## Use these instead

Nothing to install for one job type: `self.onmessage`, `postMessage`.

- [@orpc/server](https://www.npmjs.com/package/@orpc/server): typed RPC with a `MessagePort` transport. Fits because: what the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) builds on (C27); typed procedures across a worker boundary; MIT.
- [comlink](https://www.npmjs.com/package/comlink): call functions in a worker as if they were local async functions. Fits because: works on `Worker` and `MessagePort` in Deno, browsers and Node; Apache-2.0.

## Notes and gaps

- Closing: the parent calls `worker.terminate()`, or posts `{ kind: 'close' }` and the worker answers with `self.close()`. Upstream's numeric envelope (`[0, request]` / `[1]`) has no counterpart; your own message unions use a `kind` discriminant (convention).
- Cancelling one job: transfer nothing special, post `{ kind: 'cancel', id }` and keep an `AbortController` per id in the worker, or let the oRPC link do it (it forwards `AbortSignal`).

---
<!-- file: api/packages/platform/deno/index.md -->

# packages/platform/deno/index → better-effect

Upstream purpose: Barrel of `@effect/platform-deno`: one namespace per module, covering Deno implementations of upstream's platform services (file system, path, stdio, terminal, child processes, workers, sockets, UDP, DNS, crypto, HTTP client and server, multipart, key-value storage, Redis, cluster transports) plus the process entry point.

Module disposition: not-needed → no package: Deno's `node:` built-ins, Web APIs and `Deno.*` functions called directly from op bodies; `runMain` from the process-main recipe (`airlocks/main.ts`)

Package fate: not needed. There is no the process-main recipe (`airlocks/main.ts`) and no `@better-effect/platform-*`: Deno implements the Web platform and the `node:` built-ins, so the same op code runs unchanged (C-02, C-03, DL-03), and Deno-only APIs (`Deno.serve`, `Deno.connect`, `Deno.Command`, `Deno.createHttpClient`) are called directly from op bodies or the entry point. The one surviving export is `runMain`, which is the already-proposed `runMain` in the process-main recipe (`airlocks/main.ts`) (P01, C11; Deno/Bun support is Q-C33-01). Product areas keep their own fates: HTTP server → recipe (C22), Redis → out-of-scope (C25, Q-C25-02), cluster → out-of-scope (C15/C16). Stated once here in `packages/platform/deno/index` (batch C34); the first eight modules of the package (batch C33) follow the same fate. Identical to the fate of `@effect/platform-bun` (C33 `bun/index`).

## Exports (24)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `DenoAddressResolver` | namespace-re-export | `platform` | `await Deno.connect({ hostname, port })` resolves names itself; the list: `await lookup(host, { all: true })` from `node:dns/promises` | Module converted in batch C33 (`DenoAddressResolver` → platform; C23 `net/AddressResolver`) |
| `DenoChildProcessSpawner` | namespace-re-export | `platform` | `await new Deno.Command('git', { args: ['status'], signal }).output()`, or portable `spawn` from `node:child_process` | Module converted in batch C33 (→ platform; C30 `process`). A shipped `exec` helper is Q-C30-01 |
| `DenoClusterHttp` | namespace-re-export | `out-of-scope` | No cluster: a durable platform owns placement and transport; the Deno service exposes one endpoint with `Deno.serve(handler)` | Module converted in batch C33 (→ out-of-scope; C15 `cluster/HttpRunner`) |
| `DenoClusterSocket` | namespace-re-export | `out-of-scope` | No cluster: the durable platform's client SDK dials; raw TCP for your own protocol is `Deno.connect` / `Deno.listen` | Module converted in batch C33 (→ out-of-scope; C16 `cluster/SocketRunner`) |
| `DenoCrypto` | namespace-re-export | `platform` | `await crypto.subtle.digest('SHA-256', data)`, `crypto.getRandomValues(bytes)`, `crypto.subtle.sign(…)` | Module converted in batch C33 (→ platform; C17 "Cryptography: use the platform") |
| `DenoDatagramSocket` | namespace-re-export | `platform` | `const sock = createSocket({ type: 'udp4', signal }); sock.bind(41234)` from `node:dgram` | Module converted in batch C33 (→ platform; C30 `socket/DatagramSocket`) |
| `DenoDns` | namespace-re-export | `platform` | `await Deno.resolveDns(name, 'MX', { signal })`, or portable `resolveMx(name)` from `node:dns/promises` | Module converted in batch C33 (→ platform; C23 `net/Dns`, failure class `DnsError`) |
| `DenoFileSystem` | namespace-re-export | `platform` | `await readFile(path, { encoding: 'utf8', signal })` from `node:fs/promises`, or `await Deno.readTextFile(path, { signal })` | Module converted in batch C33 (→ platform; C09 `FileSystem`). A shipped `FsError` is Q-C09-03 |
| `DenoHttpClient` | namespace-re-export | `platform` | `await fetch(url, { client, signal })` with `Deno.createHttpClient(options)`; plain `deps.fetch` otherwise | See `DenoHttpClient` (this batch) |
| `DenoHttpPlatform` | namespace-re-export | `platform` | `new Response((await Deno.open(path)).readable)`; `serveStatic` from `hono/deno` | See `DenoHttpPlatform` |
| `DenoHttpServer` | namespace-re-export | `out-of-scope` | `Deno.serve({ port, signal }, app.fetch)` with handlers running ops through the Hono recipe (`airlocks/hono.ts`) | See `DenoHttpServer` (C22 `http/HttpServer` → recipe); recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `DenoHttpServerRequest` | namespace-re-export | `platform` | The Web `Request` the handler receives (`c.req.raw` in Hono) | See `DenoHttpServerRequest` |
| `DenoKeyValueStore` | namespace-re-export | `platform` | `localStorage.getItem(key)` / `setItem` / `removeItem` behind a three-method port in `deps` | See `DenoKeyValueStore` (C25; port type Q-C25-01) |
| `DenoMultipart` | namespace-re-export | `platform` | `await request.formData()`; large uploads: `parseMultipartRequest(request)` from `@remix-run/multipart-parser` | See `DenoMultipart` (C22 `http/Multipart`) |
| `DenoPath` | namespace-re-export | `platform` | `import path from 'node:path'`; `fileURLToPath(url)` from `node:url` | See `DenoPath` (C10 `Path`) |
| `DenoRedis` | namespace-re-export | `out-of-scope` | `deps: { redis: Redis }` with `new Redis(url)` from `ioredis`, calls lifted with `airlock` | See `DenoRedis` (C25 `persistence/Redis`; recipe question Q-C25-02) |
| `DenoRuntime` | namespace-re-export | `new-in-be` | `await runMain(main, deps)` from the process-main recipe (`airlocks/main.ts`) (existing proposal, reused) | See `DenoRuntime`; Q-C33-01 |
| `DenoServices` | namespace-re-export | `not-needed` | No bundle: `wire({ … })` with the ports your ops declare; everything else is an import | See `DenoServices` |
| `DenoSocket` | namespace-re-export | `platform` | `await Deno.connect({ hostname, port })` (already `{ readable, writable }`); `new WebSocket(url)` | See `DenoSocket` (C30 `socket/Socket`) |
| `DenoSocketServer` | namespace-re-export | `platform` | `for await (const conn of Deno.listen({ port })) group.spawn(handleConn(conn))` inside `scope` | See `DenoSocketServer` (C30 `socket/SocketServer`) |
| `DenoStdio` | namespace-re-export | `platform` | `Deno.args`, `Deno.stdin.readable`, `Deno.stdout.writable`, `Deno.stdout.isTerminal()` | See `DenoStdio` (C11 `Stdio`) |
| `DenoTerminal` | namespace-re-export | `platform` | `await createInterface({ input: process.stdin, output: process.stdout }).question('name? ', { signal })`; or `prompt('name?')` | See `DenoTerminal` (C12 `Terminal`) |
| `DenoWorker` | namespace-re-export | `platform` | `new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })`, `postMessage`, `terminate()` | See `DenoWorker` (C30 `workers/Worker`; pools Q-C10-02) |
| `DenoWorkerRunner` | namespace-re-export | `platform` | `self.onmessage = async (e) => self.postMessage(await run(handle(e.data), deps))` | See `DenoWorkerRunner` (C30 `workers/WorkerRunner`) |

## You already have this

Twenty-four namespaces, each a different way of saying "Deno already has this".

**Proposed for better-effect** (`new-in-be`, 1)

- `deno.DenoRuntime` → `await runMain(main, deps)` from the process-main recipe (`airlocks/main.ts`) (existing proposal, reused)

**The platform already does it** (`platform`, 18)

- `deno.DenoAddressResolver` → `await Deno.connect({ hostname, port })` resolves names itself; the list: `await lookup(host, { all: true })` from `node:dns/promises`
- `deno.DenoChildProcessSpawner` → `await new Deno.Command('git', { args: ['status'], signal }).output()`, or portable `spawn` from `node:child_process`
- `deno.DenoCrypto` → `await crypto.subtle.digest('SHA-256', data)`, `crypto.getRandomValues(bytes)`, `crypto.subtle.sign(…)`
- `deno.DenoDatagramSocket` → `const sock = createSocket({ type: 'udp4', signal }); sock.bind(41234)` from `node:dgram`
- `deno.DenoDns` → `await Deno.resolveDns(name, 'MX', { signal })`, or portable `resolveMx(name)` from `node:dns/promises`
- `deno.DenoFileSystem` → `await readFile(path, { encoding: 'utf8', signal })` from `node:fs/promises`, or `await Deno.readTextFile(path, { signal })`
- `deno.DenoHttpClient` → `await fetch(url, { client, signal })` with `Deno.createHttpClient(options)`; plain `deps.fetch` otherwise
- `deno.DenoHttpPlatform` → `new Response((await Deno.open(path)).readable)`; `serveStatic` from `hono/deno`
- `deno.DenoHttpServerRequest` → The Web `Request` the handler receives (`c.req.raw` in Hono)
- `deno.DenoKeyValueStore` → `localStorage.getItem(key)` / `setItem` / `removeItem` behind a three-method port in `deps`
- `deno.DenoMultipart` → `await request.formData()`; large uploads: `parseMultipartRequest(request)` from `@remix-run/multipart-parser`
- `deno.DenoPath` → `import path from 'node:path'`; `fileURLToPath(url)` from `node:url`
- `deno.DenoSocket` → `await Deno.connect({ hostname, port })` (already `{ readable, writable }`); `new WebSocket(url)`
- `deno.DenoSocketServer` → `for await (const conn of Deno.listen({ port })) group.spawn(handleConn(conn))` inside `scope`
- `deno.DenoStdio` → `Deno.args`, `Deno.stdin.readable`, `Deno.stdout.writable`, `Deno.stdout.isTerminal()`
- `deno.DenoTerminal` → `await createInterface({ input: process.stdin, output: process.stdout }).question('name? ', { signal })`; or `prompt('name?')`
- `deno.DenoWorker` → `new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })`, `postMessage`, `terminate()`
- `deno.DenoWorkerRunner` → `self.onmessage = async (e) => self.postMessage(await run(handle(e.data), deps))`

**A recipe (user-owned airlock) over a library** (`out-of-scope`, recipe (Q-P3-18), 1)

- `deno.DenoHttpServer` → `Deno.serve({ port, signal }, app.fetch)` with handlers running ops through the Hono recipe (`airlocks/hono.ts`)

**The concept is gone; write this instead** (`not-needed`, 1)

- `deno.DenoServices` → No bundle: `wire({ … })` with the ports your ops declare; everything else is an import

**Not our product area; write this instead** (`out-of-scope`, 3)

- `deno.DenoClusterHttp` → No cluster: a durable platform owns placement and transport; the Deno service exposes one endpoint with `Deno.serve(handler)`
- `deno.DenoClusterSocket` → No cluster: the durable platform's client SDK dials; raw TCP for your own protocol is `Deno.connect` / `Deno.listen`
- `deno.DenoRedis` → `deps: { redis: Redis }` with `new Redis(url)` from `ioredis`, calls lifted with `airlock`

## Use these instead

Nothing to install for most of it: `Deno.*`, the Web platform and `node:` built-ins.

- [hono](https://www.npmjs.com/package/hono): web framework on the Fetch API; `Deno.serve(app.fetch)` is the whole Deno integration. Fits because: handlers are plain async functions that call `run(op, deps)`; same app on Node, Bun, Deno and Workers; MIT.
- [ioredis](https://www.npmjs.com/package/ioredis): Redis client with cluster, sentinel, pipelines and pub/sub. Fits because: promise API lifted with `airlock`; runs on Node, Bun and Deno (`npm:` specifier); MIT.
- [std-env](https://www.npmjs.com/package/std-env): runtime and environment detection (`isDeno`, `isBun`, `isCI`, `hasTTY`). Fits because: constants, no API to learn; MIT.

## Notes and gaps

- Package README: installation instructions and a link to the documentation site only; nothing to convert beyond this barrel.
- Docs home: page "Files, paths and terminals: use the runtime" (P01 `platform/introduction.mdx` → platform-note) gains a Deno column; "Running ops" carries the `runMain` section.
- Deno-specific spellings are shown next to the portable `node:` ones throughout because library code must run unchanged on every target (C-02), while application code on Deno is free to use `Deno.*`.
- Packages named in rows that live on JSR rather than npm (`@std/path`, `@std/media-types`, `@db/redis`) are mentioned for orientation and are not part of the "Use these instead" lists, which are npm-verified only.

---
<!-- file: api/packages/platform/node-shared/NodeAddressResolver.md -->

# packages/platform/node-shared/NodeAddressResolver → better-effect

Upstream purpose: Provides upstream's address resolver (host name to socket addresses) on Node. The only Node-specific part is finding the numeric IPv6 scope id of a network interface name from the operating system's interface list; name resolution itself comes from the DNS service.

Module disposition: not-needed → nothing to wire: `net.connect({ host, port })` and `fetch` resolve names themselves; the address list is `lookup(host, { all: true })` from `node:dns/promises` (C23 `net/AddressResolver`)

Package fate: see package summary (`index`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layer` | const | `not-needed` | Nothing to wire. Addresses: `const addrs = await lookup(host, { all: true })`. Scope id: `os.networkInterfaces()[name]?.find((a) => a.family === 'IPv6' && a.scopeid > 0)?.scopeid`. Or skip both: `net.connect({ host: 'fe80::1%eth0', port })` | Same disposition as C23 `AddressResolver.layer`. Node socket APIs accept the zone by name, so the numeric id is rarely needed. Where a test must control resolution: `deps: { lookup: typeof lookup }`. No layers (CC-08); the composition root is `wire({ … })` |

## You already have this

A layer whose entire Node-specific content is one call to `os.networkInterfaces()`.

**The concept is gone; write this instead** (`not-needed`, 1)

- `NodeAddressResolver.layer` → Nothing to wire. Addresses: `const addrs = await lookup(host, { all: true })`. Scope id: `os.networkInterfaces()[name]?.find((a) => a.family === 'IPv6' && a.scopeid > 0)?.scopeid`. Or skip both: `net.connect({ host: 'fe80::1%eth0', port })`

## Use these instead

Nothing to install: `node:dns/promises`, `node:os`, `node:net`.

- [cacheable-lookup](https://www.npmjs.com/package/cacheable-lookup): caching `dns.lookup` replacement that respects TTLs. Fits because: plugs into `http.Agent` and undici without touching your ops; MIT.
- [ipaddr.js](https://www.npmjs.com/package/ipaddr.js): parse, classify and compare IPv4 and IPv6 addresses. Fits because: pure functions on strings; MIT.

## Notes and gaps

- Connection racing across address families (Happy Eyeballs) is built into `net.connect` (`autoSelectFamily`, on by default since Node 20).

---
<!-- file: api/packages/platform/node-shared/NodeChildProcessProxy.md -->

# packages/platform/node-shared/NodeChildProcessProxy → better-effect

Upstream purpose: The entry point of a small helper process that spawns commands on behalf of the application. The application sends spawn requests over IPC; the helper starts the command, wires piped stdio back through Unix sockets, and reports spawn, error and exit events. It exists because spawning from a process with a very large memory footprint can stall its event loop on Linux.

Module disposition: platform → `fork()` from `node:child_process` for a helper started early, with `process.on('message')` / `process.send` as the request channel; first measure whether plain `spawn` stalls at all

Package fate: see package summary (`index`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `run` | const | `platform` | `process.on('message', ({ id, file, args }: Request) => { const child = spawn(file, args, { stdio: 'inherit' }); child.once('exit', (code, signal) => process.send?.({ id, kind: 'exit', code, signal })) })` in a helper file started with `fork(helperUrl)` | The body of the helper for the inherited-stdio case (full sketch below). Most services never need it: `spawn` is fast unless the parent holds many gigabytes outside the JS heap. Whether the process-main recipe (`airlocks/main.ts`) would offer this mode is a sub-question of Q-C30-01 (see `NodeChildProcessSpawner.layerProxyProcess`) |

## You already have this

A process whose job is to start processes, so the process that wanted a process does not have to.

**The platform already does it** (`platform`, 1)

- `NodeChildProcessProxy.run` → `process.on('message', ({ id, file, args }: Request) => { const child = spawn(file, args, { stdio: 'inherit' }); child.once('exit', (code, signal) => process.send?.({ id, kind: 'exit', code, signal })) })` in a helper file started with `fork(helperUrl)`

## Use these instead

Nothing to install: `fork`, `spawn` and IPC are in `node:child_process`.

- [execa](https://www.npmjs.com/package/execa): process execution with templates, pipes and line iteration. Fits because: promise API with `cancelSignal`, argument arrays by default; MIT.
- [tinypool](https://www.npmjs.com/package/tinypool): small worker-thread pool. Fits because: `pool.run(job, { signal })` is a promise you lift with `airlock`; MIT.

## Notes and gaps

Sketch of the helper-process idea (better-effect TypeScript, erasable syntax; inherited stdio only):

```ts
// spawn-helper.ts: started once, early, while the parent is still small
import { spawn } from 'node:child_process';

type Request = { id: number; file: string; args: readonly string[]; cwd?: string };

process.on('message', ({ id, file, args, cwd }: Request) => {
  const child = spawn(file, args, { cwd, stdio: 'inherit' });
  child.once('error', (error) => process.send?.({ id, kind: 'error', code: (error as NodeJS.ErrnoException).code }));
  child.once('exit', (code, signal) => process.send?.({ id, kind: 'exit', code, signal }));
});
```

```ts reference
// parent
import { fork } from 'node:child_process';
const helper = fork(new URL('./spawn-helper.ts', import.meta.url));
helper.send({ id: 1, file: 'ffmpeg', args: ['-i', input, output] });
```

- Piped stdout/stderr need a side channel (upstream connects Unix domain sockets between the application and the command); that is the point where a recipe stops being a recipe, hence the sub-question under Q-C30-01.
- Alternative that avoids the problem: move the memory-heavy work, not the spawning, into a worker process or a separate service, and keep the process that spawns small.
- The helper ignores SIGINT and SIGTERM upstream so that it outlives a Ctrl+C long enough to report exits; with `runMain`, the parent aborts its ops first and then disconnects the helper (`helper.disconnect()`), which ends it.

---
<!-- file: api/packages/platform/node-shared/NodeChildProcessSpawner.md -->

# packages/platform/node-shared/NodeChildProcessSpawner → better-effect

Upstream purpose: The Node implementation of upstream's process spawner: turns command values (including pipelines) into running `node:child_process` children with stdin/stdout/stderr and extra file descriptors as streams, exit status, kill with escalation, and cleanup when the scope closes. A second variant sends spawn requests to a long-lived helper process instead of spawning directly, restarts that helper when it dies or the process changes user, and reports its process id through a small service.

Module disposition: platform → `spawn(file, args, { signal })` / `promisify(execFile)` from `node:child_process` inside an op, behind an `Exec` port in `deps` (C30 `process`); a shipped helper in the process-main recipe (`airlocks/main.ts`) is Q-C30-01

Package fate: see package summary (`index`)

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layer` | const | `open` | Q-C30-01. Today: `wire({ exec: () => exec })` with the recipe from C30 `process/ChildProcess`: `const { stdout } = await use(airlock({ classify: toCommandFailed(file) })((signal) => execFileAsync(file, args, { signal })))`, where `execFileAsync = promisify(execFile)` | Q-C30-01 (open since C30, user-owned: package-or-recipe, H1 §6): does the process-main recipe (`airlocks/main.ts`) ship a process helper `exec(file, args, options)` returning `Op<{ stdout, stderr }, CommandFailed, {}>`, or is the documented way a recipe on `node:child_process`? This row is the Node implementation that such a helper would replace. Port type: `type Exec = (file: string, args: readonly string[]) => Op<{ stdout: string; stderr: string }, CommandFailed, {}>`; failure tag `CommandFailed { file, code, signal, stderr }` (C30) |
| `ProxyProcess` | class | `not-needed` | `helper.pid` on the `ChildProcess` returned by `fork` (and `helper.connected` to know whether it is alive) | No service tags (CC-03, CC-08). The service reports the helper's pid, which is the parent pid of the commands it starts |
| `layerProxyProcess` | const | `open` | Q-C30-01 (sub-question). Today: plain `spawn`; if a measured stall remains, `const helper = fork(helperUrl)` at start-up and `helper.send({ id, file, args })` per command (sketch in `NodeChildProcessProxy`) | Sub-question added to Q-C30-01: if the process-main recipe (`airlocks/main.ts`) ships `exec`, does it also offer a helper-process mode (`exec` routed through a small pre-forked process, with restart when the helper exits and a response timeout), or is that left to the sketch? Current assumption: not shipped; it is Linux-specific, unavailable on Windows upstream too, and only pays off for processes with very large off-heap memory |
| `FlattenedPipeline` | interface | `platform` | `const steps = [['git', ['log', '--oneline']], ['head', ['-n', '5']]] as const` | A list of commands is an array literal (C30 `ChildProcess`: no command tree, so nothing to flatten). Same row as C33 `DenoChildProcessSpawner.FlattenedPipeline` |
| `flattenCommand` | const | `platform` | `const a = spawn('git', ['log', '--oneline'], { signal }); const b = spawn('head', ['-n', '5'], { signal, stdio: [a.stdout, 'pipe', 'inherit'] }); const out = await text(b.stdout)` | Connect the pipe when you spawn: the first child's `stdout` is the second child's stdin. `text` from `node:stream/consumers`. With a library: `` await execa`git log --oneline`.pipe`head -n 5` ``. Never a shell string (C30) |

## You already have this

Over a thousand lines between you and `spawn(file, args)`. Some of them are even necessary.

**The platform already does it** (`platform`, 2)

- `NodeChildProcessSpawner.FlattenedPipeline` → `const steps = [['git', ['log', '--oneline']], ['head', ['-n', '5']]] as const`
- `NodeChildProcessSpawner.flattenCommand` → `const a = spawn('git', ['log', '--oneline'], { signal }); const b = spawn('head', ['-n', '5'], { signal, stdio: [a.stdout, 'pipe', 'inherit'] }); const out = await text(b.stdout)`

**The concept is gone; write this instead** (`not-needed`, 1)

- `NodeChildProcessSpawner.ProxyProcess` → `helper.pid` on the `ChildProcess` returned by `fork` (and `helper.connected` to know whether it is alive)

**Still open; what you write today** (`open`, 2)

- `NodeChildProcessSpawner.layer` → Q-C30-01. Today: `wire({ exec: () => exec })` with the recipe from C30 `process/ChildProcess`: `const { stdout } = await use(airlock({ classify: toCommandFailed(file) })((signal) => execFileAsync(file, args, { signal })))`, where `execFileAsync = promisify(execFile)`
- `NodeChildProcessSpawner.layerProxyProcess` → Q-C30-01 (sub-question). Today: plain `spawn`; if a measured stall remains, `const helper = fork(helperUrl)` at start-up and `helper.send({ id, file, args })` per command (sketch in `NodeChildProcessProxy`)

## Use these instead

Nothing to install: `node:child_process`, `node:stream/consumers`, `node:util` `promisify`.

- [execa](https://www.npmjs.com/package/execa): process execution with templates, pipes and line iteration. Fits because: promise API with `cancelSignal`, argument arrays by default; MIT.
- [tinyexec](https://www.npmjs.com/package/tinyexec): minimal `spawn` wrapper. Fits because: one promise, `signal` option, no shell; MIT.
- [nano-spawn](https://www.npmjs.com/package/nano-spawn): tiny `spawn` with good errors. Fits because: promise plus async-iterable output lines, `signal` passes through; MIT.

## Notes and gaps

- Kill with escalation: `spawn(file, args, { signal, killSignal: 'SIGTERM' })` sends the signal on abort; a forced kill after a grace period is `const t = setTimeout(() => child.kill('SIGKILL'), 5_000); child.once('exit', () => clearTimeout(t))` (execa: `forceKillAfterDelay`).
- Extra file descriptors: `stdio: ['pipe', 'pipe', 'pipe', 'pipe']` and `child.stdio[3]`.
- Output as lines: `for await (const line of createInterface({ input: child.stdout }))`, or `splitLines(Readable.toWeb(child.stdout).pipeThrough(new TextDecoderStream()))` with `@better-effect/stream`.
- Fate follows C30 `process/index`: no `@better-effect/process`.

---
<!-- file: api/packages/platform/node-shared/NodeClusterSocket.md -->

# packages/platform/node-shared/NodeClusterSocket → better-effect

Upstream purpose: The TCP transport for upstream's cluster on Node: a client protocol that opens a socket to another runner's address (with open and idle timeouts) and speaks the RPC wire format over it, and a socket server that listens on the address taken from the sharding configuration.

Module disposition: out-of-scope → no cluster in better-effect (C16 `cluster/SocketRunner`, DL-05): a durable-execution platform or message broker owns node-to-node transport, and application code calls its client SDK

Package fate: see package summary (`index`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layerClientProtocol` | const | `out-of-scope` | `const client = clients.connect({ url: config.restateUrl }); await client.objectClient<Cart>({ name: 'cart' }, cartId).addItem(item)`, lifted with `airlock` into an app-defined `NamedError` failure | The engine routes the call to whichever node owns the entity (C16). For your own service-to-service calls: the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) (C27) or `fetch`. A raw TCP client for your own protocol is `net.connect({ host, port })` with a connect timeout, as in C30 `socket/Socket` |
| `layerSocketServer` | const | `out-of-scope` | `restate.serve({ services: [cart], port: 9080 })` (the engine connects to it); the listen address is ordinary config: `config(z.object({ PORT: z.pipe(z.string(), z.transform(Number)) }), envSource(process.env))` | A worker process of the chosen platform listens; you do not write the server loop. Your own TCP listener, if you really need one: `net.createServer` with one op per connection in a `scope` (C30 `socket/SocketServer`) |

## You already have this

Node-to-node RPC over raw TCP, for when you would like to maintain a distributed system as well as your product.

**Not our product area; write this instead** (`out-of-scope`, 2)

- `NodeClusterSocket.layerClientProtocol` → `const client = clients.connect({ url: config.restateUrl }); await client.objectClient<Cart>({ name: 'cart' }, cartId).addItem(item)`, lifted with `airlock` into an app-defined `NamedError` failure
- `NodeClusterSocket.layerSocketServer` → `restate.serve({ services: [cart], port: 9080 })` (the engine connects to it); the listen address is ordinary config: `config(z.object({ PORT: z.pipe(z.string(), z.transform(Number)) }), envSource(process.env))`

## Use these instead

- [@restatedev/restate-sdk-clients](https://www.npmjs.com/package/@restatedev/restate-sdk-clients): client for a durable-execution engine that does the routing between nodes. Fits because: you call a typed client; the engine owns node-to-node transport; MIT.
- [@temporalio/client](https://www.npmjs.com/package/@temporalio/client): client for Temporal workflows. Fits because: promises with `AbortSignal`-style cancellation scopes; the server owns distribution; MIT.
- [@nats-io/transport-node](https://www.npmjs.com/package/@nats-io/transport-node): messaging with request/reply, queues and key-value. Fits because: async iterators and promises; a transport, not a runtime; Apache-2.0.

## Notes and gaps

- Same fate and picks as C16 `cluster/SocketRunner` and C33 `deno/DenoClusterSocket`.
- Upstream hard-codes a one-second connect timeout and a five-and-a-half-second idle timeout for runner links; with a platform SDK these are its client options.

---
<!-- file: api/packages/platform/node-shared/NodeCrypto.md -->

# packages/platform/node-shared/NodeCrypto → better-effect

Upstream purpose: Provides upstream's nine cryptography services on Node. Most point at Web Crypto; digest and HMAC use the synchronous `node:crypto` hash functions, key derivation adds Argon2id through `node:crypto` where the Node version has it, and AEAD adds ChaCha20-Poly1305 through the `node:crypto` cipher API. One layer provides all nine.

Module disposition: platform → `globalThis.crypto` (Web Crypto) and `node:crypto` called directly from op bodies; `airlock` + `NamedError` for the few expected failures (C17 "Cryptography: use the platform")

Package fate: see package summary (`index`)

## Exports (10)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layerSecureRandom` | const | `not-needed` | `crypto.getRandomValues(new Uint8Array(32))`; `crypto.randomUUID()`; `randomInt(1, 7)` from `node:crypto` | Ambient randomness inside ops is Q-C10-05; in tests pass the one function the op uses: `deps: { randomBytes: (n: number) => Uint8Array }` R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |
| `layerDigest` | const | `not-needed` | `createHash('sha256').update(data).digest('hex')` from `node:crypto`; async and portable: `new Uint8Array(await crypto.subtle.digest('SHA-256', data))` | `node:crypto` also covers MD5 and SHA-1 for legacy checksums and is synchronous. One-shot `hash('sha256', data)` exists from Node 21.7 R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |
| `layerMac` | const | `not-needed` | `const tag = createHmac('sha256', secret).update(body).digest(); const ok = tag.length === given.length && timingSafeEqual(tag, given)` | Web Crypto spelling: `crypto.subtle.verify('HMAC', key, sig, body)`, which compares in constant time and returns a boolean; the op decides whether `false` is a `fail` (C17 convention) R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |
| `layerKdf` | const | `not-needed` | `const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, baseKey, 256)`; passwords: `await hash(password)` / `await verify(stored, password)` from `@node-rs/argon2` | HKDF and PBKDF2 are Web Crypto. Argon2id is in `node:crypto` only from Node 24.7 (`argon2('argon2id', { message, nonce, parallelism, tagLength, memory, passes }, callback)`); below that, and to stay on the C-02 floor of Node 24, use the library. scrypt: `scrypt` from `node:crypto` R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |
| `layerAead` | const | `not-needed` | `const c = createCipheriv('chacha20-poly1305', key, nonce, { authTagLength: 16 }); c.setAAD(aad); const ct = Buffer.concat([c.update(plaintext), c.final(), c.getAuthTag()])`; AES-GCM: `await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, plaintext)` | ChaCha20-Poly1305 is the part Web Crypto lacks. A failed tag check throws from `decipher.final()` (or rejects with `OperationError`): lift it with `airlock` into a `NamedError` `DecryptFailed` (C17) R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |
| `layerCipher` | const | `not-needed` | `await crypto.subtle.encrypt({ name: 'AES-CTR', counter, length: 64 }, key, data)` (or `{ name: 'AES-CBC', iv }`) | Unauthenticated modes; prefer AES-GCM unless a protocol demands otherwise R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |
| `layerSignature` | const | `not-needed` | `const { privateKey, publicKey } = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify']); const sig = await crypto.subtle.sign('Ed25519', privateKey, msg); const ok = await crypto.subtle.verify('Ed25519', publicKey, sig, msg)` | ECDSA: `{ name: 'ECDSA', hash: 'SHA-256' }`; RSA: `{ name: 'RSA-PSS', saltLength: 32 }`. `verify` returns a boolean R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |
| `layerKeyAgreement` | const | `not-needed` | `const shared = await crypto.subtle.deriveBits({ name: 'X25519', public: theirPublicKey }, myPrivateKey, 256)` | ECDH with `{ name: 'ECDH', public }`. Feed the bits to HKDF before using them as a key R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |
| `layerKeyWrap` | const | `not-needed` | `const wrapped = await crypto.subtle.wrapKey('raw', dataKey, kek, 'AES-KW')`; back: `await crypto.subtle.unwrapKey('raw', wrapped, kek, 'AES-KW', 'AES-GCM', false, ['encrypt', 'decrypt'])` | A failed unwrap rejects: `airlock` into a `NamedError` failure if the op should recover R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |
| `layer` | const | `not-needed` | Nothing to provide: `crypto` is a global and `node:crypto` is an import | Bundle of the nine layers above. No layers (CC-08); the composition root is `wire({ … })`. Same row as C33 `DenoCrypto.layer` |

## You already have this

Nine layers, six of which say "use `crypto.subtle`". Agreed.

**The platform already does it** (`platform`, 9)

- `NodeCrypto.layerSecureRandom` → `crypto.getRandomValues(new Uint8Array(32))`; `crypto.randomUUID()`; `randomInt(1, 7)` from `node:crypto`
- `NodeCrypto.layerDigest` → `createHash('sha256').update(data).digest('hex')` from `node:crypto`; async and portable: `new Uint8Array(await crypto.subtle.digest('SHA-256', data))`
- `NodeCrypto.layerMac` → `const tag = createHmac('sha256', secret).update(body).digest(); const ok = tag.length === given.length && timingSafeEqual(tag, given)`
- `NodeCrypto.layerKdf` → `const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, baseKey, 256)`; passwords: `await hash(password)` / `await verify(stored, password)` from `@node-rs/argon2`
- `NodeCrypto.layerAead` → `const c = createCipheriv('chacha20-poly1305', key, nonce, { authTagLength: 16 }); c.setAAD(aad); const ct = Buffer.concat([c.update(plaintext), c.final(), c.getAuthTag()])`; AES-GCM: `await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, plaintext)`
- `NodeCrypto.layerCipher` → `await crypto.subtle.encrypt({ name: 'AES-CTR', counter, length: 64 }, key, data)` (or `{ name: 'AES-CBC', iv }`)
- `NodeCrypto.layerSignature` → `const { privateKey, publicKey } = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify']); const sig = await crypto.subtle.sign('Ed25519', privateKey, msg); const ok = await crypto.subtle.verify('Ed25519', publicKey, sig, msg)`
- `NodeCrypto.layerKeyAgreement` → `const shared = await crypto.subtle.deriveBits({ name: 'X25519', public: theirPublicKey }, myPrivateKey, 256)`
- `NodeCrypto.layerKeyWrap` → `const wrapped = await crypto.subtle.wrapKey('raw', dataKey, kek, 'AES-KW')`; back: `await crypto.subtle.unwrapKey('raw', wrapped, kek, 'AES-KW', 'AES-GCM', false, ['encrypt', 'decrypt'])`

**The concept is gone; write this instead** (`not-needed`, 1)

- `NodeCrypto.layer` → Nothing to provide: `crypto` is a global and `node:crypto` is an import

## Use these instead

Nothing to install for most of it: `globalThis.crypto` and `node:crypto`.

- [@noble/hashes](https://www.npmjs.com/package/@noble/hashes): audited pure-JS hashes, HMAC, HKDF, scrypt, Argon2. Fits because: synchronous functions on `Uint8Array`; runs on every runtime; MIT.
- [@node-rs/argon2](https://www.npmjs.com/package/@node-rs/argon2): native Argon2 with prebuilt binaries. Fits because: `hash` / `verify` promises for Node below 24.7; MIT.
- [jose](https://www.npmjs.com/package/jose): JWT, JWS, JWE and key import/export on Web Crypto. Fits because: runtime-neutral, promise-based, no dependencies; MIT.
- [@noble/ciphers](https://www.npmjs.com/package/@noble/ciphers): audited pure-JS ChaCha20-Poly1305, XChaCha, AES. Fits because: for runtimes whose Web Crypto has no ChaCha; MIT.

## Notes and gaps

- Row targets match C33 `deno/DenoCrypto` except where Node adds something Web Crypto lacks (synchronous hashing, ChaCha20-Poly1305, Argon2id), which is the only content this module has of its own.
- Bytes to hex or base64: `Buffer.from(bytes).toString('hex')` on Node 24; `bytes.toHex()` / `Uint8Array.fromBase64` once the runtime floor allows (floor is Node ≥ 24, DL-36; noted in CONVENTIONS).
- Types: `CryptoKey`, `KeyObject` and `Uint8Array` are the platform types; no opaque wrappers (C17).

---
<!-- file: api/packages/platform/node-shared/NodeDatagramSocket.md -->

# packages/platform/node-shared/NodeDatagramSocket → better-effect

Upstream purpose: UDP for upstream's datagram socket service on `node:dgram`: opens and binds a socket per reader with address family, address/port reuse, buffer sizes, broadcast, TTL and multicast settings, an optional default peer or connected mode, a bounded receive buffer and an error callback; or adopts a socket the caller already created. Host names in endpoints are resolved when the socket opens.

Module disposition: platform → `node:dgram`: `createSocket`, `bind`, `send`, the `message` event as an async iterable with `on(sock, 'message', { signal })`, bounded with a `channel` from `@better-effect/sync` when the consumer can fall behind (C30 `socket/DatagramSocket`)

Package fate: see package summary (`index`)

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Endpoint` | interface | `platform` | `{ address: string; port: number }`, the shape of `rinfo` and the arguments of `sock.send(msg, port, address)` | Plain object; no IP-address class (C23 `net/NetAddress`: strings at the boundaries). `send` resolves host names itself |
| `BindOptions` | interface | `platform` | `sock.bind({ address: '0.0.0.0', port: 41234 }); await once(sock, 'listening')` | `dgram.BindOptions`. Port 0 picks a free port; read it back with `sock.address().port` |
| `Options` | type | `platform` | `const sock = createSocket({ type: 'udp4', reuseAddr: true, reusePort: true, recvBufferSize, sendBufferSize, signal }); sock.bind(41234, () => { sock.setBroadcast(true); sock.setTTL(64); sock.setMulticastTTL(4); sock.setMulticastLoopback(false); sock.addMembership('239.1.2.3') })` | `dgram.SocketOptions` for what is fixed at creation (`type`, `ipv6Only`, reuse flags, kernel buffer sizes), setters after binding for the rest. Connected mode: `sock.connect(port, address)`, then `sock.send(msg)`. The `signal` option closes the socket on abort. Bounded inbox: next rows and C30 `ReceiveBufferOptions` |
| `FromSocketOptions` | interface | `not-needed` | Nothing to pass: the socket you configured is the socket you use | Options for adopting an existing socket (default peer, receive buffer, error callback). A default peer is a `const peer = { address, port }` next to the socket |
| `make` | const | `platform` | `for await (const [msg, rinfo] of on(sock, 'message', { signal })) sock.send(msg, rinfo.port, rinfo.address)` | `on` from `node:events`. That iterator buffers without limit; when the consumer can fall behind, use the bounded inbox from C30: `const inbox = channel<Packet>({ capacity: 1024 }); sock.on('message', (msg, rinfo) => { if (!inbox.trySend({ msg, rinfo })) dropped++ })`. Failures: `DatagramSocketOpenError`, `DatagramSocketWriteError` (C30 classes) through `airlock` |
| `fromSocket` | const | `not-needed` | `deps: { udp: Socket }` (`Socket` from `node:dgram`), or `await using stack = new AsyncDisposableStack(); stack.defer(() => new Promise<void>((done) => sock.close(() => done())))` to tie its lifetime to a block | A socket in `deps` is already adopted; closing is `resource` or a disposable stack (CC-05). Same idea as C33 `DenoDatagramSocket.fromDatagramConn` |
| `layer` | const | `package` | `wire({ udp: () => resource(async () => { const sock = createSocket('udp4'); sock.bind(41234); await once(sock, 'listening'); return sock }, (sock) => new Promise<void>((done) => sock.close(() => done()))) })` | `@better-effect/wire` builds it once and `resource` (`@better-effect/core`, CC-05) closes it with the deps. A fake in tests: `fakeDeps<{ udp: Pick<Socket, 'send'> }>(…)` from `@better-effect/test`. No layers (CC-08); the composition root is `wire({ … })` |

## You already have this

Six hundred lines of options, each of which is a `dgram` option or a `dgram` setter with a longer name.

**In another `@better-effect/*` package** (`package`, 1)

- `NodeDatagramSocket.layer` → `wire({ udp: () => resource(async () => { const sock = createSocket('udp4'); sock.bind(41234); await once(sock, 'listening'); return sock }, (sock) => new Promise<void>((done) => sock.close(() => done()))) })`

**The platform already does it** (`platform`, 4)

- `NodeDatagramSocket.Endpoint` → `{ address: string; port: number }`, the shape of `rinfo` and the arguments of `sock.send(msg, port, address)`
- `NodeDatagramSocket.BindOptions` → `sock.bind({ address: '0.0.0.0', port: 41234 }); await once(sock, 'listening')`
- `NodeDatagramSocket.Options` → `const sock = createSocket({ type: 'udp4', reuseAddr: true, reusePort: true, recvBufferSize, sendBufferSize, signal }); sock.bind(41234, () => { sock.setBroadcast(true); sock.setTTL(64); sock.setMulticastTTL(4); sock.setMulticastLoopback(false); sock.addMembership('239.1.2.3') })`
- `NodeDatagramSocket.make` → `for await (const [msg, rinfo] of on(sock, 'message', { signal })) sock.send(msg, rinfo.port, rinfo.address)`

**The concept is gone; write this instead** (`not-needed`, 2)

- `NodeDatagramSocket.FromSocketOptions` → Nothing to pass: the socket you configured is the socket you use
- `NodeDatagramSocket.fromSocket` → `deps: { udp: Socket }` (`Socket` from `node:dgram`), or `await using stack = new AsyncDisposableStack(); stack.defer(() => new Promise<void>((done) => sock.close(() => done())))` to tie its lifetime to a block

## Use these instead

Nothing to install: `node:dgram`, `node:events`.

- [multicast-dns](https://www.npmjs.com/package/multicast-dns): mDNS queries and responses over UDP. Fits because: a worked example of `node:dgram` multicast you can use instead of writing it; MIT.
- [dns-packet](https://www.npmjs.com/package/dns-packet): encode and decode raw DNS packets. Fits because: for the record types and escapes `node:dns` does not surface; MIT.

## Notes and gaps

- `send` takes a callback; as a promise: `await promisify(sock.send.bind(sock))(msg, port, address)`, or wrap once in your port.
- The error callback option upstream (`onError` for errors that arrive outside a read) is `sock.on('error', report)`; an unhandled `error` event is a defect that ends the process (DL-27), which is usually what you want for a broken socket.
- IPv6 link-local peers: put the zone in the address string (`'fe80::1%eth0'`); no scope-id lookup needed.
- Priority or typed-failure channels for the inbox are Q-C12-03 and Q-C10-03.

---
<!-- file: api/packages/platform/node-shared/NodeDns.md -->

# packages/platform/node-shared/NodeDns → better-effect

Upstream purpose: Upstream's DNS service on `node:dns`: system lookups that keep the resolver's address order, a configurable resolver (name servers, timeout, retries) that is cancelled when the scope closes, and a set of exported conversion helpers that turn resolver output into upstream's record types: error-code mapping, fully qualified names, escape decoding, unsigned TTLs, text re-decoding and address parsing. Also layers for the default resolver and one configured from config.

Module disposition: platform → `node:dns/promises` (`lookup`, `resolve*`, `reverse`, `Resolver`), lifted with `airlock` into the `NamedError` `DnsError` from C23 `net/Dns`, built by `toDnsError(hostname)`

Package fate: see package summary (`index`)

## Exports (14)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Options` | interface | `platform` | `const r = new Resolver({ timeout: 2_000, tries: 2 }); r.setServers(['1.1.1.1', '[2606:4700:4700::1111]:53'])` | `ResolverOptions` plus `setServers`, from `node:dns/promises` |
| `dnsErrorFromCause` | const | `core` | `class DnsError extends NamedError('DnsError')<{ kind: DnsErrorKind; code?: string; hostname: string; cause: unknown }> {}` with the curried classifier `toDnsError(hostname)(cause)` | The recipe from C23 `Dns.DnsError`, defined in full in the example below. Node's own codes (`ENOTFOUND`, `ETIMEOUT`, `ESERVFAIL`, `EAI_AGAIN`) stay as they are in `code`; a small table adds the `kind`; which ones are worth retrying is decided in `retry(op, { retryOnError: (e) => e.code === 'ETIMEOUT' })` |
| `domainNameFromResolverUnsafe` | const | `not-needed` | `const fqdn = name.endsWith('.') ? name : name + '.'` when you really need the trailing dot | Names are strings (C23 `net/Host`). Resolvers accept both forms |
| `nameTextFromResolver` | const | `platform` | `const text = name.replace(/\\(\d{3})/g, (_, d: string) => String.fromCharCode(Number(d)))` | Decodes the `\DDD` decimal escapes a resolver may return for unusual label bytes. Needed only if you display such names; for full control over wire-format names use `dns-packet` |
| `secondsFromInt32` | const | `platform` | `const ttlMs = (ttl >>> 0) * 1000` | `>>> 0` reads a value reported as signed 32-bit as unsigned; durations are milliseconds (convention) |
| `utf8FromLatin1` | const | `platform` | `Buffer.from(value, 'latin1').toString('utf8')` | Re-decodes TXT data that the resolver returned one byte per character |
| `recordsFromResolver` | const | `not-needed` | `const records = await resolveMx(name)` (already `MxRecord[]`: `{ exchange, priority }`) | `node:dns` types its answers; nothing to convert. Where the data is untrusted input for your domain, validate what you use: `decode(z.array(z.object({ exchange: z.string(), priority: z.number() })))(records)` |
| `toFamily` | const | `platform` | `lookup(host, { family: 4 })` (`4`, `6`, or `0` for both) | The option already is the number |
| `addressesFromLookup` | const | `platform` | `(await lookup(host, { all: true })).map((a) => a.address)` | Address strings; classify with `isIP` from `node:net` or `ipaddr.js` when needed |
| `lookup` | const | `platform` | `const addrs = await use(airlock({ classify: toDnsError(host) })(() => lookup(host, { all: true, order: 'verbatim' })))` | `lookup` asks the operating system (hosts file, search domains) and cannot be cancelled; the op still returns promptly on abort only if you race it, so prefer `Resolver` where cancellation matters. `order: 'verbatim'` (Node 22.1+) keeps the system's address order; `verbatim: true` on older releases |
| `resolver` | const | `platform` | `const r = new Resolver({ timeout: 2_000, tries: 2 }); const mx = await use(airlock({ classify: toDnsError(name) })((signal) => queryDns(r, signal, () => r.resolveMx(name))))` | `r.cancel()` rejects outstanding queries with `ECANCELLED`, which is how the op's signal reaches DNS. `queryDns` (in the example below) calls it on abort and turns that `ECANCELLED` back into the abort reason, so the op ends `aborted`, not failed |
| `make` | const | `platform` | `const dns = { lookup, resolve: (name: string, type: string) => r.resolve(name, type) }` | An object with two functions is the service (C23 `Dns.make`). In an op's spec only where tests substitute it: `deps: { lookup: typeof lookup }` |
| `layer` | const | `not-needed` | `import { lookup, resolveMx } from 'node:dns/promises'` | An import. No layers (CC-08); the composition root is `wire({ … })`. Test double: `await run(op, { lookup: lookupFake })` |
| `layerConfig` | const | `package` | `const cfg = await use(config(z.object({ DNS_SERVERS: z.optional(z.pipe(z.string(), z.transform((s) => s.split(',')))) }), envSource(process.env))); if (cfg.DNS_SERVERS) r.setServers(cfg.DNS_SERVERS)` | `@better-effect/config` validates, the values are ordinary arguments (`config` / `envSource` as spelled in CONVENTIONS; valibot here, any Standard Schema validator works). `setServers` throws on a malformed address: a start-up defect |

## You already have this

Half the module converts `node:dns` results into types the other half needed because it did not use `node:dns` results.

**In `@better-effect/core`** (`core`, 1)

- `NodeDns.dnsErrorFromCause` → `class DnsError extends NamedError('DnsError')<{ kind: DnsErrorKind; code?: string; hostname: string; cause: unknown }> {}` with the curried classifier `toDnsError(hostname)(cause)`

**In another `@better-effect/*` package** (`package`, 1)

- `NodeDns.layerConfig` → `const cfg = await use(config(z.object({ DNS_SERVERS: z.optional(z.pipe(z.string(), z.transform((s) => s.split(',')))) }), envSource(process.env))); if (cfg.DNS_SERVERS) r.setServers(cfg.DNS_SERVERS)`

**The platform already does it** (`platform`, 9)

- `NodeDns.Options` → `const r = new Resolver({ timeout: 2_000, tries: 2 }); r.setServers(['1.1.1.1', '[2606:4700:4700::1111]:53'])`
- `NodeDns.nameTextFromResolver` → `const text = name.replace(/\\(\d{3})/g, (_, d: string) => String.fromCharCode(Number(d)))`
- `NodeDns.secondsFromInt32` → `const ttlMs = (ttl >>> 0) * 1000`
- `NodeDns.utf8FromLatin1` → `Buffer.from(value, 'latin1').toString('utf8')`
- `NodeDns.toFamily` → `lookup(host, { family: 4 })` (`4`, `6`, or `0` for both)
- `NodeDns.addressesFromLookup` → `(await lookup(host, { all: true })).map((a) => a.address)`
- `NodeDns.lookup` → `const addrs = await use(airlock({ classify: toDnsError(host) })(() => lookup(host, { all: true, order: 'verbatim' })))`
- `NodeDns.resolver` → `const r = new Resolver({ timeout: 2_000, tries: 2 }); const mx = await use(airlock({ classify: toDnsError(name) })((signal) => queryDns(r, signal, () => r.resolveMx(name))))`
- `NodeDns.make` → `const dns = { lookup, resolve: (name: string, type: string) => r.resolve(name, type) }`

**The concept is gone; write this instead** (`not-needed`, 3)

- `NodeDns.domainNameFromResolverUnsafe` → `const fqdn = name.endsWith('.') ? name : name + '.'` when you really need the trailing dot
- `NodeDns.recordsFromResolver` → `const records = await resolveMx(name)` (already `MxRecord[]`: `{ exchange, priority }`)
- `NodeDns.layer` → `import { lookup, resolveMx } from 'node:dns/promises'`

## Use these instead

Nothing to install: `node:dns/promises`.

- [tangerine](https://www.npmjs.com/package/tangerine): DNS-over-HTTPS resolver with the `dns.promises.Resolver` interface. Fits because: drop-in where there is no system resolver; takes an `AbortController`; MIT.
- [cacheable-lookup](https://www.npmjs.com/package/cacheable-lookup): caching `dns.lookup` replacement that respects TTLs. Fits because: plugs into `http.Agent` and undici without touching your ops; MIT.
- [dns-packet](https://www.npmjs.com/package/dns-packet): encode and decode raw DNS packets. Fits because: for the record types and escapes `node:dns` does not surface; MIT.

The failure class, the classifier and the cancellation wrapper that every DNS page in this guide refers to, in one piece. `toDnsError(hostname)` reads Node's error code; `toDnsError(hostname, DENO_DNS_ERROR_KIND, readDenoDnsName)` reads Deno's error name. `queryDns` hands the op's `signal` to the resolver and keeps a cancelled query an abort, not a failure:

```ts reference
import { NamedError } from '@better-effect/core';

type DnsErrorKind = 'NotFound' | 'Timeout' | 'Refused' | 'Temporary' | 'Unknown';

class DnsError extends NamedError('DnsError')<{
  readonly kind: DnsErrorKind;
  readonly code?: string;
  readonly hostname: string;
  readonly cause: unknown;
}> {}

type DnsKindTable = ReadonlyMap<string, DnsErrorKind>;
type DnsCodeReader = (cause: unknown) => string | undefined;

const NODE_DNS_ERROR_KIND: DnsKindTable = new Map<string, DnsErrorKind>([
  ['ENOTFOUND', 'NotFound'],
  ['ENODATA', 'NotFound'],
  ['ENONAME', 'NotFound'],
  ['ETIMEOUT', 'Timeout'],
  ['ETIMEDOUT', 'Timeout'],
  ['EREFUSED', 'Refused'],
  ['ECONNREFUSED', 'Refused'],
  ['EAI_AGAIN', 'Temporary'],
  ['ESERVFAIL', 'Temporary'],
]);

const DENO_DNS_ERROR_KIND: DnsKindTable = new Map<string, DnsErrorKind>([
  ['NotFound', 'NotFound'],
  ['TimedOut', 'Timeout'],
  ['ConnectionRefused', 'Refused'],
]);

const stringField = (cause: unknown, key: string): string | undefined => {
  const value = typeof cause === 'object' && cause !== null ? Reflect.get(cause, key) : undefined;
  return typeof value === 'string' ? value : undefined;
};

const readNodeDnsCode: DnsCodeReader = (cause) => stringField(cause, 'code');
const readDenoDnsName: DnsCodeReader = (cause) => stringField(cause, 'name');

const toDnsError =
  (hostname: string, table: DnsKindTable = NODE_DNS_ERROR_KIND, readCode: DnsCodeReader = readNodeDnsCode) =>
  (cause: unknown): DnsError => {
    const code = readCode(cause);
    const kind = (code === undefined ? undefined : table.get(code)) ?? 'Unknown';
    return new DnsError({ kind, hostname, cause, ...(code === undefined ? {} : { code }) });
  };

const queryDns = async <T>(
  resolver: { cancel(): void },
  signal: AbortSignal,
  query: () => Promise<T>,
): Promise<T> => {
  const cancel = () => resolver.cancel();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    return await query();
  } catch (cause) {
    if (signal.aborted && readNodeDnsCode(cause) === 'ECANCELLED') throw signal.reason;
    throw cause;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
};
```

A query cancelled from outside, while the op's `signal` is still active, is not an abort: it fails as `DnsError` with kind `Unknown` and code `ECANCELLED`. So `queryDns` needs one `Resolver` per op, or one for each group of queries that abort together: make it inside the op body. `resolver.cancel()` drops every pending query on that resolver, so with a shared one the abort of one op also fails the queries of the other ops in this way.

## Notes and gaps

- Fate follows C23 `net/index` (out of scope as a package, runtime for the calls). Same failure tag as C33 `deno/DenoDns`.
- Upstream folds several resolver codes into a small set of reasons (not found, timeout, temporary, refused, server failure). `DnsError.kind` does the same with a nine-entry table, and `DnsError.code` keeps Node's code string, so nothing is lost: an unlisted code is `Unknown` with its code kept. Deno uses the same class with its own table, keyed by the error name (`NotFound`, `TimedOut`, `ConnectionRefused`).
- IPv6 name servers with a zone are rejected upstream; `setServers` has the same limitation.

---
<!-- file: api/packages/platform/node-shared/NodeFileSystem.md -->

# packages/platform/node-shared/NodeFileSystem → better-effect

Upstream purpose: The Node implementation of upstream's file-system service: reading and writing files, file handles with seek and truncate, stat, directories, copy, rename, remove, links, permissions and times, temporary files and directories with scoped cleanup, and file watching, with every failure mapped into upstream's platform error.

Module disposition: platform → `node:fs/promises` lifted with `airlock`; a narrow port type in `deps` where tests need a fake (C09 `FileSystem`); whether the process-main recipe (`airlocks/main.ts`) ships the lifted ops and a tagged `FsError` is Q-C09-03

Package fate: see package summary (`index`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layer` | const | `open` | Q-C09-03. Today: `const text = await use(airlock({ classify: toFsError })((signal) => readFile(path, { encoding: 'utf8', signal })))` with `class FsError extends NamedError('FsError')<{ code: string; path?: string; cause: unknown }> {}` in your project; as a dep where tests need a fake: `wire({ files: () => ({ read: (p: string, signal: AbortSignal) => readFile(p, { encoding: 'utf8', signal }) }) })` | Q-C09-03 (open since C09): does the process-main recipe (`airlocks/main.ts`) ship pre-lifted file-system ops with one tagged `FsError`, or does each project lift `node:fs/promises` with `airlock` and declare its own? This row is the Node implementation such a recipe would replace, so it is recorded as open here and not decided. Either way there is no service tag (C-07) and no layer |

## You already have this

Eight hundred lines re-exporting `node:fs` with different error objects.

**Still open; what you write today** (`open`, 1)

- `NodeFileSystem.layer` → Q-C09-03. Today: `const text = await use(airlock({ classify: toFsError })((signal) => readFile(path, { encoding: 'utf8', signal })))` with `class FsError extends NamedError('FsError')<{ code: string; path?: string; cause: unknown }> {}` in your project; as a dep where tests need a fake: `wire({ files: () => ({ read: (p: string, signal: AbortSignal) => readFile(p, { encoding: 'utf8', signal }) }) })`

## Use these instead

Nothing to install: `node:fs/promises`, `node:os` `tmpdir`.

- [chokidar](https://www.npmjs.com/package/chokidar): file watching that papers over `fs.watch` platform differences. Fits because: event emitter you bridge to a stream with `on(watcher, 'all', { signal })`; MIT.
- [pathe](https://www.npmjs.com/package/pathe): path functions that always use forward slashes. Fits because: drop-in for `node:path` when Windows separators must never appear (config files, URLs); MIT.

## Notes and gaps

- Temporary directory with cleanup: `const dir = await mkdtemp(join(tmpdir(), 'job-')); await using _ = { [Symbol.asyncDispose]: () => rm(dir, { recursive: true, force: true }) }`; on Node 24+ `await using dir = await mkdtempDisposable(prefix)`.
- Watching: `for await (const event of watch(dir, { recursive: true, signal }))` from `node:fs/promises`; `chokidar` when you need consistent events across operating systems.
- Streams: `createReadStream(path)` → `Readable.toWeb(…)` for `@better-effect/stream`; whole-file as a Blob: `await openAsBlob(path)`.
- File handles: `await using fh = await open(path, 'r+')` (`FileHandle` is async-disposable on current Node), then `fh.read`, `fh.write`, `fh.truncate`.
- Same area fate as C33 `deno/DenoFileSystem` (platform); that row is `platform` with Q-C09-03 in its note, this one is `open` because the Node package is where the recipe question lands. To normalize at reconciliation.

---
<!-- file: api/packages/platform/node-shared/NodeHttpCompression.md -->

# packages/platform/node-shared/NodeHttpCompression → better-effect

Upstream purpose: HTTP response compression on `node:zlib`: the set of algorithms the running Node supports (zstd only where available), one-shot compression of byte-array bodies with a fallback for everything else, and streaming compressors that flush after every chunk so that event streams are not held back, as a Node duplex and as a Web stream transformer.

Module disposition: platform → compression middleware of the HTTP framework (`compress()` from `hono/compress`, `@fastify/compress`); underneath `node:zlib` (`gzip`, `createBrotliCompress`, `createZstdCompress`) or `CompressionStream` (C22 `http/HttpPlatform`)

Package fate: see package summary (`index`)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `algorithms` | const | `platform` | `const algorithms = typeof zlib.createZstdCompress === 'function' ? ['gzip', 'deflate', 'br', 'zstd'] as const : ['gzip', 'deflate', 'br'] as const` | A feature check on `node:zlib` (zstd arrived in Node 22.15 / 23.8). Middleware does this for you |
| `make` | const | `out-of-scope` | `app.use(compress())` from `hono/compress`, or `await app.register(fastifyCompress, { encodings: ['zstd', 'br', 'gzip'] })`; one-shot by hand: `const body = await promisify(gzip)(bytes, { level: 6 })` | Negotiation (`Accept-Encoding`, `Vary`, thresholds, `content-length`) is the middleware's job (C22 `HttpPlatform.Compression` → recipe). Brotli one-shot: `promisify(brotliCompress)(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 5, [constants.BROTLI_PARAM_SIZE_HINT]: bytes.byteLength } })`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `compressTransform` | const | `platform` | `createGzip({ flush: constants.Z_SYNC_FLUSH })`, `createBrotliCompress({ flush: constants.BROTLI_OPERATION_FLUSH })`, `createZstdCompress({ flush: constants.ZSTD_e_flush })` from `node:zlib`; use: `await pipeline(source, createGzip(), res, { signal })` | The flush constants make each written chunk leave immediately, which server-sent events need. Without them the compressor batches for ratio |
| `compressTransformWeb` | const | `standard` | `body.pipeThrough(new CompressionStream('gzip'))`; brotli or zstd: `body.pipeThrough(Duplex.toWeb(createBrotliCompress({ flush: constants.BROTLI_OPERATION_FLUSH })))` | Compression Streams standard for gzip and deflate; `Duplex.toWeb` (`node:stream`) turns any zlib transform into a `{ readable, writable }` pair that `pipeThrough` accepts. `CompressionStream` has no per-chunk flush control |

## You already have this

Compression, abstracted, so that the abstraction can call `zlib`.

**The platform already does it** (`platform`, 2)

- `NodeHttpCompression.algorithms` → `const algorithms = typeof zlib.createZstdCompress === 'function' ? ['gzip', 'deflate', 'br', 'zstd'] as const : ['gzip', 'deflate', 'br'] as const`
- `NodeHttpCompression.compressTransform` → `createGzip({ flush: constants.Z_SYNC_FLUSH })`, `createBrotliCompress({ flush: constants.BROTLI_OPERATION_FLUSH })`, `createZstdCompress({ flush: constants.ZSTD_e_flush })` from `node:zlib`; use: `await pipeline(source, createGzip(), res, { signal })`

**An open standard already does it** (`standard`, 1)

- `NodeHttpCompression.compressTransformWeb` → `body.pipeThrough(new CompressionStream('gzip'))`; brotli or zstd: `body.pipeThrough(Duplex.toWeb(createBrotliCompress({ flush: constants.BROTLI_OPERATION_FLUSH })))`

**A recipe (user-owned airlock) over a library** (`out-of-scope`, recipe (Q-P3-18), 1)

- `NodeHttpCompression.make` → `app.use(compress())` from `hono/compress`, or `await app.register(fastifyCompress, { encodings: ['zstd', 'br', 'gzip'] })`; one-shot by hand: `const body = await promisify(gzip)(bytes, { level: 6 })`

## Use these instead

Nothing to install for the compressors: `node:zlib`, `CompressionStream`.

- [@fastify/compress](https://www.npmjs.com/package/@fastify/compress): response compression for Fastify with negotiation and thresholds. Fits because: gzip, deflate, brotli and zstd on `node:zlib`; MIT.
- [hono](https://www.npmjs.com/package/hono): web framework on the Fetch API; `Deno.serve(app.fetch)` is the whole Deno integration. Fits because: handlers are plain async functions that call `run(op, deps)`; same app on Node, Bun, Deno and Workers; MIT.
- [compression](https://www.npmjs.com/package/compression): response compression middleware for `node:http` and Express. Fits because: the long-standing reference for negotiation rules; MIT.
- [fflate](https://www.npmjs.com/package/fflate): fast pure-JS gzip, deflate and zip. Fits because: for runtimes without `node:zlib` when `CompressionStream` is not enough; MIT.

## Notes and gaps

- Remember to drop `content-length` and add `vary: accept-encoding` when compressing by hand (C22 `HttpPlatform.makeCompressionWeb`).
- Used upstream by the Node, Bun and Deno HTTP platform modules alike (see `deno/DenoHttpPlatform` in this batch).

---
<!-- file: api/packages/platform/node-shared/NodePath.md -->

# packages/platform/node-shared/NodePath → better-effect

Upstream purpose: Provides upstream's path service from `node:path`: host-default, POSIX and Windows flavours, plus file-URL conversion from `node:url` that reports a bad URL as a typed argument error.

Module disposition: platform → `node:path` (`path`, `path.posix`, `path.win32`) and `fileURLToPath` / `pathToFileURL` from `node:url` (C10 `Path`)

Package fate: see package summary (`index`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layerPosix` | const | `platform` | `import { posix } from 'node:path'; posix.join('a', 'b')`; URL side: `fileURLToPath(url, { windows: false })` | For paths that must use `/` whatever the host is. The `windows` option of the URL helpers exists from Node 22.1 |
| `layerWin32` | const | `platform` | `import { win32 } from 'node:path'; win32.basename('C:\\temp\\a.txt')`; URL side: `pathToFileURL(p, { windows: true })` | For manipulating Windows paths from any host |
| `layer` | const | `not-needed` | `import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url'` | An import, not a service lookup (C10 `Path.layer`). No layers (CC-08); the composition root is `wire({ … })`. `fileURLToPath` throws a `TypeError` on a non-file URL: a wrong argument is a defect (DL-27), as in C10 `PlatformError.BadArgument` |

## You already have this

Three layers that each spread `node:path` into an object so it can be looked up instead of imported.

**The platform already does it** (`platform`, 2)

- `NodePath.layerPosix` → `import { posix } from 'node:path'; posix.join('a', 'b')`; URL side: `fileURLToPath(url, { windows: false })`
- `NodePath.layerWin32` → `import { win32 } from 'node:path'; win32.basename('C:\\temp\\a.txt')`; URL side: `pathToFileURL(p, { windows: true })`

**The concept is gone; write this instead** (`not-needed`, 1)

- `NodePath.layer` → `import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url'`

## Use these instead

Nothing to install: `node:path`, `node:url`.

- [pathe](https://www.npmjs.com/package/pathe): path functions that always use forward slashes. Fits because: drop-in for `node:path` when Windows separators must never appear (config files, URLs); MIT.

## Notes and gaps

- Same rows as `deno/DenoPath` (this batch) and C33 `bun/BunPath`.
- Module-relative files need neither: `import.meta.dirname`, `import.meta.filename`, or `new URL('./data.json', import.meta.url)`.

---
<!-- file: api/packages/platform/node-shared/NodeRuntime.md -->

# packages/platform/node-shared/NodeRuntime → better-effect

Upstream purpose: The process entry point for Node: runs a program as the main fiber, interrupts it on SIGINT or SIGTERM, lets a teardown function choose the exit code, optionally reports the failure, and calls `process.exit` when a signal arrived or the code is non-zero.

Module disposition: new-in-be → `runMain(op, deps, { exitCode? })` in the proposed the process-main recipe (`airlocks/main.ts`) (proposal from P01/C11, reused; not a new proposal)

Package fate: see package summary (`index`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `runMain` | const | `new-in-be` | `import { runMain } from './airlocks/main.ts'` then `await runMain(main, deps)`. By hand: `const c = new AbortController(); for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => c.abort()); const r = await run(main, deps, { signal: c.signal }); process.exitCode = r.kind === 'ok' ? 0 : 1` | Reuses the accepted `runMain` proposal (P01, C11 `Runtime`): links the signals to an `AbortController`, awaits disposal of the deps, sets the exit code from the outcome (0 ok, 1 failure or defect, 128 + signal number when aborted by a signal), prints a defect once. Upstream options: `teardown` → `exitCode: (outcome) => number \| undefined`; `disableErrorReporting` → `report: false` (option names are the open item of P03 `platform/runtime.mdx`; exit-code metadata on errors is Q-C11-04). One `runMain` for Node, Bun and Deno: Q-C33-01 |

## You already have this

The one export in this package worth keeping. It is sixty lines; the other eleven thousand are on their own.

**Proposed for better-effect** (`new-in-be`, 1)

- `NodeRuntime.runMain` → `import { runMain } from './airlocks/main.ts'` then `await runMain(main, deps)`. By hand: `const c = new AbortController(); for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => c.abort()); const r = await run(main, deps, { signal: c.signal }); process.exitCode = r.kind === 'ok' ? 0 : 1`

## Use these instead

Nothing to install for the hand-written version: `process.once`, `process.exitCode`, `AbortController`.

- [close-with-grace](https://www.npmjs.com/package/close-with-grace): graceful shutdown on signals and fatal errors, with a deadline. Fits because: what to use today, before `runMain` exists: one async callback where you abort your controller; MIT.
- [exit-hook](https://www.npmjs.com/package/exit-hook): run callbacks when the process exits. Fits because: small, covers the synchronous and bounded-async cases; MIT.
- [signal-exit](https://www.npmjs.com/package/signal-exit): fire a handler however the process ends. Fits because: the primitive most CLIs already depend on; ISC.

## Notes and gaps

- Setting `process.exitCode` and letting the event loop drain is preferred to `process.exit()`, which can cut off pending writes to stdout; upstream calls `process.exit` only after a signal or a non-zero code, and `runMain` keeps that behaviour as a fallback with a deadline.
- Telemetry flush at exit (who calls `sdk.shutdown()`) is Q-C24-01.
- This row is the package's only survivor; see the package fate on `node-shared/index`. `@effect/platform-node` re-exports it as its own `NodeRuntime` (batch C35): same row.

---
<!-- file: api/packages/platform/node-shared/NodeSink.md -->

# packages/platform/node-shared/NodeSink → better-effect

Upstream purpose: Bridges upstream streams into Node writable streams: a sink (and the channel and pull loop underneath it) that writes each chunk, waits for `drain` when the writable applies backpressure, maps stream errors to a typed error, and ends or destroys the writable when the source finishes or fails.

Module disposition: platform → `await pipeline(source, nodeWritable, { signal })` from `node:stream/promises`, or `readable.pipeTo(Writable.toWeb(nodeWritable), { signal })` for a Web stream source (C11 `Sink` → `@better-effect/stream` terminals and `pipeTo`)

Package fate: see package summary (`index`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `fromWritable` | const | `platform` | `await use(airlock({ classify: (cause) => new WriteFailed({ path, cause }) })((signal) => readable.pipeTo(Writable.toWeb(createWriteStream(path)), { signal })))` | `Writable.toWeb` from `node:stream`. `pipeTo` waits for `drain`, closes the destination at the end and aborts it on failure. Keep the destination open (upstream `endOnDone: false`): `{ preventClose: true }`. Strings with an encoding: `pipeThrough(new TextEncoderStream())` first. `WriteFailed` is your own `NamedError` class |
| `fromWritableChannel` | const | `not-needed` | Nothing to write: the same `pipeTo` / `pipeline` call | No Channel type (C12). The channel form exists upstream so the sink can be composed into other channels |
| `pullIntoWritable` | const | `platform` | `for await (const chunk of source) { if (!writable.write(chunk)) await once(writable, 'drain', { signal }) } writable.end(); await finished(writable)` | The hand-written loop, for when you need to do something between chunks. `once` from `node:events`, `finished` from `node:stream/promises`. `pipeline(source, writable, { signal, end: false })` does all of it, including destroying the writable on error |

## You already have this

Backpressure, error propagation and cleanup for writables. Node calls that `pipeline`.

**The platform already does it** (`platform`, 2)

- `NodeSink.fromWritable` → `await use(airlock({ classify: (cause) => new WriteFailed({ path, cause }) })((signal) => readable.pipeTo(Writable.toWeb(createWriteStream(path)), { signal })))`
- `NodeSink.pullIntoWritable` → `for await (const chunk of source) { if (!writable.write(chunk)) await once(writable, 'drain', { signal }) } writable.end(); await finished(writable)`

**The concept is gone; write this instead** (`not-needed`, 1)

- `NodeSink.fromWritableChannel` → Nothing to write: the same `pipeTo` / `pipeline` call

## Use these instead

Nothing to install: `node:stream`, `node:stream/promises`.

- [get-stdin](https://www.npmjs.com/package/get-stdin): read all of stdin as a string or buffer. Fits because: one promise; nothing to wrap; MIT.

## Notes and gaps

- From `@better-effect/stream`: its streams are Web `ReadableStream`s, so the terminal step into a Node writable is always `pipeTo(Writable.toWeb(w))`; `forEach` / `drain` / `collect` (N-C08-05) cover the non-Node ends.
- Same row as C33 `bun/BunSink`. The reverse direction (Node readable → stream) is `node-shared/NodeStream`, batch C35.
- Typed stream errors in general are Q-C08-10.

---
<!-- file: api/packages/platform/node-shared/index.md -->

# packages/platform/node-shared/index → better-effect

Upstream purpose: Barrel of `@effect/platform-node-shared`: one namespace per module with the Node-API implementations of upstream's platform services that the Node, Bun and Deno packages share (file system, path, stdio, terminal, child processes, sockets, UDP, DNS, crypto, HTTP compression, stream and sink bridges, cluster socket transport) and the process entry point.

Module disposition: not-needed → no package: the `node:` built-ins called directly from op bodies; `runMain` from the process-main recipe (`airlocks/main.ts`)

Package fate: not needed. `@effect/platform-node-shared` is the implementation library shared by `@effect/platform-node`, `-bun` and `-deno`: Node-API implementations of upstream's platform services. None of its modules becomes a `@better-effect/*` package: each maps to the `node:` built-in it wraps (`node:fs/promises`, `node:path`, `node:child_process`, `node:net`, `node:dgram`, `node:dns/promises`, `node:crypto`, `node:zlib`, `node:stream`, `node:readline`), called directly from op bodies and lifted with `airlock` where a typed failure is wanted. The one surviving export is `NodeRuntime.runMain` → `runMain` in the proposed the process-main recipe (`airlocks/main.ts`) (P01, C11; reused, not a new proposal). Three open items decide whether the process-main recipe (`airlocks/main.ts`) gains more than `runMain`: Q-C09-03 (file-system ops with a tagged `FsError`, row `NodeFileSystem.layer`), Q-C30-01 (process `exec` helper, rows `NodeChildProcessSpawner.layer` and `.layerProxyProcess`), Q-C30-02 (WebSocket bridge in `@better-effect/stream`). Cluster transport (`NodeClusterSocket`) is out-of-scope with the rest of cluster (C16). For batch C35: `@effect/platform-node` modules that re-export or thinly wrap a node-shared module take that module's row fates unchanged, and the remaining node-shared modules (`NodeSocket`, `NodeSocketServer`, `NodeStdio`, `NodeStream`, `NodeTerminal`, `NodeWS`) are platform as listed on this index.

## Exports (18)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `NodeAddressResolver` | namespace-re-export | `not-needed` | `net.connect({ host, port })` resolves names itself; the list: `await lookup(host, { all: true })` from `node:dns/promises` | See `NodeAddressResolver` (C23 `net/AddressResolver`) |
| `NodeChildProcessProxy` | namespace-re-export | `platform` | `const helper = fork(new URL('./spawn-helper.ts', import.meta.url)); helper.send({ file, args })` | See `NodeChildProcessProxy`; a shipped helper-process mode is a sub-question of Q-C30-01 |
| `NodeChildProcessSpawner` | namespace-re-export | `platform` | `spawn(file, args, { signal })` / `promisify(execFile)` from `node:child_process`, behind an `Exec` port in `deps` | See `NodeChildProcessSpawner` (C30 `process`). Two of its rows are open under Q-C30-01 |
| `NodeClusterSocket` | namespace-re-export | `out-of-scope` | No cluster: the durable platform's SDK owns node-to-node transport | See `NodeClusterSocket` (C16 `cluster/SocketRunner`) |
| `NodeCrypto` | namespace-re-export | `platform` | `createHash('sha256').update(data).digest('hex')`, `crypto.subtle.*`, `createCipheriv('chacha20-poly1305', …)` | See `NodeCrypto` (C17 "Cryptography: use the platform") |
| `NodeDatagramSocket` | namespace-re-export | `platform` | `const sock = createSocket({ type: 'udp4', reuseAddr: true, signal }); sock.bind(41234); await once(sock, 'listening')` | See `NodeDatagramSocket` (C30 `socket/DatagramSocket`) |
| `NodeDns` | namespace-re-export | `platform` | `await use(airlock({ classify: toDnsError(name) })(() => resolveMx(name)))` with `node:dns/promises` | See `NodeDns` (C23 `net/Dns`) |
| `NodeFileSystem` | namespace-re-export | `platform` | `await use(airlock({ classify: toFsError })((signal) => readFile(path, { encoding: 'utf8', signal })))` with `node:fs/promises` | See `NodeFileSystem` (C09 `FileSystem`). Its one row is open under Q-C09-03 |
| `NodeHttpCompression` | namespace-re-export | `platform` | `app.use(compress())` middleware; underneath `zlib.createGzip()`, `createBrotliCompress()`, `createZstdCompress()` | See `NodeHttpCompression` (C22 `http/HttpPlatform`) |
| `NodePath` | namespace-re-export | `platform` | `import path from 'node:path'`; `fileURLToPath` / `pathToFileURL` from `node:url` | See `NodePath` (C10 `Path`) |
| `NodeRuntime` | namespace-re-export | `new-in-be` | `await runMain(main, deps)` from the process-main recipe (`airlocks/main.ts`) (existing proposal, reused) | See `NodeRuntime`. The only export of the package that survives |
| `NodeSink` | namespace-re-export | `platform` | `await pipeline(source, nodeWritable, { signal })` from `node:stream/promises`, or `readable.pipeTo(Writable.toWeb(nodeWritable), { signal })` | See `NodeSink` (C11 `Sink`) |
| `NodeSocket` | namespace-re-export | `platform` | `const socket = connect({ host, port }); const { readable, writable } = Duplex.toWeb(socket)` (`node:net`, `node:stream`) | Module converted in batch C35; fate from C30 `socket/Socket` (flat failure tags `SocketOpenFailed`, `SocketReadFailed`, `SocketWriteFailed`) |
| `NodeSocketServer` | namespace-re-export | `platform` | `const server = createServer(); server.listen(8080); for await (const [socket] of on(server, 'connection', { signal })) group.spawn(handleConnection(socket))` inside `scope` | Module converted in batch C35; fate from C30 `socket/SocketServer`. WebSocket variant: `new WebSocketServer({ port })` from `ws` |
| `NodeStdio` | namespace-re-export | `platform` | `process.argv.slice(2)`, `process.stdin`, `process.stdout.write(s)`, `process.stdout.isTTY` | Module converted in batch C35; fate from C11 `Stdio` |
| `NodeStream` | namespace-re-export | `platform` | `Readable.toWeb(nodeReadable)` gives a `ReadableStream` that `@better-effect/stream` operators accept; `Readable.fromWeb(stream)` goes back | Module converted in batch C35; fate from C12 `Stream` (Web Streams are the stream type, Q-C08-10 for error typing) |
| `NodeTerminal` | namespace-re-export | `platform` | `await createInterface({ input: process.stdin, output: process.stdout }).question('name? ', { signal })` from `node:readline/promises` | Module converted in batch C35; fate from C12 `Terminal` |
| `NodeWS` | namespace-re-export | `platform` | `new WebSocket(url)` (global on Node 24+); servers and custom headers: `import { WebSocket, WebSocketServer } from 'ws'` | Module converted in batch C35: a star re-export of the `ws` package, which you import directly |

## You already have this

A shared library so three packages can agree on how to call `node:fs`. `node:fs` was the shared library.

**Proposed for better-effect** (`new-in-be`, 1)

- `node-shared.NodeRuntime` → `await runMain(main, deps)` from the process-main recipe (`airlocks/main.ts`) (existing proposal, reused)

**The platform already does it** (`platform`, 15)

- `node-shared.NodeChildProcessProxy` → `const helper = fork(new URL('./spawn-helper.ts', import.meta.url)); helper.send({ file, args })`
- `node-shared.NodeChildProcessSpawner` → `spawn(file, args, { signal })` / `promisify(execFile)` from `node:child_process`, behind an `Exec` port in `deps`
- `node-shared.NodeCrypto` → `createHash('sha256').update(data).digest('hex')`, `crypto.subtle.*`, `createCipheriv('chacha20-poly1305', …)`
- `node-shared.NodeDatagramSocket` → `const sock = createSocket({ type: 'udp4', reuseAddr: true, signal }); sock.bind(41234); await once(sock, 'listening')`
- `node-shared.NodeDns` → `await use(airlock({ classify: toDnsError(name) })(() => resolveMx(name)))` with `node:dns/promises`
- `node-shared.NodeFileSystem` → `await use(airlock({ classify: toFsError })((signal) => readFile(path, { encoding: 'utf8', signal })))` with `node:fs/promises`
- `node-shared.NodeHttpCompression` → `app.use(compress())` middleware; underneath `zlib.createGzip()`, `createBrotliCompress()`, `createZstdCompress()`
- `node-shared.NodePath` → `import path from 'node:path'`; `fileURLToPath` / `pathToFileURL` from `node:url`
- `node-shared.NodeSink` → `await pipeline(source, nodeWritable, { signal })` from `node:stream/promises`, or `readable.pipeTo(Writable.toWeb(nodeWritable), { signal })`
- `node-shared.NodeSocket` → `const socket = connect({ host, port }); const { readable, writable } = Duplex.toWeb(socket)` (`node:net`, `node:stream`)
- `node-shared.NodeSocketServer` → `const server = createServer(); server.listen(8080); for await (const [socket] of on(server, 'connection', { signal })) group.spawn(handleConnection(socket))` inside `scope`
- `node-shared.NodeStdio` → `process.argv.slice(2)`, `process.stdin`, `process.stdout.write(s)`, `process.stdout.isTTY`
- `node-shared.NodeStream` → `Readable.toWeb(nodeReadable)` gives a `ReadableStream` that `@better-effect/stream` operators accept; `Readable.fromWeb(stream)` goes back
- `node-shared.NodeTerminal` → `await createInterface({ input: process.stdin, output: process.stdout }).question('name? ', { signal })` from `node:readline/promises`
- `node-shared.NodeWS` → `new WebSocket(url)` (global on Node 24+); servers and custom headers: `import { WebSocket, WebSocketServer } from 'ws'`

**The concept is gone; write this instead** (`not-needed`, 1)

- `node-shared.NodeAddressResolver` → `net.connect({ host, port })` resolves names itself; the list: `await lookup(host, { all: true })` from `node:dns/promises`

**Not our product area; write this instead** (`out-of-scope`, 1)

- `node-shared.NodeClusterSocket` → No cluster: the durable platform's SDK owns node-to-node transport

## Use these instead

Nothing to install for most of it: the `node:` built-ins.

- [execa](https://www.npmjs.com/package/execa): process execution with templates, pipes and line iteration. Fits because: promise API with `cancelSignal`, argument arrays by default; MIT.
- [ws](https://www.npmjs.com/package/ws): WebSocket server (and a client with headers, ping/pong) for Node. Fits because: the server half the platform does not ship; browser-style events; MIT.
- [close-with-grace](https://www.npmjs.com/package/close-with-grace): graceful shutdown on signals and fatal errors, with a deadline. Fits because: what to use today, before `runMain` exists: one async callback where you abort your controller; MIT.

## Notes and gaps

- Package README: installation instructions and a link to the documentation site only. `package.json` shows two runtime dependencies, `ws` and its types; everything else is `node:` built-ins, which is the argument for this fate in one line.
- What the process-main recipe (`airlocks/main.ts`) contains after this batch: `runMain` (accepted). Candidates behind open questions: file-system ops + `FsError` (Q-C09-03), `exec` (Q-C30-01). Nothing else from this package is proposed for it.
- Docs home: "Files, paths and terminals: use the runtime", "Sockets: use the runtime", "Workers: use the runtime", "Cryptography: use the platform", "Running ops" (`runMain` section).
- The six modules converted in C35 are listed here with the fate their area already has; if C35 finds a row that needs a different disposition, it states the reason on that row.
