# Conversion bundle C33-platform-02 (platform-bun part 2, platform-cloudflare, platform-deno part 1 (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/platform/bun/BunMultipart.md -->

# packages/platform/bun/BunMultipart → better-effect

Upstream purpose: Turns the body of a Web `Request` into a stream of multipart parts (fields and files), and offers a second helper that drains that stream into a persisted form where file parts are written to temporary files that live as long as the surrounding scope.

Module disposition: platform → `await request.formData()` on the Web `Request` that `Bun.serve` hands you; a streaming parser (`@remix-run/multipart-parser`) for uploads too large to buffer (same as C22 `http/Multipart`)

Package fate: see package summary (`packages/platform/bun/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `stream` | const | `platform` | `const form = await request.formData(); const file = form.get('avatar')` (a `File`); streaming: `for await (const part of parseMultipartRequest(request, { maxFileSize })) { … }` from `@remix-run/multipart-parser` | Upstream reads the body with Bun's batched reader and pipes it through its own multipart channel. The parser's limit errors are lifted to a `NamedError` failure with `airlock` (C17 error mapping) |
| `persisted` | const | `platform` | `for (const [name, v] of form) if (v instanceof File) await Bun.write(join(dir, crypto.randomUUID()), v)` with `await using dir = await mkdtempDisposable(join(tmpdir(), 'up-'))` (or `mkdtemp` + `rm` in `finally`) | Upstream writes file parts to temp files removed when the scope closes. `await using` is that scope. `mkdtempDisposable` needs Node 24+/recent Bun; the `finally` spelling works everywhere (runtime floor is Node ≥ 24, DL-36) |

## You already have this

**The runtime already does this (`platform`)** (2)

- `BunMultipart.stream` → `const form = await request.formData(); const file = form.get('avatar')` (a `File`); streaming: `for await (const part of parseMultipartRequest(request, { maxFileSize })) { … }` from `@remix-run/multipart-parser`
- `BunMultipart.persisted` → `for (const [name, v] of form) if (v instanceof File) await Bun.write(join(dir, crypto.randomUUID()), v)` with `await using dir = await mkdtempDisposable(join(tmpdir(), 'up-'))` (or `mkdtemp` + `rm` in `finally`)

## Use these instead

`BunMultipart`: a stream recipe in front of a channel in front of a parser, so that you never have to type `request.formData()`.

- Nothing to install for the default path: the built-ins named above. Optional:
- [`@remix-run/multipart-parser`](https://www.npmjs.com/package/@remix-run/multipart-parser) (MIT): streaming `multipart/form-data` parser over Web Streams. Fits because: an async generator over a `Request`: `for await` inside an op, limits as options, runs on Bun, Node, Deno and Workers.
- [`valibot`](https://www.npmjs.com/package/valibot) (MIT): validate the decoded fields. Fits because: Standard Schema, so `decode(schema)(fields)` gives a typed failure.

## Notes and gaps

- Field validation after parsing: `const fields = await use(decode(z.object({ title: z.string() }))(Object.fromEntries(form)))` (any Standard Schema validator; snippets use valibot).
- No better-effect API is added here; this module follows C22 `packages/effect/http/Multipart` exactly.

---
<!-- file: api/packages/platform/bun/BunPath.md -->

# packages/platform/bun/BunPath → better-effect

Upstream purpose: Provides the path service for Bun by re-using the Node implementation: the default variant follows the host OS, and two more force POSIX or Windows rules.

Module disposition: platform → `node:path` (`path`, `path.posix`, `path.win32`), which Bun ships (C10 `Path`)

Package fate: see package summary (`packages/platform/bun/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layer` | const | `not-needed` | `import * as path from 'node:path'` then `path.join(dir, name)` | No service: path functions are pure, so nothing needs faking in tests (C10) R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |
| `layerPosix` | const | `platform` | `import { posix } from 'node:path'` then `posix.join('a', 'b')` | Forces `/` rules on every OS |
| `layerWin32` | const | `platform` | `import { win32 } from 'node:path'` then `win32.join('a', 'b')` | Forces `\` rules on every OS |

## You already have this

**The runtime already does this (`platform`)** (3)

- `BunPath.layer` → `import * as path from 'node:path'` then `path.join(dir, name)`
- `BunPath.layerPosix` → `import { posix } from 'node:path'` then `posix.join('a', 'b')`
- `BunPath.layerWin32` → `import { win32 } from 'node:path'` then `win32.join('a', 'b')`

## Use these instead

`BunPath.layer`: a layer that provides the Node layer that provides `node:path`. Three hops to reach a module you can import.

- Nothing to install for the default path: the built-ins named above. Optional:
- [`pathe`](https://www.npmjs.com/package/pathe) (MIT): optional: always-forward-slash paths across OSes. Fits because: plain functions with the `node:path` signature, no service to provide.

## Notes and gaps

- Nothing to install: `node:path` is built in. `pathe` is optional.

---
<!-- file: api/packages/platform/bun/BunRedis.md -->

# packages/platform/bun/BunRedis → better-effect

Upstream purpose: Connects upstream's generic Redis service to Bun's built-in Redis client: one shared client for ordinary commands, extra non-reconnecting connections for reserved (blocking or transactional) use and for each pub/sub subscription, all closed with the scope. Also exposes the raw client behind a small service with a promise-lifting helper. A second layer reads the options from config.

Module disposition: out-of-scope → the Redis client itself in `deps`: Bun's `RedisClient` (`import { RedisClient } from 'bun'`) or `ioredis`, each call lifted with `airlock` (C25 `persistence/Redis`; recipe vs recipe is Q-C25-02)

Package fate: see package summary (`packages/platform/bun/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `BunRedis` | class | `out-of-scope` | `deps: { redis: RedisClient }` with `const redis = new RedisClient(process.env.REDIS_URL)` from `'bun'`; a call is `await use(airlock({ classify: (cause) => new RedisFailed({ cause }) })(() => deps.redis.get(key)))` | Nothing to install on Bun. Upstream's `use(f)` helper is `airlock`. Whether better-effect ships a thin a user-owned redis recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/redis.ts`) is the already-open Q-C25-02 (user-owned: package-or-recipe); working assumption: recipe |
| `layer` | const | `out-of-scope` | `await using stack = new AsyncDisposableStack(); const redis = new RedisClient(url); stack.defer(() => redis.close())`, then pass `{ redis }` in deps | Scope-bound client. A dedicated connection for `BLPOP`/`MULTI` or a subscriber: `const sub = await redis.duplicate()`; bound their number with `semaphore` from `@better-effect/sync` (general pool: Q-C10-02) |
| `layerConfig` | const | `out-of-scope` | `const cfg = unwrap(await run(config(z.object({ REDIS_URL: z.url() }), envSource(process.env)), {})); const redis = new RedisClient(cfg.REDIS_URL)` | Config is read once at the composition root with `@better-effect/config` and a Standard Schema validator; the loader name follows the "Configuration" page (`loadConfig` assumed spelling) |

## You already have this

**Not our product area; write this instead (`out-of-scope`)** (3)

- `BunRedis.BunRedis` → `deps: { redis: RedisClient }` with `const redis = new RedisClient(process.env.REDIS_URL)` from `'bun'`; a call is `await use(airlock({ classify: (cause) => new RedisFailed({ cause }) })(() => deps.redis.get(key)))`
- `BunRedis.layer` → `await using stack = new AsyncDisposableStack(); const redis = new RedisClient(url); stack.defer(() => redis.close())`, then pass `{ redis }` in deps
- `BunRedis.layerConfig` → `const cfg = unwrap(await run(config(z.object({ REDIS_URL: z.url() }), envSource(process.env)), {})); const redis = new RedisClient(cfg.REDIS_URL)`

## Use these instead

`BunRedis`: a service that wraps Bun's Redis client so a second service can wrap the first. `redis.get(key)` remains available to the brave.

- [`ioredis`](https://www.npmjs.com/package/ioredis) (MIT): Redis client for Node, Bun and Deno. Fits because: promise API, one object in `deps`, `duplicate()` for dedicated connections.
- [`redis`](https://www.npmjs.com/package/redis) (MIT): the official node-redis client. Fits because: promise API, RESP3, client-side pooling built in.
- [`@upstash/redis`](https://www.npmjs.com/package/@upstash/redis) (MIT): Redis over HTTP for fetch-only runtimes. Fits because: `fetch`-based, so it runs on Workers; accepts `signal`.

## Notes and gaps

- Same disposition family as C25 `packages/effect/persistence/Redis`: out-of-scope, recipe page "Queues and Redis: bring a client library". No new question; Q-C25-02 covers it.
- `class RedisFailed extends NamedError('RedisFailed')<{ cause: unknown }> {}` is app-defined (R3 mapping style).

---
<!-- file: api/packages/platform/bun/BunRuntime.md -->

# packages/platform/bun/BunRuntime → better-effect

Upstream purpose: The process entry point for Bun: runs one program as the main fiber, interrupts it on termination signals, optionally reports the failure, and picks the exit code through a teardown hook. It is the Node implementation re-exported.

Module disposition: new-in-be → `runMain(op, deps, { exitCode? })` from the proposed the process-main recipe (`airlocks/main.ts`) (proposal from P01/C11, reused; it uses only `node:process`, which Bun implements)

Package fate: see package summary (`packages/platform/bun/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `runMain` | const | `new-in-be` | `import { runMain } from './airlocks/main.ts'` then `runMain(main, deps)`. By hand: `const ac = new AbortController(); process.once('SIGTERM', () => ac.abort()); const r = await run(main, deps, { signal: ac.signal }); process.exitCode = r.kind === 'ok' ? 0 : 1` | Reuses the accepted `runMain` proposal (P01, C11 `Runtime`); not a new proposal. `disableErrorReporting` → the `report` option; `teardown` → `exitCode`/`onShutdown` (names are the open item recorded in P02 `platform/runtime.mdx`). Whether `runMain` is tested and documented for Bun and Deno is Q-C33-01 |

## You already have this

**Proposed better-effect API (existing proposal, reused)** (1)

- `BunRuntime.runMain` → `import { runMain } from './airlocks/main.ts'` then `runMain(main, deps)`. By hand: `const ac = new AbortController(); process.once('SIGTERM', () => ac.abort()); const r = await run(main, deps, { signal: ac.signal }); process.exitCode = r.kind === 'ok' ? 0 : 1`

## Use these instead

- [`close-with-grace`](https://www.npmjs.com/package/close-with-grace) (MIT): optional: graceful shutdown hook if you are not using `runMain`. Fits because: one callback with a deadline, no runtime.

## Notes and gaps

- **Open, Q-C33-01** (new): one `runMain` for Node, Bun and Deno, or Node only? See the row. The package name the process-main recipe (`airlocks/main.ts`) would then be slightly misleading; renaming is part of the same question.
- Telemetry flush at exit stays Q-C24-01.

---
<!-- file: api/packages/platform/bun/BunServices.md -->

# packages/platform/bun/BunServices → better-effect

Upstream purpose: A convenience bundle: a type naming the five core Bun services (process spawner, file system, path, terminal, stdio) and one layer that provides all of them.

Module disposition: not-needed → no bundle: import the runtime modules you use; declare a narrow port in `deps` only for what a test must fake (C-07, DL-03)

Package fate: see package summary (`packages/platform/bun/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `BunServices` | type | `not-needed` | `type Deps = { fs: Pick<typeof import('node:fs/promises'), 'readFile' \| 'writeFile'> }`, listing only what the op uses | A union of five service tags. In better-effect deps are a declared object type; there is nothing to union |
| `layer` | const | `not-needed` | `import * as fs from 'node:fs/promises'` then `await run(main, { fs })` | No layer graph (DL-02 spirit: wiring is a function call). In tests: `fakeDeps<Deps>({ fs: { readFile: async () => 'x' } })` |

## You already have this

**The concept disappears; write this instead (`not-needed`)** (2)

- `BunServices.BunServices` → `type Deps = { fs: Pick<typeof import('node:fs/promises'), 'readFile' | 'writeFile'> }`, listing only what the op uses
- `BunServices.layer` → `import * as fs from 'node:fs/promises'` then `await run(main, { fs })`

## Use these instead

`BunServices.layer`: five services provided at once, so that reading a file can have a dependency graph.

- [`tinyexec`](https://www.npmjs.com/package/tinyexec) (MIT): optional: tiny process runner. Fits because: promise + async-iterable output, takes `signal`.
- [`@clack/prompts`](https://www.npmjs.com/package/@clack/prompts) (MIT): optional: terminal prompts. Fits because: plain async functions, cancel symbol instead of a runtime.

## Notes and gaps

- Each of the five services has its own row set: C09 `FileSystem` (Q-C09-03 for pre-lifted fs ops), C10 `Path`, C11 `Stdio`, C12 `Terminal`, C30 `ChildProcessSpawner`.

---
<!-- file: api/packages/platform/bun/BunSink.md -->

# packages/platform/bun/BunSink → better-effect

Upstream purpose: Re-exports the shared Node module that turns a Node writable stream into upstream's sink type (write chunks, end on completion, map stream errors).

Module disposition: platform → `Writable.toWeb(nodeWritable)` and `readable.pipeTo(writable, { signal })`; Bun's own `Bun.file(path).writer()` for files

Package fate: see package summary (`packages/platform/bun/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `*` (star re-export of `@effect/platform-node-shared/NodeSink`) | star-re-export | `platform` | `await source.pipeTo(Writable.toWeb(createWriteStream(path)), { signal })` (`Writable` from `node:stream`); on Bun also `await Bun.write(path, new Response(source))` | Star re-export of `@effect/platform-node-shared/NodeSink` (its exports are converted with that package; this row covers the re-export). A sink is a `WritableStream`; errors reject `pipeTo` and are lifted with `airlock` |

## You already have this

**The runtime already does this (`platform`)** (1)

- `BunSink.*` → `await source.pipeTo(Writable.toWeb(createWriteStream(path)), { signal })` (`Writable` from `node:stream`); on Bun also `await Bun.write(path, new Response(source))`

## Use these instead

- Nothing to install: the built-ins named above cover it.

## Notes and gaps

- Rule-covered: the single export is a star re-export. The underlying `NodeSink` names belong to `@effect/platform-node-shared`, converted in its own batch.

---
<!-- file: api/packages/platform/bun/BunSocket.md -->

# packages/platform/bun/BunSocket → better-effect

Upstream purpose: Re-exports the shared Node TCP socket module and adds two Bun-specific layers: a WebSocket constructor that passes Bun's extra options (request headers alongside subprotocols), and a ready-made WebSocket-backed socket layer for a URL.

Module disposition: platform → the global `WebSocket` (Bun accepts `{ headers, protocols }` as second argument); `node:net` / `Bun.connect` for TCP (C30 `socket/Socket`)

Package fate: see package summary (`packages/platform/bun/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `*` (star re-export of `@effect/platform-node-shared/NodeSocket`) | star-re-export | `platform` | `const sock = net.connect({ host, port, signal }); const { readable, writable } = Duplex.toWeb(sock)` (`node:net`, `node:stream`); Bun-native: `await Bun.connect({ hostname, port, socket: { data(s, chunk) { … } } })` | Star re-export of `@effect/platform-node-shared/NodeSocket`. Same replacement as C30 `socket/Socket`; held with `resource` so it closes with the op |
| `layerWebSocketConstructor` | const | `not-needed` | `new WebSocket(url, { headers: { authorization: `Bearer ${token}` }, protocols: ['v1'] })` | Bun extension of the standard constructor; with DOM typings loaded the options overload is hidden, so a cast may be needed. No constructor service: if a test must fake it, put `connect: (url: string) => WebSocket` in `deps` R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |
| `layerWebSocket` | const | `platform` | `const ws = new WebSocket(url); await once(ws, 'open', { signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) })` (`once` from `node:events`), then `ws.send(data)` / `ws.addEventListener('message', …)` | Open timeout, subprotocols and headers are constructor arguments and one `AbortSignal`. Messages as an async iterable: `on(ws, 'message', { signal })`. A WebSocket-to-stream bridge in `@better-effect/stream` is the already-open Q-C30-02 |

## You already have this

**The runtime already does this (`platform`)** (3)

- `BunSocket.*` → `const sock = net.connect({ host, port, signal }); const { readable, writable } = Duplex.toWeb(sock)` (`node:net`, `node:stream`); Bun-native: `await Bun.connect({ hostname, port, socket: { data(s, chunk) { … } } })`
- `BunSocket.layerWebSocketConstructor` → `new WebSocket(url, { headers: { authorization: `Bearer ${token}` }, protocols: ['v1'] })`
- `BunSocket.layerWebSocket` → `const ws = new WebSocket(url); await once(ws, 'open', { signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) })` (`once` from `node:events`), then `ws.send(data)` / `ws.addEventListener('message', …)`

## Use these instead

- Nothing to install for the default path: the built-ins named above. Optional:
- [`ws`](https://www.npmjs.com/package/ws) (MIT): only where a WebSocket server is needed on Node. Fits because: plain events, no runtime; Bun has `Bun.serve({ websocket })` built in.
- [`crossws`](https://www.npmjs.com/package/crossws) (MIT): optional: one WebSocket server API across Bun, Node, Deno, Workers. Fits because: hooks are plain async functions.

## Notes and gaps

- No socket service type in better-effect; a connection is a value created inside an op and released with `resource`/`using` (C30).

---
<!-- file: api/packages/platform/bun/BunSocketServer.md -->

# packages/platform/bun/BunSocketServer → better-effect

Upstream purpose: Re-exports the shared Node module that implements upstream's socket-server service over TCP (and WebSocket): listen on an address, run a handler per accepted connection.

Module disposition: platform → `Bun.listen({ hostname, port, socket })` or `net.createServer`, one op per connection inside a `scope` (C30 `socket/SocketServer`)

Package fate: see package summary (`packages/platform/bun/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `*` (star re-export of `@effect/platform-node-shared/NodeSocketServer`) | star-re-export | `platform` | `const server = net.createServer((sock) => group.spawn(handle(sock)))` inside `scope(async (group) => { server.listen(port); await once(server, 'close') }, { onExit: 'abort' })`; Bun-native: `Bun.listen({ hostname, port, socket: { open(s) {}, data(s, chunk) {} } })` | Star re-export of `@effect/platform-node-shared/NodeSocketServer`. `group.spawn` ties each connection handler to the server's scope, so shutdown aborts them (CC structured concurrency). WebSocket server on Bun: `Bun.serve({ fetch, websocket: { message(ws, m) {} } })` |

## You already have this

**The runtime already does this (`platform`)** (1)

- `BunSocketServer.*` → `const server = net.createServer((sock) => group.spawn(handle(sock)))` inside `scope(async (group) => { server.listen(port); await once(server, 'close') }, { onExit: 'abort' })`; Bun-native: `Bun.listen({ hostname, port, socket: { open(s) {}, data(s, chunk) {} } })`

## Use these instead

- Nothing to install for the default path: the built-ins named above. Optional:
- [`crossws`](https://www.npmjs.com/package/crossws) (MIT): optional: portable WebSocket server. Fits because: same handler on Bun, Node, Deno, Workers.

## Notes and gaps

- Rule-covered: the single export is a star re-export.

---
<!-- file: api/packages/platform/bun/BunStdio.md -->

# packages/platform/bun/BunStdio → better-effect

Upstream purpose: Provides the standard-I/O service (arguments, stdin as a stream, stdout and stderr as sinks) for Bun by re-using the Node implementation.

Module disposition: platform → `process.argv`, `process.stdin`, `process.stdout`, `process.stderr` (C11 `Stdio`); Bun-native `Bun.stdin.stream()` / `Bun.stdout`

Package fate: see package summary (`packages/platform/bun/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layer` | const | `platform` | `const input = await text(process.stdin)` (`text` from `node:stream/consumers`); `process.stdout.write(out)`; args: `process.argv.slice(2)`. Bun-native: `await Bun.stdin.text()` | When a test must fake it: `deps: { io: { args: string[]; stdin: ReadableStream<Uint8Array>; stdout: (s: string) => void } }` (C11) |

## You already have this

**The runtime already does this (`platform`)** (1)

- `BunStdio.layer` → `const input = await text(process.stdin)` (`text` from `node:stream/consumers`); `process.stdout.write(out)`; args: `process.argv.slice(2)`. Bun-native: `await Bun.stdin.text()`

## Use these instead

- Nothing to install for the default path: the built-ins named above. Optional:
- [`get-stdin`](https://www.npmjs.com/package/get-stdin) (MIT): optional: read all of stdin as a string. Fits because: one promise, nothing else.

## Notes and gaps

- No gaps: every export has a direct replacement above. Nothing skipped, nothing deferred.

---
<!-- file: api/packages/platform/bun/BunStream.md -->

# packages/platform/bun/BunStream → better-effect

Upstream purpose: Re-exports the shared Node stream conversions and adds a Bun-specific constructor that reads a Web `ReadableStream` using Bun's batched read call (several chunks per read), with an error mapper and a choice between cancelling the reader or only releasing its lock at the end.

Module disposition: platform → a `ReadableStream` is already an `AsyncIterable` on Bun, Node and Deno: `for await (const chunk of stream)`; `@better-effect/stream` operators take it directly

Package fate: see package summary (`packages/platform/bun/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `*` (star re-export of `@effect/platform-node-shared/NodeStream`) | star-re-export | `platform` | `Readable.toWeb(nodeReadable)` / `Readable.fromWeb(webStream)` from `node:stream`; `for await (const chunk of nodeReadable)` needs no conversion at all | Star re-export of `@effect/platform-node-shared/NodeStream`. `@better-effect/stream` accepts `AsyncIterable` and `ReadableStream` (G2), so there is nothing to convert into |
| `fromReadableStream` | const | `platform` | `for await (const chunk of stream.values({ preventCancel: true })) { … }`; with operators: `await collect(map(stream, decode))` from `@better-effect/stream` | `preventCancel: true` is upstream's `releaseLockOnEnd` (release the lock, leave the stream open); the default cancels. `onError` → `airlock({ classify: toMyError })(…)` around the loop (stream error typing: Q-C08-10). Bun's batched `readMany` is a throughput optimisation with no portable equivalent; not reproduced |

## You already have this

**The runtime already does this (`platform`)** (2)

- `BunStream.*` → `Readable.toWeb(nodeReadable)` / `Readable.fromWeb(webStream)` from `node:stream`; `for await (const chunk of nodeReadable)` needs no conversion at all
- `BunStream.fromReadableStream` → `for await (const chunk of stream.values({ preventCancel: true })) { … }`; with operators: `await collect(map(stream, decode))` from `@better-effect/stream`

## Use these instead

- Nothing to install for the default path: the built-ins named above. Optional:
- [`streaming-iterables`](https://www.npmjs.com/package/streaming-iterables) (MIT): optional: extra async-iterable helpers. Fits because: plain functions over `AsyncIterable`, no stream type of its own.

## Notes and gaps

- If profiling shows per-chunk overhead on Bun, batch downstream with `batch(src, { size, maxWait })` from `@better-effect/stream` (N-C08-05) rather than a Bun-only reader.

---
<!-- file: api/packages/platform/bun/BunTerminal.md -->

# packages/platform/bun/BunTerminal → better-effect

Upstream purpose: Provides the terminal service (read a line, read key presses with a quit predicate, write text, report columns) for Bun by re-using the Node implementation.

Module disposition: platform → `node:readline/promises` over `process.stdin` / `process.stdout` (C12 `Terminal`); a prompt library for anything interactive

Package fate: see package summary (`packages/platform/bun/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `make` | const | `platform` | `const rl = createInterface({ input: process.stdin, output: process.stdout }); try { const name = await rl.question('Name? ', { signal }) } finally { rl.close() }` | `createInterface` from `node:readline/promises`. Key presses: `emitKeypressEvents(process.stdin); process.stdin.setRawMode(true)`; the quit predicate is an `if` in the `keypress` listener. Columns: `process.stdout.columns` |
| `layer` | const | `not-needed` | `deps: { ask: (q: string) => Promise<string> }` wired as `{ ask: (q) => rl.question(q) }` when tests need a fake; otherwise call `rl.question` directly | A port only where it buys a test (C-07) R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |

## You already have this

**The runtime already does this (`platform`)** (2)

- `BunTerminal.make` → `const rl = createInterface({ input: process.stdin, output: process.stdout }); try { const name = await rl.question('Name? ', { signal }) } finally { rl.close() }`
- `BunTerminal.layer` → `deps: { ask: (q: string) => Promise<string> }` wired as `{ ask: (q) => rl.question(q) }` when tests need a fake; otherwise call `rl.question` directly

## Use these instead

- Nothing to install for the default path: the built-ins named above. Optional:
- [`@clack/prompts`](https://www.npmjs.com/package/@clack/prompts) (MIT): interactive prompts. Fits because: async functions returning a value or a cancel symbol; map cancel to a typed failure.
- [`@inquirer/prompts`](https://www.npmjs.com/package/@inquirer/prompts) (MIT): interactive prompts, larger set. Fits because: each prompt accepts `{ signal }`, which is the op's signal.

## Notes and gaps

- CLI structure stays the C14 recipe (citty + prompts); Q-C14-01 unchanged.

---
<!-- file: api/packages/platform/bun/BunWorker.md -->

# packages/platform/bun/BunWorker → better-effect

Upstream purpose: The parent-side worker platform for Bun: given a function that creates a Web `Worker` per id, it wires message and error listeners, and on scope close asks the worker to stop, waits for its close event up to a timeout, and terminates it otherwise.

Module disposition: platform → `new Worker(new URL('./worker.ts', import.meta.url))` with `postMessage` / `message` events and `terminate()`, held with `resource` (C30 `workers/Worker`)

Package fate: see package summary (`packages/platform/bun/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layer` | const | `platform` | `const worker = new Worker(new URL('./worker.ts', import.meta.url)); worker.postMessage(job); const [ev] = await once(worker, 'message', { signal })` | The spawner function is just the `new Worker(…)` expression; if tests must fake it, `deps: { spawn: () => Worker }`. Pooling: a library (general pool primitive is Q-C10-02) |
| `layerPlatform` | const | `not-needed` | `worker.postMessage({ kind: 'close' }); await Promise.race([once(worker, 'close'), sleep(5_000)]); worker.terminate()` in the release of `resource` | Graceful stop with a deadline, then terminate. An `error` event becomes an app-declared `NamedError` failure with a `phase` field (C30 `WorkerError`); the `close` event on workers is a Bun/Node feature R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |

## You already have this

**The runtime already does this (`platform`)** (2)

- `BunWorker.layer` → `const worker = new Worker(new URL('./worker.ts', import.meta.url)); worker.postMessage(job); const [ev] = await once(worker, 'message', { signal })`
- `BunWorker.layerPlatform` → `worker.postMessage({ kind: 'close' }); await Promise.race([once(worker, 'close'), sleep(5_000)]); worker.terminate()` in the release of `resource`

## Use these instead

- Nothing to install for the default path: the built-ins named above. Optional:
- [`tinypool`](https://www.npmjs.com/package/tinypool) (MIT): worker pool for CPU-bound work. Fits because: promise per task, `signal` to cancel, no protocol to write.
- [`piscina`](https://www.npmjs.com/package/piscina) (MIT): worker pool with queueing and limits. Fits because: promise API with `AbortSignal`.
- [`comlink`](https://www.npmjs.com/package/comlink) (Apache-2.0): call worker functions as if local. Fits because: tiny RPC over `postMessage`; lift calls with `airlock`.

## Notes and gaps

- Follows C30 `packages/effect/workers/Worker`; no new API.

---
<!-- file: api/packages/platform/bun/BunWorkerRunner.md -->

# packages/platform/bun/BunWorkerRunner → better-effect

Upstream purpose: The worker-side counterpart for Bun: checks it is running inside a worker, announces readiness to the parent, runs a handler for each request message as tracked background work, logs unexpected handler failures, replies with optional transferables, and stops when the parent sends the close message.

Module disposition: platform → `self.onmessage` in the worker file calling `run(op, deps)` per message and `postMessage` for the reply (C30 `workers/WorkerRunner`)

Package fate: see package summary (`packages/platform/bun/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layer` | const | `not-needed` | `self.onmessage = async (e) => { const r = await run(handle(e.data), deps); self.postMessage(r, r.kind === 'ok' ? transferOf(r.value) : []) }` | `transferOf` is your own function returning the transfer list. Unexpected throws are defects and surface as the worker's `error` event in the parent (DL-27). Many concurrent messages: wrap in `scope` and `group.spawn` each R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |

## You already have this

**The runtime already does this (`platform`)** (1)

- `BunWorkerRunner.layer` → `self.onmessage = async (e) => { const r = await run(handle(e.data), deps); self.postMessage(r, r.kind === 'ok' ? transferOf(r.value) : []) }`

## Use these instead

- Nothing to install for the default path: the built-ins named above. Optional:
- [`comlink`](https://www.npmjs.com/package/comlink) (Apache-2.0): expose an object of async functions from the worker. Fits because: `expose(api)` in the worker, `wrap<Api>(worker)` in the parent.
- [`@orpc/server`](https://www.npmjs.com/package/@orpc/server) (MIT): typed, schema-validated worker calls. Fits because: the `MessagePort` recipe gives contract-first calls over `postMessage` (C27 direction: the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)).

## Notes and gaps

- `@orpc/server` version is taken from the C30 ledger pick and re-verified here.

---
<!-- file: api/packages/platform/bun/index.md -->

# packages/platform/bun/index → better-effect

Upstream purpose: Barrel of `@effect/platform-bun`: one namespace per module, covering Bun implementations of upstream's platform services (file system, path, stdio, terminal, child processes, workers, sockets, DNS, crypto, HTTP client and server, multipart, Redis, cluster transports) plus the process entry point.

Module disposition: not-needed → no package: Bun's `node:` built-ins, Web APIs and `Bun.*` globals called directly from op bodies; `runMain` from the process-main recipe (`airlocks/main.ts`)

Package fate: not needed. There is no the process-main recipe (`airlocks/main.ts`) and no `@better-effect/platform-*`: Bun implements the `node:` built-ins and the Web platform, so the same op code runs unchanged (C-02, C-03, DL-03). The one surviving export is `runMain`, which is the already-proposed `runMain` in the process-main recipe (`airlocks/main.ts`) (P01, C11). Stated once in `packages/platform/bun/index` (this batch); the first half of the package (C32) follows the same fate

## Exports (25)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `BunAddressResolver` | namespace-re-export | `platform` | `await Bun.connect({ hostname, port, socket })` resolves names itself; the list: `await lookup(host, { all: true })` from `node:dns/promises` | Module converted in C32; C23 `net/AddressResolver` |
| `BunChildProcessSpawner` | namespace-re-export | `platform` | `const p = Bun.spawn(['git', 'status'], { signal }); const out = await new Response(p.stdout).text()`; portable: `spawn` from `node:child_process` | Module converted in C32; C30 `process/ChildProcessSpawner`. Kill-with-deadline helper: Q-C30-01 |
| `BunClusterHttp` | namespace-re-export | `out-of-scope` | `export default { fetch: app.fetch }` (one HTTP endpoint for the durable platform to call); node-to-node transport is the platform's business | Module converted in C32; cluster is out of scope (C15 `HttpRunner`, DL-05) |
| `BunClusterSocket` | namespace-re-export | `out-of-scope` | nothing to write: the durable platform's SDK owns its transport (`new Client({ connection })` for Temporal, `restate.connect({ url })`) | Module converted in C32; C16 `SocketRunner` |
| `BunCrypto` | namespace-re-export | `platform` | `await crypto.subtle.digest('SHA-256', data)`, `crypto.getRandomValues(new Uint8Array(16))`; Bun-native `Bun.password.hash(pw)` | Module converted in C32; C17 "Cryptography: use the platform" |
| `BunDatagramSocket` | namespace-re-export | `platform` | `const sock = await Bun.udpSocket({ port: 41234, socket: { data(s, buf, port, addr) { … } } })`; portable: `createSocket('udp4')` from `node:dgram` | Module converted in C32; C30 `socket/DatagramSocket` |
| `BunDns` | namespace-re-export | `platform` | `await resolve4('example.com')` from `node:dns/promises`; Bun-native `await Bun.dns.lookup(host)` | Module converted in C32; C23 `net/Dns` |
| `BunFileSystem` | namespace-re-export | `platform` | `await Bun.file(path).text()` / `await Bun.write(path, data)`; portable: `readFile(path, { signal })` from `node:fs/promises` | Module converted in C32; C09 `FileSystem` (pre-lifted fs ops: Q-C09-03) |
| `BunHttpClient` | namespace-re-export | `platform` | `const res = await fetch(url, { signal })` | Module converted in C32; C22 (fetch lift helper: Q-C22-01) |
| `BunHttpPlatform` | namespace-re-export | `platform` | `return new Response(Bun.file(path))` (Bun sets length and streams the file) | Module converted in C32; C22 file responses |
| `BunHttpServer` | namespace-re-export | `out-of-scope` | `const app = new Hono(); app.get('/users/:id', (c) => respond(c, getUser(c.req.param('id')))); export default app` with the Hono recipe (`airlocks/hono.ts`); bare: `Bun.serve({ fetch })` | Module converted in C32; C22 fate (http → platform fetch + recipes). `respond` stands for the recipe's op-to-response helper, whose exact name is Q-C22-04; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `BunHttpServerRequest` | namespace-re-export | `platform` | the Web `Request` that `Bun.serve` passes to `fetch(req, server)`; client address: `server.requestIP(req)` | Module converted in C32 |
| `BunMultipart` | namespace-re-export | `platform` | `const form = await request.formData()` | See `BunMultipart` in this batch |
| `BunPath` | namespace-re-export | `platform` | `import * as path from 'node:path'` | See `BunPath` |
| `BunRedis` | namespace-re-export | `out-of-scope` | `const redis = new RedisClient(url)` from `'bun'`, passed in `deps` | See `BunRedis`; Q-C25-02 |
| `BunRuntime` | namespace-re-export | `new-in-be` | `runMain(main, deps)` from the process-main recipe (`airlocks/main.ts`) (existing proposal, reused) | See `BunRuntime`; Q-C33-01 |
| `BunServices` | namespace-re-export | `not-needed` | import what you use; `deps` lists only what tests fake | See `BunServices` |
| `BunSink` | namespace-re-export | `platform` | `await source.pipeTo(Writable.toWeb(nodeWritable), { signal })` | See `BunSink` |
| `BunSocket` | namespace-re-export | `platform` | `new WebSocket(url, { headers })`; TCP: `net.connect({ host, port, signal })` | See `BunSocket` |
| `BunSocketServer` | namespace-re-export | `platform` | `Bun.listen({ hostname, port, socket })` or `net.createServer(onConn)` | See `BunSocketServer` |
| `BunStdio` | namespace-re-export | `platform` | `process.argv`, `process.stdin`, `process.stdout` | See `BunStdio` |
| `BunStream` | namespace-re-export | `platform` | `for await (const chunk of readableStream)` | See `BunStream` |
| `BunTerminal` | namespace-re-export | `platform` | `createInterface({ input: process.stdin, output: process.stdout })` from `node:readline/promises` | See `BunTerminal` |
| `BunWorker` | namespace-re-export | `platform` | `new Worker(new URL('./worker.ts', import.meta.url))` | See `BunWorker` |
| `BunWorkerRunner` | namespace-re-export | `platform` | `self.onmessage = async (e) => self.postMessage(await run(handle(e.data), deps))` | See `BunWorkerRunner` |

## You already have this

**Proposed better-effect API (existing proposal, reused)** (1)

- `BunRuntime` → `runMain(main, deps)` from the process-main recipe (`airlocks/main.ts`) (existing proposal, reused)

**The runtime already does this (`platform`)** (19)

- `BunAddressResolver` → `await Bun.connect({ hostname, port, socket })` resolves names itself; the list: `await lookup(host, { all: true })` from `node:dns/promises`
- `BunChildProcessSpawner` → `const p = Bun.spawn(['git', 'status'], { signal }); const out = await new Response(p.stdout).text()`; portable: `spawn` from `node:child_process`
- `BunCrypto` → `await crypto.subtle.digest('SHA-256', data)`, `crypto.getRandomValues(new Uint8Array(16))`; Bun-native `Bun.password.hash(pw)`
- `BunDatagramSocket` → `const sock = await Bun.udpSocket({ port: 41234, socket: { data(s, buf, port, addr) { … } } })`; portable: `createSocket('udp4')` from `node:dgram`
- `BunDns` → `await resolve4('example.com')` from `node:dns/promises`; Bun-native `await Bun.dns.lookup(host)`
- `BunFileSystem` → `await Bun.file(path).text()` / `await Bun.write(path, data)`; portable: `readFile(path, { signal })` from `node:fs/promises`
- `BunHttpClient` → `const res = await fetch(url, { signal })`
- `BunHttpPlatform` → `return new Response(Bun.file(path))` (Bun sets length and streams the file)
- `BunHttpServerRequest` → the Web `Request` that `Bun.serve` passes to `fetch(req, server)`; client address: `server.requestIP(req)`
- `BunMultipart` → `const form = await request.formData()`
- `BunPath` → `import * as path from 'node:path'`
- `BunSink` → `await source.pipeTo(Writable.toWeb(nodeWritable), { signal })`
- `BunSocket` → `new WebSocket(url, { headers })`; TCP: `net.connect({ host, port, signal })`
- `BunSocketServer` → `Bun.listen({ hostname, port, socket })` or `net.createServer(onConn)`
- `BunStdio` → `process.argv`, `process.stdin`, `process.stdout`
- `BunStream` → `for await (const chunk of readableStream)`
- `BunTerminal` → `createInterface({ input: process.stdin, output: process.stdout })` from `node:readline/promises`
- `BunWorker` → `new Worker(new URL('./worker.ts', import.meta.url))`
- `BunWorkerRunner` → `self.onmessage = async (e) => self.postMessage(await run(handle(e.data), deps))`

**A recipe (user-owned airlock) over a library (`out-of-scope`, recipe (Q-P3-18))** (1)

- `BunHttpServer` → `const app = new Hono(); app.get('/users/:id', (c) => respond(c, getUser(c.req.param('id')))); export default app` with the Hono recipe (`airlocks/hono.ts`); bare: `Bun.serve({ fetch })`

**The concept disappears; write this instead (`not-needed`)** (1)

- `BunServices` → import what you use; `deps` lists only what tests fake

**Not our product area; write this instead (`out-of-scope`)** (3)

- `BunClusterHttp` → `export default { fetch: app.fetch }` (one HTTP endpoint for the durable platform to call); node-to-node transport is the platform's business
- `BunClusterSocket` → nothing to write: the durable platform's SDK owns its transport (`new Client({ connection })` for Temporal, `restate.connect({ url })`)
- `BunRedis` → `const redis = new RedisClient(url)` from `'bun'`, passed in `deps`

## Use these instead

`@effect/platform-bun`: twenty-five namespaces whose job is to introduce Bun to an abstraction of Bun. Bun was already in the room.

- [`hono`](https://www.npmjs.com/package/hono) (MIT): HTTP routing on `Bun.serve`. Fits because: `export default app` is a fetch handler; the Hono recipe (`airlocks/hono.ts`) runs ops in handlers (G2).
- [`tinyexec`](https://www.npmjs.com/package/tinyexec) (MIT): run child processes. Fits because: promise + line iteration, takes `signal`; `Bun.spawn` / `Bun.$` need no install.
- [`ioredis`](https://www.npmjs.com/package/ioredis) (MIT): Redis when not using Bun's built-in client. Fits because: promise API, one object in `deps`.

## Notes and gaps

- **Package fate (stated here for the whole package, C32 references it):** `@effect/platform-bun` is not needed. No the process-main recipe (`airlocks/main.ts`). Consistent with P01–P03 (`@effect/platform-node`, `-bun`, `-browser` not needed; only `runMain` survives in the proposed the process-main recipe (`airlocks/main.ts`)).
- Docs: the package becomes a platform-note section "Bun (upstream: `@effect/platform-bun`)" in "Files, paths and terminals: use the runtime", showing the table above.
- HTTP server on Bun is the only `recipe` row: the Hono recipe (`airlocks/hono.ts`) (G2) over `Bun.serve`.

---
<!-- file: api/packages/platform/cloudflare/AlchemyCloudflareCluster.md -->

# packages/platform/cloudflare/AlchemyCloudflareCluster → better-effect

Upstream purpose: An alternative deployment path for the Cloudflare cluster through an infrastructure-as-code framework: inside that framework's Worker definition it registers the four cluster Durable Object classes (bindings, exports and SQLite migrations), builds the cluster layer plus the user's handler layer once per isolate, and returns a handle used to wrap request handlers and to wake singletons from cron triggers.

Module disposition: out-of-scope → Wrangler configuration (`durable_objects.bindings`, `migrations`, `triggers.crons`) plus an ordinary Worker entry module; deps built once per isolate with `lazy` from `@better-effect/wire` (RT-04)

Package fate: see package summary (`packages/platform/cloudflare/index`): out of scope; Cloudflare's own primitives are the durable platform

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ClusterServices` | type | `out-of-scope` | `interface Env { COUNTER: DurableObjectNamespace<Counter>; JOBS: Queue<Job>; ORDER_WF: Workflow }` (generated by `wrangler types`) | Upstream: the union of the three cluster services the handle provides. Here the "services" are bindings on `env`, typed by one interface |
| `Cluster` | re-export | `out-of-scope` | `export default { fetch: (req, env, ctx) => app.fetch(req, env, ctx), scheduled: (c, env, ctx) => ctx.waitUntil(run(nightly, getDeps(env))) } satisfies ExportedHandler<Env>` | Re-exported type of the handle (`provide(handler)`, `wake(name)`). `provide` is "get deps, call the handler"; `wake` is the `scheduled` handler |
| `MakeOptions` | interface | `out-of-scope` | `"durable_objects": { "bindings": [{ "name": "COUNTER", "class_name": "Counter" }] }, "migrations": [{ "tag": "v1", "new_sqlite_classes": ["Counter"] }]` in `wrangler.jsonc` | Entities, user layer, heartbeat interval and data-location jurisdiction. Jurisdiction is `env.COUNTER.jurisdiction('eu')` at the call site |
| `make` | const | `out-of-scope` | `let cached: Deps \| undefined; const getDeps = (env: Env) => (cached ??= wire(env))` at module scope, then handlers call `getDeps(env)`; async wiring: `lazy(() => wire(env))` from `@better-effect/wire` | Per-isolate composition root (RT-04, N-C09-05). The framework upstream integrates with here is itself built on Effect, so it is never a recommendation (ST-46); Wrangler is |

## You already have this

**Not our product area; write this instead (`out-of-scope`)** (4)

- `AlchemyCloudflareCluster.ClusterServices` → `interface Env { COUNTER: DurableObjectNamespace<Counter>; JOBS: Queue<Job>; ORDER_WF: Workflow }` (generated by `wrangler types`)
- `AlchemyCloudflareCluster.Cluster` → `export default { fetch: (req, env, ctx) => app.fetch(req, env, ctx), scheduled: (c, env, ctx) => ctx.waitUntil(run(nightly, getDeps(env))) } satisfies ExportedHandler<Env>`
- `AlchemyCloudflareCluster.MakeOptions` → `"durable_objects": { "bindings": [{ "name": "COUNTER", "class_name": "Counter" }] }, "migrations": [{ "tag": "v1", "new_sqlite_classes": ["Counter"] }]` in `wrangler.jsonc`
- `AlchemyCloudflareCluster.make` → `let cached: Deps | undefined; const getDeps = (env: Env) => (cached ??= wire(env))` at module scope, then handlers call `getDeps(env)`; async wiring: `lazy(() => wire(env))` from `@better-effect/wire`

## Use these instead

`AlchemyCloudflareCluster`: infrastructure as effects, so that your deploy step can also have a dependency-injection graph. A JSON file was the alternative.

- [`wrangler`](https://www.npmjs.com/package/wrangler) (MIT OR Apache-2.0): declare bindings, migrations and cron triggers; deploy. Fits because: declarative config next to the code, nothing imported at runtime.
- [`@pulumi/cloudflare`](https://www.npmjs.com/package/@pulumi/cloudflare) (Apache-2.0): infrastructure as code in TypeScript when Wrangler config is not enough. Fits because: ordinary async TypeScript program, separate from application code.
- [`@cloudflare/vitest-plugin`](https://www.npmjs.com/package/@cloudflare/vitest-plugin) (MIT): run tests inside the Workers runtime with real bindings. Fits because: works with `@better-effect/test` fakes for everything that is not a binding.

## Notes and gaps

- This module is not re-exported from the package index upstream (optional peer dependency). It is still listed and converted.
- Clean room: the infrastructure framework is named only as the upstream integration target. It is not recommended, by rule (ST-46).

---
<!-- file: api/packages/platform/cloudflare/CloudflareCluster.md -->

# packages/platform/cloudflare/CloudflareCluster → better-effect

Upstream purpose: The cluster runtime for Workers: a sharding implementation in which every entity instance is one Durable Object addressed by a name that encodes entity type and id, with messages sent over same-Worker bindings, plus the workflow engine and persisted queue layers. Also defines the name codec, the naming rule for cron seed singletons, the binding options, and a tag for the SQL client that is only available inside an entity object.

Module disposition: out-of-scope → Durable Objects used directly: one class per entity type, `env.NS.getByName(id)` to address an instance, typed RPC methods to call it; each method body runs an `Op` (C15 `Entity`, C16 `Sharding`). Helper in the Workers recipe (`airlocks/workers.ts`): Q-C15-01

Package fate: see package summary (`packages/platform/cloudflare/index`): out of scope; Cloudflare's own primitives are the durable platform

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ClusterName` | interface | `out-of-scope` | `const stub = env.COUNTER.getByName(userId)`: the namespace is the type, the name is the id | A `{ type, id }` pair packed into one object name. With one namespace binding per entity type there is nothing to pack |
| `encodeName` | const | `out-of-scope` | `env.ROOMS.getByName(`${tenant}:${roomId}`)` when one namespace hosts several kinds | A template string; choose a separator that cannot occur in ids |
| `decodeName` | const | `out-of-scope` | `const [tenant, roomId] = this.ctx.id.name!.split(':')` inside the object | Returns `undefined` upstream for malformed names; validate with `decode(z.tuple([z.string(), z.string()]))(parts)` if the name is untrusted |
| `clusterCronSingletonName` | const | `out-of-scope` | `"triggers": { "crons": ["30 * * * *"] }` in `wrangler.jsonc` and `async scheduled(c, env, ctx) { if (c.cron === '30 * * * *') ctx.waitUntil(run(nightlyReport, getDeps(env))) }` | Upstream needs a cron trigger to wake a seed singleton that then schedules the cluster cron. A Cron Trigger already is the cron (C15 `ClusterCron`) |
| `LayerOptions` | interface | `out-of-scope` | `interface Env { COUNTER: DurableObjectNamespace<Counter> }` | Four namespace bindings (entity, workflow, queue, singleton), entity list, heartbeat. Bindings are declared in `wrangler.jsonc` and typed by `Env` |
| `layer` | const | `out-of-scope` | `export class Counter extends DurableObject<Env> { async add(n: number) { return unwrap(await run(add(n), depsFor(this.ctx, this.env))) } }`; caller: `await env.COUNTER.getByName(id).add(1)` | Provides sharding + workflow engine + persisted queue. No counterpart: the class and its stub are the whole "cluster". `depsFor` is your own two-line function; whether the Workers recipe (`airlocks/workers.ts`) ships it is Q-C15-01 |
| `DurableObjectSqlClient` | class | `platform` | `const rows = this.ctx.storage.sql.exec<{ n: number }>('select n from counter where id = ?', id).toArray()`; typed: `const db = drizzle(this.ctx.storage)` from `drizzle-orm/durable-sqlite`, passed as `deps.db` | Upstream: a service tag for the object-local SQL client, with a variant that crashes when used outside an entity object. Here the db is a `deps` field, so "not available here" is a compile error, not a runtime crash (C29: `deps: { db }`) |

## You already have this

**The runtime already does this (`platform`)** (1)

- `CloudflareCluster.DurableObjectSqlClient` → `const rows = this.ctx.storage.sql.exec<{ n: number }>('select n from counter where id = ?', id).toArray()`; typed: `const db = drizzle(this.ctx.storage)` from `drizzle-orm/durable-sqlite`, passed as `deps.db`

**Not our product area; write this instead (`out-of-scope`)** (6)

- `CloudflareCluster.ClusterName` → `const stub = env.COUNTER.getByName(userId)`: the namespace is the type, the name is the id
- `CloudflareCluster.encodeName` → `env.ROOMS.getByName(`${tenant}:${roomId}`)` when one namespace hosts several kinds
- `CloudflareCluster.decodeName` → `const [tenant, roomId] = this.ctx.id.name!.split(':')` inside the object
- `CloudflareCluster.clusterCronSingletonName` → `"triggers": { "crons": ["30 * * * *"] }` in `wrangler.jsonc` and `async scheduled(c, env, ctx) { if (c.cron === '30 * * * *') ctx.waitUntil(run(nightlyReport, getDeps(env))) }`
- `CloudflareCluster.LayerOptions` → `interface Env { COUNTER: DurableObjectNamespace<Counter> }`
- `CloudflareCluster.layer` → `export class Counter extends DurableObject<Env> { async add(n: number) { return unwrap(await run(add(n), depsFor(this.ctx, this.env))) } }`; caller: `await env.COUNTER.getByName(id).add(1)`

## Use these instead

`CloudflareCluster`: a sharding layer on a platform whose entire product is that you do not need a sharding layer.

- [`wrangler`](https://www.npmjs.com/package/wrangler) (MIT OR Apache-2.0): Workers CLI: bindings, Durable Object migrations, local dev, deploy. Fits because: plain config file (`wrangler.jsonc`), no framework in your code.
- [`@cloudflare/workers-types`](https://www.npmjs.com/package/@cloudflare/workers-types) (MIT OR Apache-2.0): types for `DurableObject`, bindings, `ExecutionContext`. Fits because: types only; your classes stay plain TypeScript.
- [`drizzle-orm`](https://www.npmjs.com/package/drizzle-orm) (Apache-2.0): typed SQL over a Durable Object's SQLite storage (`drizzle-orm/durable-sqlite`). Fits because: the SQL recipe (`airlocks/sql.ts`) is in G2; the db is a plain value in `deps` (C29).

## Notes and gaps

- **Open, Q-C15-01** (existing, not re-asked): does the Workers recipe (`airlocks/workers.ts`) include a Durable Object helper (deps from `ctx`/`env`, `alarm()` running an `Op`, abort on eviction)? This package is the strongest upstream evidence for demand; sub-points it raises: (a) per-isolate init inside `ctx.blockConcurrencyWhile` (see `CloudflareDurableObjects.setInitializer`), (b) object-local `db` in deps.
- Typed failures across the stub boundary: Durable Object RPC rethrows exceptions, so return the `Result` (`run`; check `r.kind`) when the caller must branch on `name`; schema-backed `NamedError` for cross-process errors is Q-C11-09.

---
<!-- file: api/packages/platform/cloudflare/CloudflareDurableObjectPrograms.md -->

# packages/platform/cloudflare/CloudflareDurableObjectPrograms → better-effect

Upstream purpose: The logic of the four cluster Durable Objects (entity, workflow, durable queue, singleton) as effect-valued handler objects built from a minimal view of the object state, for frameworks that create the native Durable Object classes themselves. Defines the handler shapes and the small data types on their wire: delivery options, invoke results, workflow run options and wake mode, queue items, singleton wake results.

Module disposition: out-of-scope → Cloudflare's own primitives: a `DurableObject` class per entity, `WorkflowEntrypoint` for workflows, Queues for durable queues, Cron Triggers (or an alarm) for singletons; every handler body runs an `Op` with `run`

Package fate: see package summary (`packages/platform/cloudflare/index`): out of scope; Cloudflare's own primitives are the durable platform

## Exports (15)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `DurableObjectProgramState` | interface | `platform` | `this.ctx` (a `DurableObjectState`): `this.ctx.id.name`, `this.ctx.storage`, `this.ctx.waitUntil(p)` | Upstream's structural subset of the object state (id, storage, exports, waitUntil). Use the real type from `@cloudflare/workers-types` |
| `EntityDeliveryOptions` | interface | `out-of-scope` | `await this.ctx.storage.setAlarm(deliverAt)` for delayed delivery; dedupe: `this.ctx.storage.sql.exec('insert into inbox(key, body) values (?, ?) on conflict do nothing', key, body)` | Deliver-at time, primary key for deduplication, reply-to address. Each is one line against the object's storage |
| `EntityInvokeResult` | type | `out-of-scope` | `const total = await env.COUNTER.getByName(id).add(1)`: the RPC return value is the reply | Upstream returns a request id plus encoded replies to acknowledge later. Durable Object RPC returns the typed value directly |
| `ClusterEntityProgram` | type | `out-of-scope` | `class Counter extends DurableObject<Env> { async add(n: number): Promise<number> { … } async alarm(): Promise<void> { … } }` | Handler shape: alarm, hold, invoke, acknowledge, interrupt, reset, deliverReply. Your public methods are the protocol |
| `makeClusterEntityProgram` | const | `out-of-scope` | `async add(n: number) { return unwrap(await run(add(n), { db: drizzle(this.ctx.storage), now: Date.now })) }` inside the class | Builds the entity handlers for one activation. The Durable Object's input gate already serialises calls, which is what the upstream mailbox provides. Helper: Q-C15-01 |
| `ClusterWorkflowRunOptions` | interface | `out-of-scope` | `const instance = await env.ORDER_WF.create({ id: orderId, params: { orderId } })` | `discard` (do not wait for the result) and parent link. `create` returns immediately; poll with `await instance.status()` |
| `ClusterWorkflowWakeMode` | type | `not-needed` | `await instance.resume()` when you paused it yourself; otherwise nothing | "explicit" vs "automatic" resume is engine bookkeeping. The platform wakes sleeping instances itself |
| `ClusterWorkflowProgram` | type | `out-of-scope` | `export class OrderWorkflow extends WorkflowEntrypoint<Env, Params> { async run(event: WorkflowEvent<Params>, step: WorkflowStep) { … } }` | Handler shape: run, poll, resume, interrupt, deferredDone, scheduleClock, alarm. The platform owns all of them |
| `makeClusterWorkflowProgram` | const | `out-of-scope` | `const charge = await step.do('charge', async () => unwrap(await run(chargeCard(event.payload), deps))); await step.sleep('cool-off', '7 days')` | Each step body is an op run to completion; the step's recorded result replaces upstream's activity journal (C31). Durable signal: `await step.waitForEvent('approved', { type: 'approval', timeout: '1 day' })`. Wrapper question: Q-C31-01 |
| `DurableQueueItem` | interface | `platform` | `msg.id`, `msg.body`, `msg.attempts` on a `Message<Job>` from the Queues consumer batch | Same three fields (id, element, attempts) |
| `ClusterDurableQueueProgram` | type | `out-of-scope` | `await env.JOBS.send(job, { delaySeconds: 30 })`; consumer: `msg.ack()` / `msg.retry({ delaySeconds: 60 })` | Handler shape: offer, take, cancelTake, complete, fail, release, extend, alarm. Leases and visibility timeouts are the queue's job; max retries and dead-letter queue are `wrangler.jsonc` settings |
| `makeClusterDurableQueueProgram` | const | `out-of-scope` | `async queue(batch: MessageBatch<Job>, env: Env) { for (const msg of batch.messages) { const r = await run(handle(msg.body), getDeps(env)); r.kind === 'ok' ? msg.ack() : msg.retry() } }` | Typed failure → `retry()` or `ack()` by `name` if some failures are terminal; defects reject and the batch is retried (C25 `PersistedQueue`) |
| `ClusterSingletonProgram` | type | `out-of-scope` | `async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) { ctx.waitUntil(run(maintenance, getDeps(env))) }` | Handler shape: wake, alarm. One Cron Trigger invocation per tick is the singleton (C16 `Singleton`) |
| `SingletonWakeResult` | type | `core` | `const r = await run(settle(maintenance), deps)` gives `{ kind: 'ok' \| 'failure' \| 'defect' \| 'aborted' }` | Success or failure-with-message, returned rather than thrown so a transport error is distinguishable from a failed run. That distinction is exactly `settle(op)` (convention: data unions use `kind`) |
| `makeClusterSingletonProgram` | const | `out-of-scope` | self-rescheduling job in one object: `async alarm() { unwrap(await run(maintenance, deps)); await this.ctx.storage.setAlarm(Date.now() + 3_600_000) }` | Upstream adds a watchdog alarm that re-arms a wake interrupted by isolate loss. Alarms are retried by the platform on failure, which covers that case |

## You already have this

**In `@better-effect/core`** (1)

- `CloudflareDurableObjectPrograms.SingletonWakeResult` → `const r = await run(settle(maintenance), deps)` gives `{ kind: 'ok' | 'failure' | 'defect' | 'aborted' }`

**The runtime already does this (`platform`)** (2)

- `CloudflareDurableObjectPrograms.DurableObjectProgramState` → `this.ctx` (a `DurableObjectState`): `this.ctx.id.name`, `this.ctx.storage`, `this.ctx.waitUntil(p)`
- `CloudflareDurableObjectPrograms.DurableQueueItem` → `msg.id`, `msg.body`, `msg.attempts` on a `Message<Job>` from the Queues consumer batch

**The concept disappears; write this instead (`not-needed`)** (1)

- `CloudflareDurableObjectPrograms.ClusterWorkflowWakeMode` → `await instance.resume()` when you paused it yourself; otherwise nothing

**Not our product area; write this instead (`out-of-scope`)** (11)

- `CloudflareDurableObjectPrograms.EntityDeliveryOptions` → `await this.ctx.storage.setAlarm(deliverAt)` for delayed delivery; dedupe: `this.ctx.storage.sql.exec('insert into inbox(key, body) values (?, ?) on conflict do nothing', key, body)`
- `CloudflareDurableObjectPrograms.EntityInvokeResult` → `const total = await env.COUNTER.getByName(id).add(1)`: the RPC return value is the reply
- `CloudflareDurableObjectPrograms.ClusterEntityProgram` → `class Counter extends DurableObject<Env> { async add(n: number): Promise<number> { … } async alarm(): Promise<void> { … } }`
- `CloudflareDurableObjectPrograms.makeClusterEntityProgram` → `async add(n: number) { return unwrap(await run(add(n), { db: drizzle(this.ctx.storage), now: Date.now })) }` inside the class
- `CloudflareDurableObjectPrograms.ClusterWorkflowRunOptions` → `const instance = await env.ORDER_WF.create({ id: orderId, params: { orderId } })`
- `CloudflareDurableObjectPrograms.ClusterWorkflowProgram` → `export class OrderWorkflow extends WorkflowEntrypoint<Env, Params> { async run(event: WorkflowEvent<Params>, step: WorkflowStep) { … } }`
- `CloudflareDurableObjectPrograms.makeClusterWorkflowProgram` → `const charge = await step.do('charge', async () => unwrap(await run(chargeCard(event.payload), deps))); await step.sleep('cool-off', '7 days')`
- `CloudflareDurableObjectPrograms.ClusterDurableQueueProgram` → `await env.JOBS.send(job, { delaySeconds: 30 })`; consumer: `msg.ack()` / `msg.retry({ delaySeconds: 60 })`
- `CloudflareDurableObjectPrograms.makeClusterDurableQueueProgram` → `async queue(batch: MessageBatch<Job>, env: Env) { for (const msg of batch.messages) { const r = await run(handle(msg.body), getDeps(env)); r.kind === 'ok' ? msg.ack() : msg.retry() } }`
- `CloudflareDurableObjectPrograms.ClusterSingletonProgram` → `async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) { ctx.waitUntil(run(maintenance, getDeps(env))) }`
- `CloudflareDurableObjectPrograms.makeClusterSingletonProgram` → self-rescheduling job in one object: `async alarm() { unwrap(await run(maintenance, deps)); await this.ctx.storage.setAlarm(Date.now() + 3_600_000) }`

## Use these instead

`CloudflareDurableObjectPrograms`: four programs that re-implement actors, workflows, queues and cron on top of the vendor that sells actors, workflows, queues and cron.

- [`wrangler`](https://www.npmjs.com/package/wrangler) (MIT OR Apache-2.0): Workers CLI: bindings, Durable Object migrations, local dev, deploy. Fits because: plain config file (`wrangler.jsonc`), no framework in your code.
- [`@cloudflare/workers-types`](https://www.npmjs.com/package/@cloudflare/workers-types) (MIT OR Apache-2.0): types for `DurableObject`, bindings, `ExecutionContext`. Fits because: types only; your classes stay plain TypeScript.
- [`hono`](https://www.npmjs.com/package/hono) (MIT): routing for the Worker's `fetch` handler in front of the objects. Fits because: fetch-native; the Hono recipe (`airlocks/hono.ts`) and the Workers recipe (`airlocks/workers.ts`) are in G2.

## Notes and gaps

- The four "programs" map one-to-one onto four Cloudflare products. Nothing is deferred: each row shows the line you write.
- Queue consumer and workflow step both run ops with the platform as the retry authority. Do not also wrap them in `retry` from `@better-effect/schedule` unless you want in-step retries multiplied by platform retries (attempt visibility: Q-C31-02).

---
<!-- file: api/packages/platform/cloudflare/CloudflareDurableObjects.md -->

# packages/platform/cloudflare/CloudflareDurableObjects → better-effect

Upstream purpose: The four ready-made Durable Object classes of the Cloudflare cluster (entity, workflow, durable queue, singleton), which a Worker re-exports and binds, and a registration function for the application initializer they all wait on: it runs once per isolate, is retried by the next caller after a failure, and is taken over by a waiter when a build has been pending for too long.

Module disposition: out-of-scope → your own `DurableObject` / `WorkflowEntrypoint` classes and Queue / Cron handlers; per-isolate initialisation with `lazy` from `@better-effect/wire` (RT-04, N-C09-05)

Package fate: see package summary (`packages/platform/cloudflare/index`): out of scope; Cloudflare's own primitives are the durable platform

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Initializer` | type | `package` | `const wire = async (env: Env): Promise<Deps> => ({ db: createDb(env.DB), kv: env.CACHE })` | A function from `env` to the built application. In better-effect that is the wire function of `@better-effect/wire`; its type is just `(env: Env) => Promise<Deps>` |
| `setInitializer` | const | `package` | `let getDeps: (() => Promise<Deps>) \| undefined; const depsFor = (env: Env) => (getDeps ??= lazy(() => withDeadline(wire(env), 15_000)))()`; in an object: `ctx.blockConcurrencyWhile(async () => { this.deps = await depsFor(env) })` | `lazy` (`@better-effect/wire`, RT-04): built once per isolate, a failed build is not cached, the next caller retries. Upstream also abandons a build pending over 15 s; here that is the deadline inside the factory (`withDeadline` = `Promise.race` with `AbortSignal.timeout`, or `timeout(op, ms)` if wiring is an op), since a rejected build is retried anyway. Constructor integration is part of Q-C15-01 |
| `ClusterEntity` | class | `out-of-scope` | `export class Counter extends DurableObject<Env> { async add(n: number) { return unwrap(await run(add(n), this.deps)) } }` | One class per entity type, exported from the Worker entry and bound in `wrangler.jsonc` as a SQLite-backed class |
| `ClusterWorkflow` | class | `out-of-scope` | `export class OrderWorkflow extends WorkflowEntrypoint<Env, Params> { async run(event, step) { await step.do('charge', async () => unwrap(await run(chargeCard(event.payload), deps))) } }` | Cloudflare Workflows; `"workflows": [{ "name": "order", "binding": "ORDER_WF", "class_name": "OrderWorkflow" }]` in config (C31) |
| `ClusterDurableQueue` | class | `out-of-scope` | `"queues": { "producers": [{ "binding": "JOBS", "queue": "jobs" }], "consumers": [{ "queue": "jobs", "max_retries": 5, "dead_letter_queue": "jobs-dlq" }] }` plus a `queue(batch, env)` handler | Cloudflare Queues (C25 `PersistedQueue`: out of scope, bring the queue) |
| `ClusterSingleton` | class | `out-of-scope` | `async scheduled(c, env, ctx) { ctx.waitUntil(run(maintenance, await depsFor(env))) }` with `"triggers": { "crons": ["0 * * * *"] }` | Cron Trigger; or one named Durable Object with an alarm when the job must hold state |

## You already have this

**In another `@better-effect/*` package** (2)

- `CloudflareDurableObjects.Initializer` → `const wire = async (env: Env): Promise<Deps> => ({ db: createDb(env.DB), kv: env.CACHE })`
- `CloudflareDurableObjects.setInitializer` → `let getDeps: (() => Promise<Deps>) | undefined; const depsFor = (env: Env) => (getDeps ??= lazy(() => withDeadline(wire(env), 15_000)))()`; in an object: `ctx.blockConcurrencyWhile(async () => { this.deps = await depsFor(env) })`

**Not our product area; write this instead (`out-of-scope`)** (4)

- `CloudflareDurableObjects.ClusterEntity` → `export class Counter extends DurableObject<Env> { async add(n: number) { return unwrap(await run(add(n), this.deps)) } }`
- `CloudflareDurableObjects.ClusterWorkflow` → `export class OrderWorkflow extends WorkflowEntrypoint<Env, Params> { async run(event, step) { await step.do('charge', async () => unwrap(await run(chargeCard(event.payload), deps))) } }`
- `CloudflareDurableObjects.ClusterDurableQueue` → `"queues": { "producers": [{ "binding": "JOBS", "queue": "jobs" }], "consumers": [{ "queue": "jobs", "max_retries": 5, "dead_letter_queue": "jobs-dlq" }] }` plus a `queue(batch, env)` handler
- `CloudflareDurableObjects.ClusterSingleton` → `async scheduled(c, env, ctx) { ctx.waitUntil(run(maintenance, await depsFor(env))) }` with `"triggers": { "crons": ["0 * * * *"] }`

## Use these instead

`CloudflareDurableObjects`: four classes you re-export so the platform can instantiate an abstraction of what the platform instantiates.

- [`wrangler`](https://www.npmjs.com/package/wrangler) (MIT OR Apache-2.0): Workers CLI: bindings, Durable Object migrations, local dev, deploy. Fits because: plain config file (`wrangler.jsonc`), no framework in your code.
- [`@cloudflare/workers-types`](https://www.npmjs.com/package/@cloudflare/workers-types) (MIT OR Apache-2.0): types for `DurableObject`, bindings, `ExecutionContext`. Fits because: types only; your classes stay plain TypeScript.
- [`partyserver`](https://www.npmjs.com/package/partyserver) (ISC): optional: Durable Object base class with WebSocket rooms and lifecycle hooks. Fits because: plain async methods; run an op inside each with `run`.

## Notes and gaps

- `Initializer` / `setInitializer` are the only rows in the package that land in a `@better-effect/*` package: `@better-effect/wire` `lazy` (accepted N-C09-05), exactly the RT-04 scenario. No new proposal.
- Not asked again: whether `lazy()` should take a build deadline option. The factory-side deadline shown above needs no new API; if reconciliation prefers an option, it belongs with N-C10-04 (`idleTtl`).

---
<!-- file: api/packages/platform/cloudflare/CloudflarePersistedQueue.md -->

# packages/platform/cloudflare/CloudflarePersistedQueue → better-effect

Upstream purpose: Backs upstream's persisted queue with one Durable Object per queue name: offers with optional delay and deduplication, leased takes that are refreshed while the consumer works, completion, failure with a hidden retry delay, and release. Final acknowledgements are retried a few times with backoff.

Module disposition: out-of-scope → Cloudflare Queues: `env.JOBS.send(body, { delaySeconds })` and a `queue(batch, env)` consumer that runs an `Op` per message (C25 `PersistedQueue`)

Package fate: see package summary (`packages/platform/cloudflare/index`): out of scope; Cloudflare's own primitives are the durable platform

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `LayerOptions` | interface | `out-of-scope` | `interface Env { JOBS: Queue<Job> }` with the producer binding declared in `wrangler.jsonc` | Upstream option: the queue Durable Object namespace binding |
| `make` | const | `out-of-scope` | `await env.JOBS.send({ kind: 'resize', id }, { delaySeconds: 30 })`; batch: `await env.JOBS.sendBatch(jobs.map((body) => ({ body })))` | Offer with delay. Deduplication is not a Queues feature: make the handler idempotent, or record the key in D1 / a Durable Object before sending |
| `layer` | const | `out-of-scope` | `async queue(batch: MessageBatch<Job>, env: Env) { for (const msg of batch.messages) { const r = await run(handle(msg.body), await depsFor(env)); r.kind === 'ok' ? msg.ack() : msg.retry({ delaySeconds: 60 }) } }` | Lease, lease refresh and retry delay are the queue's visibility handling. Validate the body first: `decode(Job)(msg.body)`; an undecodable message goes to `ack()` + log or the dead-letter queue |

## You already have this

**Not our product area; write this instead (`out-of-scope`)** (3)

- `CloudflarePersistedQueue.LayerOptions` → `interface Env { JOBS: Queue<Job> }` with the producer binding declared in `wrangler.jsonc`
- `CloudflarePersistedQueue.make` → `await env.JOBS.send({ kind: 'resize', id }, { delaySeconds: 30 })`; batch: `await env.JOBS.sendBatch(jobs.map((body) => ({ body })))`
- `CloudflarePersistedQueue.layer` → `async queue(batch: MessageBatch<Job>, env: Env) { for (const msg of batch.messages) { const r = await run(handle(msg.body), await depsFor(env)); r.kind === 'ok' ? msg.ack() : msg.retry({ delaySeconds: 60 }) } }`

## Use these instead

`CloudflarePersistedQueue`: a queue built from a database inside an actor, deployed next to the vendor's queue.

- [`wrangler`](https://www.npmjs.com/package/wrangler) (MIT OR Apache-2.0): declare producers, consumers, retries and dead-letter queues. Fits because: config only; the consumer is a plain async function.
- [`@cloudflare/workers-types`](https://www.npmjs.com/package/@cloudflare/workers-types) (MIT OR Apache-2.0): types for `Queue<T>`, `MessageBatch<T>`, `Message<T>`. Fits because: types only.
- [`bullmq`](https://www.npmjs.com/package/bullmq) (MIT): when the queue must live outside Cloudflare (Redis). Fits because: handler is `async (job) => unwrap(await run(handle(job.data), deps))`.

## Notes and gaps

- In-process hand-off between ops stays `channel` from `@better-effect/sync`; this module is only about durable queues.

---
<!-- file: api/packages/platform/cloudflare/CloudflareTracer.md -->

# packages/platform/cloudflare/CloudflareTracer → better-effect

Upstream purpose: A tracer that records the library's spans into the trace Cloudflare already collects for each Worker invocation, using the runtime's custom-span API. Runtime-created spans for `fetch` and binding calls then nest under the application span that made them, and Cloudflare exports the trace, so there is no exporter or flush. It needs `AsyncLocalStorage`, cannot honour explicit parents or root spans, drops span events, and stops recording spans that outlive their invocation.

Module disposition: open → Q-C24-02 (existing). Today: `withSpan('handleRequest', op)` from `@better-effect/opentelemetry` over `@opentelemetry/api`, with Workers' built-in tracing switched on in `wrangler.jsonc`; which provider is registered on Workers is the open part Verified 29 Nov: `tracing` from `cloudflare:workers` and `ctx.tracing` exist (beta); see Q-API-adapter-workers-05.

Package fate: see package summary (`packages/platform/cloudflare/index`): out of scope; Cloudflare's own primitives are the durable platform

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `make` | const | `open` | Q-C24-02. Today: `"observability": { "traces": { "enabled": true } }` in `wrangler.jsonc` (runtime spans for `fetch` and bindings, exported by Cloudflare), and in code `const getUser = withSpan('getUser', op<…>('getUser')(…))` | Q-C24-02 asks which OTel setup better-effect recommends and tests on fetch-only runtimes: (a) `@opentelemetry/sdk-trace` + OTLP HTTP exporter flushed per invocation, (b) the runtime's native tracing only, (c) a Workers-specific SDK. This module adds evidence for a fourth candidate, recorded as a sub-question, not decided: (d) a small `TracerProvider` in the Workers recipe (`airlocks/workers.ts`) that forwards `@opentelemetry/api` spans to the Workers custom-span API (`tracing.startSpan` / `tracing.withActiveSpan` from `cloudflare:workers`, as used upstream; verify against current Cloudflare docs), so `withSpan` spans join the invocation trace with no exporter and no flush |
| `layer` | const | `not-needed` | register once at module scope: `trace.setGlobalTracerProvider(provider)` from `@opentelemetry/api`; ops are unchanged | No tracer service to provide: the OpenTelemetry global is the registration point (CC-07). Which `provider` is the open Q-C24-02; per-invocation flush is Q-C24-01 |

## You already have this

**The concept disappears; write this instead (`not-needed`)** (1)

- `CloudflareTracer.layer` → register once at module scope: `trace.setGlobalTracerProvider(provider)` from `@opentelemetry/api`; ops are unchanged

**Still open; what you write today (`open`)** (1)

- `CloudflareTracer.make` → Q-C24-02. Today: `"observability": { "traces": { "enabled": true } }` in `wrangler.jsonc` (runtime spans for `fetch` and bindings, exported by Cloudflare), and in code `const getUser = withSpan('getUser', op<…>('getUser')(…))`

## Use these instead

`CloudflareTracer`: a tracer recipe with five documented limitations, to reach a tracing system that was already tracing.

- [`@opentelemetry/api`](https://www.npmjs.com/package/@opentelemetry/api) (Apache-2.0): the span API `withSpan` uses. Fits because: the standard (ST-16); a no-op until a provider is registered, so op code is identical on every runtime.
- [`@opentelemetry/sdk-trace`](https://www.npmjs.com/package/@opentelemetry/sdk-trace) (Apache-2.0): tracer provider that runs without Node built-ins. Fits because: `TracerProvider` + a span processor; flush with `ctx.waitUntil(provider.forceFlush())`.
- [`@opentelemetry/exporter-trace-otlp-http`](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http) (Apache-2.0): send spans to your own OTLP endpoint. Fits because: HTTP exporter; pair with the provider above when Cloudflare's destinations are not enough.

## Notes and gaps

- **Open, Q-C24-02** (existing): see the `make` row. Candidate (d) inherits the upstream limitations (parent decided by async context, no span events, spans do not outlive the invocation); if chosen, they go into the recipe's caveats.
- Q-C24-01 (who flushes per invocation) disappears for candidates (b) and (d) and remains for (a).
- Not listed on purpose: `@microlabs/otel-cf-workers` (exists, BSD-3-Clause, but still a release candidate and not published since 2025-05; fails "maintained").

---
<!-- file: api/packages/platform/cloudflare/CloudflareWorkflowEngine.md -->

# packages/platform/cloudflare/CloudflareWorkflowEngine → better-effect

Upstream purpose: Implements upstream's workflow engine on Durable Objects: each execution is one object; inside that object the engine works on the local execution, and from anywhere else it finds the object by name and drives it over the same-Worker binding (start, poll, resume, interrupt, complete deferred values, schedule durable clocks), retrying transport failures with capped backoff.

Module disposition: out-of-scope → Cloudflare Workflows: a `WorkflowEntrypoint` class whose steps run ops, started through its binding (`env.ORDER_WF.create({ id, params })`) (C31 `WorkflowEngine`)

Package fate: see package summary (`packages/platform/cloudflare/index`): out of scope; Cloudflare's own primitives are the durable platform

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `LayerOptions` | interface | `out-of-scope` | `interface Env { ORDER_WF: Workflow<Params> }` with `"workflows": [{ "name": "order", "binding": "ORDER_WF", "class_name": "OrderWorkflow" }]` | Upstream option: the workflow Durable Object namespace binding |
| `make` | const | `out-of-scope` | `const instance = await env.ORDER_WF.create({ id: orderId, params }); const { status, output } = await instance.status()`; signal: `await instance.sendEvent({ type: 'approval', payload })`; stop: `await instance.terminate()` | Start / poll / deferred-done / interrupt. In an op: `airlock({ classify: () => new WorkflowUnavailable() })(() => env.ORDER_WF.create(…))` with the app-defined tag from C31 |
| `layer` | const | `out-of-scope` | `deps: { orders: Pick<Workflow<Params>, 'create' \| 'get'> }` wired as `{ orders: env.ORDER_WF }` | The binding is the engine handle; in tests `fakeDeps` scripts `create`. Whether a recipe wraps durable platforms is Q-C31-01 (user-owned: package-or-recipe) |

## You already have this

**Not our product area; write this instead (`out-of-scope`)** (3)

- `CloudflareWorkflowEngine.LayerOptions` → `interface Env { ORDER_WF: Workflow<Params> }` with `"workflows": [{ "name": "order", "binding": "ORDER_WF", "class_name": "OrderWorkflow" }]`
- `CloudflareWorkflowEngine.make` → `const instance = await env.ORDER_WF.create({ id: orderId, params }); const { status, output } = await instance.status()`; signal: `await instance.sendEvent({ type: 'approval', payload })`; stop: `await instance.terminate()`
- `CloudflareWorkflowEngine.layer` → `deps: { orders: Pick<Workflow<Params>, 'create' | 'get'> }` wired as `{ orders: env.ORDER_WF }`

## Use these instead

`CloudflareWorkflowEngine`: a durable-execution engine hand-built on actors, for a platform with a product called Workflows.

- [`wrangler`](https://www.npmjs.com/package/wrangler) (MIT OR Apache-2.0): declare the workflow binding and class; `wrangler workflows` to inspect instances. Fits because: config only.
- [`@cloudflare/workers-types`](https://www.npmjs.com/package/@cloudflare/workers-types) (MIT OR Apache-2.0): types for `Workflow`, `WorkflowEvent`, `WorkflowStep`. Fits because: types only.
- [`inngest`](https://www.npmjs.com/package/inngest) (Apache-2.0): when the workflow must not be tied to Cloudflare. Fits because: `step.run('charge', async () => unwrap(await run(op, deps)))`; runs on Workers over HTTP.

## Notes and gaps

- Step failure mapping follows C31: a typed failure the platform must not retry is thrown as `NonRetryableError` from `cloudflare:workflows` with the `name` as message; everything else is retried by the step's retry config.

---
<!-- file: api/packages/platform/cloudflare/index.md -->

# packages/platform/cloudflare/index → better-effect

Upstream purpose: Barrel of `@effect/platform-cloudflare`: six namespaces that together run upstream's cluster on Durable Objects (sharding, the object classes and their logic, a persisted queue, a workflow engine) plus a tracer for the Workers tracing API. The infrastructure-framework integration is a separate entry point, not re-exported here.

Module disposition: out-of-scope → Cloudflare's primitives used directly (Durable Objects, Workflows, Queues, Cron Triggers), each handler running an `Op`; the Workers recipe (`airlocks/workers.ts`) (G2) for the handler composition root; `@better-effect/wire` `lazy` for per-isolate deps

Package fate: out of scope. Despite the name, this package is not "the platform services on Workers": it hosts upstream's cluster, workflow engine and persisted queue on Durable Objects, plus one tracer. Cluster (C15/C16, DL-05), workflow (C31) and persisted queues (C25) are already out of scope, and on Cloudflare the durable platform is Cloudflare itself (Durable Objects, Workflows, Queues, Cron Triggers). the Workers recipe (`airlocks/workers.ts`) (G2) is a different thing: the composition root for `fetch` / `scheduled` / `queue` handlers (RT-04). Two items stay open under existing questions: a Durable Object helper in the Workers recipe (`airlocks/workers.ts`) (Q-C15-01) and tracing on Workers (Q-C24-02, flush Q-C24-01)

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `CloudflareCluster` | namespace-re-export | `out-of-scope` | `await env.COUNTER.getByName(id).add(1)` against `export class Counter extends DurableObject<Env> { … }` | See `CloudflareCluster`; Q-C15-01 |
| `CloudflareDurableObjectPrograms` | namespace-re-export | `out-of-scope` | method bodies: `return unwrap(await run(add(n), this.deps))` | See `CloudflareDurableObjectPrograms` |
| `CloudflareDurableObjects` | namespace-re-export | `out-of-scope` | your own classes exported from the Worker entry; init via `lazy(() => wire(env))` from `@better-effect/wire` | See `CloudflareDurableObjects` (`setInitializer` → `@better-effect/wire`) |
| `CloudflarePersistedQueue` | namespace-re-export | `out-of-scope` | `await env.JOBS.send(job)` and `async queue(batch, env) { … msg.ack() }` | See `CloudflarePersistedQueue`; C25 |
| `CloudflareTracer` | namespace-re-export | `open` | Q-C24-02. Today: `withSpan('handleRequest', op)` plus `"observability": { "traces": { "enabled": true } }` | See `CloudflareTracer` |
| `CloudflareWorkflowEngine` | namespace-re-export | `out-of-scope` | `await env.ORDER_WF.create({ id, params })` against a `WorkflowEntrypoint` class | See `CloudflareWorkflowEngine`; C31, Q-C31-01 |

## You already have this

**Not our product area; write this instead (`out-of-scope`)** (5)

- `CloudflareCluster` → `await env.COUNTER.getByName(id).add(1)` against `export class Counter extends DurableObject<Env> { … }`
- `CloudflareDurableObjectPrograms` → method bodies: `return unwrap(await run(add(n), this.deps))`
- `CloudflareDurableObjects` → your own classes exported from the Worker entry; init via `lazy(() => wire(env))` from `@better-effect/wire`
- `CloudflarePersistedQueue` → `await env.JOBS.send(job)` and `async queue(batch, env) { … msg.ack() }`
- `CloudflareWorkflowEngine` → `await env.ORDER_WF.create({ id, params })` against a `WorkflowEntrypoint` class

**Still open; what you write today (`open`)** (1)

- `CloudflareTracer` → Q-C24-02. Today: `withSpan('handleRequest', op)` plus `"observability": { "traces": { "enabled": true } }`

## Use these instead

`@effect/platform-cloudflare`: a distributed runtime carefully installed inside someone else's distributed runtime.

- [`wrangler`](https://www.npmjs.com/package/wrangler) (MIT OR Apache-2.0): bindings, migrations, cron, queues, workflows, deploy. Fits because: declarative config; your code stays plain handlers.
- [`@cloudflare/workers-types`](https://www.npmjs.com/package/@cloudflare/workers-types) (MIT OR Apache-2.0): types for every binding and handler. Fits because: types only.
- [`hono`](https://www.npmjs.com/package/hono) (MIT): routing for `fetch`. Fits because: fetch-native; the Hono recipe (`airlocks/hono.ts`) + the Workers recipe (`airlocks/workers.ts`) (G2).
- [`partyserver`](https://www.npmjs.com/package/partyserver) (ISC): optional: nicer Durable Object base class. Fits because: plain async methods around `run`.

## Notes and gaps

- **Package fate:** out of scope (see header). It does not conflict with G2's the Workers recipe (`airlocks/workers.ts`): that recipe is about running ops from `fetch` / `scheduled` / `queue` handlers with per-isolate deps (RT-04) and Q-C22-04 is the Hono/Fastify question (⚑ D-54: `opRoute`); this package's helper names are Q-API-adapter-workers-01.
- Docs page suggestion (C13/C14 convention): "Cloudflare: bring the platform" (upstream: `@effect/platform-cloudflare`), with four short recipes: Durable Object method runs an op; Workflow step runs an op; Queue consumer acks by `Result`; Cron Trigger as singleton.
- Existing open questions touched, none re-asked: Q-C15-01 (Durable Object helper), Q-C24-01 / Q-C24-02 (telemetry on Workers), Q-C31-01 (durable-platform wrapper), Q-C22-04 (recipe helper names), Q-C11-09 (typed failures across process boundaries).

---
<!-- file: api/packages/platform/deno/DenoAddressResolver.md -->

# packages/platform/deno/DenoAddressResolver → better-effect

Upstream purpose: Provides upstream's address resolver (host name to socket addresses) on Deno. The only Deno-specific part is looking up the numeric scope id of an IPv6 link-local address from a network interface name; name resolution itself goes through the DNS service.

Module disposition: platform → `Deno.connect({ hostname, port })` / `net.connect` resolve names themselves; the address list is `lookup(host, { all: true })` from `node:dns/promises` (C23 `net/AddressResolver`)

Package fate: see package summary (`packages/platform/deno/index`, batch C34). Working fate, consistent with P01–P03 and with `platform-bun` in this batch: not needed; Deno runs the `node:` built-ins and Web APIs directly, and only `runMain` survives (Q-C33-01 asks whether the process-main recipe (`airlocks/main.ts`) `runMain` covers Deno)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layer` | const | `not-needed` | `const addrs = await lookup(host, { all: true })` (`node:dns/promises`); scope id: `Deno.networkInterfaces().find((i) => i.name === 'eth0' && i.family === 'IPv6')?.scopeid`; or just `await Deno.connect({ hostname: 'fe80::1%eth0', port })` | Lift with `airlock({ classify: toDnsError(host) })(…)` when the op must branch on it. No resolver service; a fake is `deps: { resolve: (host: string) => Promise<string[]> }` R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |

## You already have this

**The runtime already does this (`platform`)** (1)

- `DenoAddressResolver.layer` → `const addrs = await lookup(host, { all: true })` (`node:dns/promises`); scope id: `Deno.networkInterfaces().find((i) => i.name === 'eth0' && i.family === 'IPv6')?.scopeid`; or just `await Deno.connect({ hostname: 'fe80::1%eth0', port })`

## Use these instead

- Nothing to install for the default path: the built-ins named above. Optional:
- [`ipaddr.js`](https://www.npmjs.com/package/ipaddr.js) (MIT): optional: parse and classify IP addresses. Fits because: pure functions; useful for SSRF-style allow/deny checks before connecting.
- [`cacheable-lookup`](https://www.npmjs.com/package/cacheable-lookup) (MIT): optional: cached DNS lookups for Node-compatible agents. Fits because: drop-in `lookup` function, no service.

## Notes and gaps

- Nothing to install. Both libraries are optional.

---
<!-- file: api/packages/platform/deno/DenoChildProcessSpawner.md -->

# packages/platform/deno/DenoChildProcessSpawner → better-effect

Upstream purpose: Runs upstream command values on Deno with `Deno.Command` and Web Streams: it flattens a tree of piped commands into a list, spawns each one, connects the pipes, exposes stdin/stdout/stderr and the exit status, rejects arguments Deno cannot pass, and kills the direct child on interruption (Deno cannot kill a whole process group).

Module disposition: platform → `new Deno.Command(cmd, { args, signal })` or the portable `spawn` from `node:child_process`, called in an op with the op's `signal` (C30 `process/ChildProcess`, `ChildProcessSpawner`)

Package fate: see package summary (`packages/platform/deno/index`, batch C34). Working fate, consistent with P01–P03 and with `platform-bun` in this batch: not needed; Deno runs the `node:` built-ins and Web APIs directly, and only `runMain` survives (Q-C33-01 asks whether the process-main recipe (`airlocks/main.ts`) `runMain` covers Deno)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layer` | const | `not-needed` | `const { code, stdout } = await new Deno.Command('git', { args: ['status', '--short'], signal }).output(); const text = new TextDecoder().decode(stdout)`; portable: `spawn('git', ['status'], { signal })` from `node:child_process` | In an op: `airlock({ classify: (cause) => new ExecFailed({ cause }) })((signal) => …)`, then `if (code !== 0) return fail(new ExitNonZero({ code }))`. Streaming: `.spawn()` gives `child.stdout` as a `ReadableStream`. Kill-then-force-kill helper: Q-C30-01 R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |
| `FlattenedPipeline` | interface | `not-needed` | `const steps = [['git', ['log', '--oneline']], ['head', ['-n', '5']]] as const` | A list of commands plus per-pipe options. Without a command tree the list is what you wrote in the first place |
| `flattenCommand` | const | `not-needed` | `const a = new Deno.Command('git', { args: ['log'], stdout: 'piped' }).spawn(); const b = new Deno.Command('head', { args: ['-n', '5'], stdin: 'piped', stdout: 'piped' }).spawn(); await a.stdout.pipeTo(b.stdin)` | A pipeline is `pipeTo` between two children. With `execa`: `` await execa`git log`.pipe`head -n 5` `` |

## You already have this

**The runtime already does this (`platform`)** (1)

- `DenoChildProcessSpawner.layer` → `const { code, stdout } = await new Deno.Command('git', { args: ['status', '--short'], signal }).output(); const text = new TextDecoder().decode(stdout)`; portable: `spawn('git', ['status'], { signal })` from `node:child_process`

**The concept disappears; write this instead (`not-needed`)** (2)

- `DenoChildProcessSpawner.FlattenedPipeline` → `const steps = [['git', ['log', '--oneline']], ['head', ['-n', '5']]] as const`
- `DenoChildProcessSpawner.flattenCommand` → `const a = new Deno.Command('git', { args: ['log'], stdout: 'piped' }).spawn(); const b = new Deno.Command('head', { args: ['-n', '5'], stdin: 'piped', stdout: 'piped' }).spawn(); await a.stdout.pipeTo(b.stdin)`

## Use these instead

`flattenCommand`: a tree walk to recover the list of commands you had before you built the tree.

- Nothing to install for the default path: the built-ins named above. Optional:
- [`tinyexec`](https://www.npmjs.com/package/tinyexec) (MIT): small process runner. Fits because: promise result + async-iterable lines, takes `signal`; uses `node:child_process`, so it runs on Deno.
- [`execa`](https://www.npmjs.com/package/execa) (MIT): full-featured process runner (templates, pipes, line iteration). Fits because: promise API with `cancelSignal` and `forceKillAfterDelay`.
- [`nano-spawn`](https://www.npmjs.com/package/nano-spawn) (MIT): minimal `spawn` wrapper. Fits because: promise + iterable output, tiny.

## Notes and gaps

- Deno limitation kept visible: aborting kills the direct child only; grandchildren survive. Same on any runtime without process groups; say so in the "Files, paths and terminals: use the runtime" page.
- A narrow `exec` port in `deps` (`(cmd: string, args: string[]) => Promise<{ code: number; stdout: string }>`) is the test seam (C30).

---
<!-- file: api/packages/platform/deno/DenoClusterHttp.md -->

# packages/platform/deno/DenoClusterHttp → better-effect

Upstream purpose: Assembles a complete upstream cluster node on Deno that talks HTTP or WebSocket between runners: transport, serialization format, client-only mode, message and runner storage (in-memory, SQL or supplied), runner health via pings or the Kubernetes API, sharding config from the environment, and an HTTP server bound to the runner address.

Module disposition: out-of-scope → no cluster in better-effect (C15 `HttpRunner`, C16 `Sharding`, DL-05): a durable platform owns placement and transport; a Deno service exposes one HTTP endpoint with `Deno.serve`

Package fate: see package summary (`packages/platform/deno/index`, batch C34). Working fate, consistent with P01–P03 and with `platform-bun` in this batch: not needed; Deno runs the `node:` built-ins and Web APIs directly, and only `runMain` survives (Q-C33-01 asks whether the process-main recipe (`airlocks/main.ts`) `runMain` covers Deno)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layerK8sHttpClient` | re-export | `out-of-scope` | `const client = Deno.createHttpClient({ caCerts: [await Deno.readTextFile('/var/run/secrets/kubernetes.io/serviceaccount/ca.crt')] }); await fetch(url, { client, headers: { authorization: `Bearer ${token}` }, signal })` | Re-export of the socket module's export. An HTTP client that trusts the in-cluster CA when the file exists. `Deno.createHttpClient` is the platform way to add CA certificates to `fetch` (C15 `K8sHttpClient`) |
| `layerHttpServer` | const | `platform` | `const server = Deno.serve({ hostname, port, signal, onListen() {} }, app.fetch); await server.finished` | An HTTP server on the configured listen address. Address comes from config: `config(z.object({ HOST: z.string(), PORT: z.pipe(z.string(), z.transform(Number)) }), envSource(Deno.env.toObject()))` |
| `layer` | const | `out-of-scope` | `Deno.serve(restate.createEndpointHandler({ services: [orders] }))` (Restate), or the equivalent worker bootstrap of the durable platform you chose; each handler body is `unwrap(await run(op, deps))` | No runner mesh, shard storage or health layer to assemble. Check the platform SDK's current Deno entry point; the fetch-handler shape is what matters |

## You already have this

**The runtime already does this (`platform`)** (1)

- `DenoClusterHttp.layerHttpServer` → `const server = Deno.serve({ hostname, port, signal, onListen() {} }, app.fetch); await server.finished`

**Not our product area; write this instead (`out-of-scope`)** (2)

- `DenoClusterHttp.layerK8sHttpClient` → `const client = Deno.createHttpClient({ caCerts: [await Deno.readTextFile('/var/run/secrets/kubernetes.io/serviceaccount/ca.crt')] }); await fetch(url, { client, headers: { authorization: `Bearer ${token}` }, signal })`
- `DenoClusterHttp.layer` → `Deno.serve(restate.createEndpointHandler({ services: [orders] }))` (Restate), or the equivalent worker bootstrap of the durable platform you chose; each handler body is `unwrap(await run(op, deps))`

## Use these instead

`DenoClusterHttp.layer`: nine options and three conditional return types to arrive at "a server that other servers can reach".

- [`@restatedev/restate-sdk`](https://www.npmjs.com/package/@restatedev/restate-sdk) (MIT): durable handlers and virtual objects over HTTP. Fits because: handlers are async functions; step bodies run ops with `run`; has a fetch-style endpoint that Deno serves.
- [`hono`](https://www.npmjs.com/package/hono) (MIT): the HTTP endpoint itself. Fits because: `Deno.serve(app.fetch)`; the Hono recipe (`airlocks/hono.ts`) (G2).
- [`@kubernetes/client-node`](https://www.npmjs.com/package/@kubernetes/client-node) (Apache-2.0): pod discovery / health when you really do it yourself. Fits because: promise client, lifted with `airlock`.

## Notes and gaps

- Same disposition as the Bun and Node cluster modules; cluster stays out of scope with the picks of C15/C16.

---
<!-- file: api/packages/platform/deno/DenoClusterSocket.md -->

# packages/platform/deno/DenoClusterSocket → better-effect

Upstream purpose: The same cluster-node assembly as the HTTP variant but over raw TCP sockets: an RPC client protocol that opens a TCP connection per runner address, a socket server on the runner address, the combined layer with the same storage/health/serialization options, and the Kubernetes HTTP client that trusts the in-cluster CA.

Module disposition: out-of-scope → no cluster in better-effect (C16 `SocketRunner`): the durable platform's SDK owns its transport; raw TCP on Deno is `Deno.connect` / `Deno.listen` when you need it for your own protocol

Package fate: see package summary (`packages/platform/deno/index`, batch C34). Working fate, consistent with P01–P03 and with `platform-bun` in this batch: not needed; Deno runs the `node:` built-ins and Web APIs directly, and only `runMain` survives (Q-C33-01 asks whether the process-main recipe (`airlocks/main.ts`) `runMain` covers Deno)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layerClientProtocol` | const | `out-of-scope` | `const conn = await Deno.connect({ hostname, port, signal: AbortSignal.any([signal, AbortSignal.timeout(1_000)]) })`, then `conn.readable` / `conn.writable` | One TCP connection per peer with a one-second open timeout, framed by the RPC serialization. For typed calls between your own services use the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) over HTTP (C27) |
| `layerSocketServer` | const | `platform` | `const listener = Deno.listen({ hostname, port }); for await (const conn of listener) group.spawn(handle(conn))` inside `scope(async (group) => …, { onExit: 'abort' })` | A TCP listener on the runner address; one op per connection, tied to the scope (C30 `SocketServer`) |
| `layer` | const | `out-of-scope` | nothing to write: `const client = new Client({ connection })` (Temporal) or `restate.connect({ url })`; the SDK dials | Full socket-based cluster node. Out of scope with the rest of cluster |
| `layerK8sHttpClient` | const | `out-of-scope` | `const client = Deno.createHttpClient({ caCerts: [ca] }); await fetch(`https://kubernetes.default.svc/api/v1/namespaces/${ns}/pods?labelSelector=${sel}`, { client, headers, signal })` | Reads the service-account CA if present, otherwise uses the default client. Rows as data: `decode(PodList)(await res.json())` |

## You already have this

**The runtime already does this (`platform`)** (1)

- `DenoClusterSocket.layerSocketServer` → `const listener = Deno.listen({ hostname, port }); for await (const conn of listener) group.spawn(handle(conn))` inside `scope(async (group) => …, { onExit: 'abort' })`

**Not our product area; write this instead (`out-of-scope`)** (3)

- `DenoClusterSocket.layerClientProtocol` → `const conn = await Deno.connect({ hostname, port, signal: AbortSignal.any([signal, AbortSignal.timeout(1_000)]) })`, then `conn.readable` / `conn.writable`
- `DenoClusterSocket.layer` → nothing to write: `const client = new Client({ connection })` (Temporal) or `restate.connect({ url })`; the SDK dials
- `DenoClusterSocket.layerK8sHttpClient` → `const client = Deno.createHttpClient({ caCerts: [ca] }); await fetch(`https://kubernetes.default.svc/api/v1/namespaces/${ns}/pods?labelSelector=${sel}`, { client, headers, signal })`

## Use these instead

`DenoClusterSocket`: hand-rolled node-to-node TCP, for everyone who felt service meshes were too easy.

- [`@restatedev/restate-sdk`](https://www.npmjs.com/package/@restatedev/restate-sdk) (MIT): durable execution without writing transport. Fits because: plain async handlers.
- [`@kubernetes/client-node`](https://www.npmjs.com/package/@kubernetes/client-node) (Apache-2.0): Kubernetes API client. Fits because: promise client; in-cluster config loader included.
- [`crossws`](https://www.npmjs.com/package/crossws) (MIT): if what you wanted was a WebSocket server. Fits because: one handler shape on Deno, Bun, Node, Workers.

## Notes and gaps

- No gaps: every export has a direct replacement above. Nothing skipped, nothing deferred.

---
<!-- file: api/packages/platform/deno/DenoCrypto.md -->

# packages/platform/deno/DenoCrypto → better-effect

Upstream purpose: Provides upstream's nine cryptography services (secure random, digest, MAC, key derivation, AEAD, cipher, signature, key agreement, key wrap) on Deno by pointing each at the Web Crypto implementation, plus one layer that provides all nine.

Module disposition: platform → `globalThis.crypto` (Web Crypto) called directly from op bodies; `airlock` + `NamedError` for the few expected failures (C17 "Cryptography: use the platform")

Package fate: see package summary (`packages/platform/deno/index`, batch C34). Working fate, consistent with P01–P03 and with `platform-bun` in this batch: not needed; Deno runs the `node:` built-ins and Web APIs directly, and only `runMain` survives (Q-C33-01 asks whether the process-main recipe (`airlocks/main.ts`) `runMain` covers Deno)

## Exports (10)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layerSecureRandom` | const | `not-needed` | `crypto.getRandomValues(new Uint8Array(32))`; `crypto.randomUUID()` | Ambient randomness inside ops is Q-C10-05; in tests pass `deps: { randomBytes }` R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |
| `layerDigest` | const | `not-needed` | `const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data))` | Hex: `hash.toHex()` (ES2026; `Buffer.from(hash).toString('hex')` on older runtimes, floor to reconcile with C-02) R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |
| `layerMac` | const | `not-needed` | `const key = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']); const ok = await crypto.subtle.verify('HMAC', key, sig, body)` | `verify` is constant-time and returns a boolean; the op decides to `fail` (C17 mapping) R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |
| `layerKdf` | const | `not-needed` | `const base = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']); const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, base, 256)` | PBKDF2 the same way; scrypt / Argon2 from `@noble/hashes` R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |
| `layerAead` | const | `not-needed` | `const iv = crypto.getRandomValues(new Uint8Array(12)); const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, plaintext)` | Decrypt failure throws `OperationError`: `airlock({ classify: () => new DecryptFailed() })(() => crypto.subtle.decrypt(…))` (shipping that tag: Q-C17-01) R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |
| `layerCipher` | const | `not-needed` | `await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, key, data)` (or `AES-CTR` with `counter`, `length`) | Unauthenticated modes; prefer AES-GCM unless a protocol demands otherwise R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |
| `layerSignature` | const | `not-needed` | `const { privateKey, publicKey } = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify']); const sig = await crypto.subtle.sign('Ed25519', privateKey, msg)` | ECDSA: `{ name: 'ECDSA', hash: 'SHA-256' }`. Keys are platform `CryptoKey`s (C17) R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |
| `layerKeyAgreement` | const | `not-needed` | `const shared = await crypto.subtle.deriveBits({ name: 'X25519', public: theirPublicKey }, myPrivateKey, 256)` | ECDH with `{ name: 'ECDH', public }`; feed the bits to HKDF before use R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |
| `layerKeyWrap` | const | `not-needed` | `const wrapped = await crypto.subtle.wrapKey('raw', dataKey, kek, 'AES-KW')`; back: `crypto.subtle.unwrapKey('raw', wrapped, kek, 'AES-KW', 'AES-GCM', false, ['encrypt', 'decrypt'])` | Unwrap failure → `NamedError` `InvalidKey` via `airlock` (Q-C17-01) R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |
| `layer` | const | `not-needed` | nothing: `crypto` is a global on Deno, Bun, Node and Workers | Bundle of the nine layers above. A global needs no provider; when a test needs determinism, pass the one function it depends on in `deps` |

## You already have this

**The runtime already does this (`platform`)** (9)

- `DenoCrypto.layerSecureRandom` → `crypto.getRandomValues(new Uint8Array(32))`; `crypto.randomUUID()`
- `DenoCrypto.layerDigest` → `const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data))`
- `DenoCrypto.layerMac` → `const key = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']); const ok = await crypto.subtle.verify('HMAC', key, sig, body)`
- `DenoCrypto.layerKdf` → `const base = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']); const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, base, 256)`
- `DenoCrypto.layerAead` → `const iv = crypto.getRandomValues(new Uint8Array(12)); const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, plaintext)`
- `DenoCrypto.layerCipher` → `await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, key, data)` (or `AES-CTR` with `counter`, `length`)
- `DenoCrypto.layerSignature` → `const { privateKey, publicKey } = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify']); const sig = await crypto.subtle.sign('Ed25519', privateKey, msg)`
- `DenoCrypto.layerKeyAgreement` → `const shared = await crypto.subtle.deriveBits({ name: 'X25519', public: theirPublicKey }, myPrivateKey, 256)`
- `DenoCrypto.layerKeyWrap` → `const wrapped = await crypto.subtle.wrapKey('raw', dataKey, kek, 'AES-KW')`; back: `crypto.subtle.unwrapKey('raw', wrapped, kek, 'AES-KW', 'AES-GCM', false, ['encrypt', 'decrypt'])`

**The concept disappears; write this instead (`not-needed`)** (1)

- `DenoCrypto.layer` → nothing: `crypto` is a global on Deno, Bun, Node and Workers

## Use these instead

`DenoCrypto`: ten layers that each say "use Web Crypto". We agree, and skipped the layers.

- Nothing to install for the default path: the built-ins named above. Optional:
- [`jose`](https://www.npmjs.com/package/jose) (MIT): JWT / JWS / JWE on Web Crypto. Fits because: promise API, runs on Deno, Bun, Node, Workers.
- [`@noble/hashes`](https://www.npmjs.com/package/@noble/hashes) (MIT): algorithms Web Crypto lacks (BLAKE3, scrypt, Argon2). Fits because: audited, pure TypeScript, synchronous functions.
- [`@noble/ciphers`](https://www.npmjs.com/package/@noble/ciphers) (MIT): ciphers Web Crypto lacks (XChaCha20-Poly1305). Fits because: same family; no native dependency.

## Notes and gaps

- Identical on Bun (`BunCrypto`, C32) and Node: Web Crypto is the common denominator, which is the whole point.

---
<!-- file: api/packages/platform/deno/DenoDatagramSocket.md -->

# packages/platform/deno/DenoDatagramSocket → better-effect

Upstream purpose: A UDP recipe for upstream's datagram socket service on Deno's native (unstable) datagram listener: open a socket per reader with bind address, family, default peer, address reuse and multicast loopback options, or adopt a connection the caller opened; receive into a bounded buffer with drop accounting; send one datagram at a time. Deno has no connected UDP, no source-specific multicast, and needs an unstable flag.

Module disposition: platform → `node:dgram` (`createSocket`, `bind`, `send`, `message` events), which Deno supports without unstable flags; `Deno.listenDatagram({ transport: 'udp' })` if you prefer the native API (C30 `socket/DatagramSocket`)

Package fate: see package summary (`packages/platform/deno/index`, batch C34). Working fate, consistent with P01–P03 and with `platform-bun` in this batch: not needed; Deno runs the `node:` built-ins and Web APIs directly, and only `runMain` survives (Q-C33-01 asks whether the process-main recipe (`airlocks/main.ts`) `runMain` covers Deno)

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Endpoint` | interface | `platform` | `{ address: string; port: number }`, the `rinfo` shape of `node:dgram` (`Deno.NetAddr` has `hostname` instead of `address`) | Plain object; no IP-address class (C23 `NetAddress`: strings at the boundaries) |
| `Options` | interface | `platform` | `const sock = createSocket({ type: 'udp4', reuseAddr: true, signal }); sock.bind(9000, '0.0.0.0'); sock.setMulticastLoopback(true)` | bind / family / reuseAddress / multicast loopback map to `createSocket` options and setters; default peer: `sock.connect(port, host)`; `onError`: `sock.on('error', …)`. Receive buffer bound: a `channel({ capacity, overflow: 'drop' })` from `@better-effect/sync` between the listener and the consumer |
| `AdoptOptions` | type | `not-needed` | pass the socket you opened: `deps: { udp: Socket }` (type from `node:dgram`) | Subset of options for adopting an existing connection. A socket in `deps` is already "adopted" |
| `make` | const | `platform` | `for await (const [msg, rinfo] of on(sock, 'message', { signal })) sock.send(msg, rinfo.port, rinfo.address)` (`on` from `node:events`) | Echo server in two lines. Native Deno: `const conn = Deno.listenDatagram({ transport: 'udp', port: 9000 }); for await (const [buf, addr] of conn) await conn.send(buf, addr)` (needs `--unstable-net` per upstream's notes) |
| `fromDatagramConn` | const | `platform` | `await using stack = new AsyncDisposableStack(); stack.defer(() => new Promise<void>((r) => sock.close(() => r())))` | Adopts a caller-opened connection and closes it with the scope. That is `using` / `resource` around the socket |
| `layer` | const | `not-needed` | `await run(main, { udp: createSocket('udp4') })` | The socket as a `deps` field instead of a service; a fake in tests is `fakeDeps<{ udp: Pick<Socket, 'send'> }>(…)` R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |

## You already have this

**The runtime already does this (`platform`)** (5)

- `DenoDatagramSocket.Endpoint` → `{ address: string; port: number }`, the `rinfo` shape of `node:dgram` (`Deno.NetAddr` has `hostname` instead of `address`)
- `DenoDatagramSocket.Options` → `const sock = createSocket({ type: 'udp4', reuseAddr: true, signal }); sock.bind(9000, '0.0.0.0'); sock.setMulticastLoopback(true)`
- `DenoDatagramSocket.make` → `for await (const [msg, rinfo] of on(sock, 'message', { signal })) sock.send(msg, rinfo.port, rinfo.address)` (`on` from `node:events`)
- `DenoDatagramSocket.fromDatagramConn` → `await using stack = new AsyncDisposableStack(); stack.defer(() => new Promise<void>((r) => sock.close(() => r())))`
- `DenoDatagramSocket.layer` → `await run(main, { udp: createSocket('udp4') })`

**The concept disappears; write this instead (`not-needed`)** (1)

- `DenoDatagramSocket.AdoptOptions` → pass the socket you opened: `deps: { udp: Socket }` (type from `node:dgram`)

## Use these instead

- Nothing to install for the default path: the built-ins named above. Optional:
- [`dns-packet`](https://www.npmjs.com/package/dns-packet) (MIT): optional: encode/decode DNS messages if UDP was for DNS. Fits because: pure functions over `Uint8Array`/`Buffer`.
- [`ipaddr.js`](https://www.npmjs.com/package/ipaddr.js) (MIT): optional: validate and classify peer addresses. Fits because: pure functions.

## Notes and gaps

- Send errors: `airlock({ classify: (cause) => toDatagramSocketWriteError(cause, { host, port }) })(() => new Promise<void>((res, rej) => sock.send(buf, port, host, (e) => e ? rej(e) : res())))` gives `DatagramSocketWriteError` (C30), the typed failure upstream models as a reason union.
- Upstream quirk not carried over: a send-only client must still acquire a reader. With `node:dgram` a socket can send without binding.

---
<!-- file: api/packages/platform/deno/DenoDns.md -->

# packages/platform/deno/DenoDns → better-effect

Upstream purpose: Implements upstream's DNS service with `Deno.resolveDns`: per-record-type resolvers that normalise results into upstream's record shapes, mapping of Deno error names to DNS failure reasons, an optional custom name server (validated, IPv6 scope ids rejected), and a layer variant that reads that option from config.

Module disposition: platform → `Deno.resolveDns(name, type, { nameServer, signal })` or the portable `node:dns/promises`, lifted with `airlock` into a `NamedError` `DnsError` built by `toDnsError(hostname, DENO_DNS_ERROR_KIND, readDenoDnsName)` (C23 `net/Dns`)

Package fate: see package summary (`packages/platform/deno/index`, batch C34). Working fate, consistent with P01–P03 and with `platform-bun` in this batch: not needed; Deno runs the `node:` built-ins and Web APIs directly, and only `runMain` survives (Q-C33-01 asks whether the process-main recipe (`airlocks/main.ts`) `runMain` covers Deno)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Options` | interface | `platform` | `{ nameServer: { ipAddr: '1.1.1.1', port: 53 } }` (third argument of `Deno.resolveDns`); Node-style: `new Resolver().setServers(['1.1.1.1'])` | Custom name server only |
| `make` | const | `platform` | `const mx = await Deno.resolveDns('example.com', 'MX', { signal })`; portable: `await resolveMx('example.com')` from `node:dns/promises` | In an op: `airlock({ classify: toDnsError(name, DENO_DNS_ERROR_KIND, readDenoDnsName) })((signal) => Deno.resolveDns(name, 'A', { signal }))`. `DENO_DNS_ERROR_KIND` and `readDenoDnsName` (the Deno error name: `NotFound`, `TimedOut`, `ConnectionRefused`) are defined in the example on `platform/node-shared/NodeDns`. `TLSA` is unsupported by Deno; use `dns-packet` over DoH |
| `layer` | const | `not-needed` | `deps: { resolve4: (name: string) => Promise<string[]> }` wired as `{ resolve4 }` from `node:dns/promises` when tests need a fake; else call it directly | Default resolver as a service. A port only where it buys a test R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |
| `layerConfig` | const | `package` | `const cfg = unwrap(await run(config(z.object({ DNS_SERVER: z.optional(z.string().check(z.refine((s: string) => z.safeParse(z.union([z.ipv4(), z.ipv6()]), s).success))) }), envSource(Deno.env.toObject())), {})); const opts = cfg.DNS_SERVER ? { nameServer: { ipAddr: cfg.DNS_SERVER } } : {}` | Name server from config, validated by a Standard Schema validator (`loadConfig` spelling as on the "Configuration" page) R-B: aligned with sibling runtimes (`config(schema, source)` in `@better-effect/config`). |

## You already have this

**The runtime already does this (`platform`)** (4)

- `DenoDns.Options` → `{ nameServer: { ipAddr: '1.1.1.1', port: 53 } }` (third argument of `Deno.resolveDns`); Node-style: `new Resolver().setServers(['1.1.1.1'])`
- `DenoDns.make` → `const mx = await Deno.resolveDns('example.com', 'MX', { signal })`; portable: `await resolveMx('example.com')` from `node:dns/promises`
- `DenoDns.layer` → `deps: { resolve4: (name: string) => Promise<string[]> }` wired as `{ resolve4 }` from `node:dns/promises` when tests need a fake; else call it directly
- `DenoDns.layerConfig` → `const cfg = unwrap(await run(config(z.object({ DNS_SERVER: z.optional(z.string().check(z.refine((s: string) => z.safeParse(z.union([z.ipv4(), z.ipv6()]), s).success))) }), envSource(process.env)), {})); const opts = cfg.DNS_SERVER ? { nameServer: { ipAddr: cfg.DNS_SERVER } } : {}`

## Use these instead

- Nothing to install for the default path: the built-ins named above. Optional:
- [`tangerine`](https://www.npmjs.com/package/tangerine) (MIT): DNS over HTTPS with the `node:dns/promises` API. Fits because: promise API, timeouts and `AbortController` support; works where UDP DNS is blocked.
- [`cacheable-lookup`](https://www.npmjs.com/package/cacheable-lookup) (MIT): TTL-respecting DNS cache. Fits because: drop-in `lookup`, no service.
- [`dns-packet`](https://www.npmjs.com/package/dns-packet) (MIT): raw DNS message codec. Fits because: pure functions, for record types the runtime does not expose.

## Notes and gaps

- Caching resolved addresses: `memo(resolve, { ttl })` from `@better-effect/cache`; that is all a "DNS cache layer" is.

---
<!-- file: api/packages/platform/deno/DenoFileSystem.md -->

# packages/platform/deno/DenoFileSystem → better-effect

Upstream purpose: Implements upstream's file-system service on Deno's native file APIs: read, write, open handles with seek and truncate, stat, directories, temp files and directories with scoped cleanup, links, permissions, times, and file watching, with Deno errors mapped to upstream's platform error reasons.

Module disposition: platform → `node:fs/promises` (portable across Node, Bun, Deno) or the `Deno.*` file functions, lifted with `airlock`; a narrow port in `deps` where tests need a fake (C09 `FileSystem`)

Package fate: see package summary (`packages/platform/deno/index`, batch C34). Working fate, consistent with P01–P03 and with `platform-bun` in this batch: not needed; Deno runs the `node:` built-ins and Web APIs directly, and only `runMain` survives (Q-C33-01 asks whether the process-main recipe (`airlocks/main.ts`) `runMain` covers Deno)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layer` | const | `platform` | `const text = await readFile(path, { encoding: 'utf8', signal })` from `node:fs/promises`; Deno-native: `await Deno.readTextFile(path, { signal })`; temp dir with cleanup: `const dir = await Deno.makeTempDir(); try { … } finally { await Deno.remove(dir, { recursive: true }) }`; watch: `for await (const ev of Deno.watchFs(dir)) { … }` | In an op: `airlock({ classify: toFsError })((signal) => readFile(p, { signal }))` with `e instanceof Deno.errors.NotFound` (or `e.code === 'ENOENT'`) mapped to a `NamedError` `FileNotFound`. Whether the process-main recipe (`airlocks/main.ts`) ships pre-lifted fs ops and an `FsError` is the already-open Q-C09-03 |

## You already have this

**The runtime already does this (`platform`)** (1)

- `DenoFileSystem.layer` → `const text = await readFile(path, { encoding: 'utf8', signal })` from `node:fs/promises`; Deno-native: `await Deno.readTextFile(path, { signal })`; temp dir with cleanup: `const dir = await Deno.makeTempDir(); try { … } finally { await Deno.remove(dir, { recursive: true }) }`; watch: `for await (const ev of Deno.watchFs(dir)) { … }`

## Use these instead

`DenoFileSystem.layer`: five hundred lines so that `Deno.readTextFile` can be called something else.

- Nothing to install for the default path: the built-ins named above. Optional:
- [`chokidar`](https://www.npmjs.com/package/chokidar) (MIT): optional: robust file watching. Fits because: event emitter or async use with `on(…, { signal })`; `Deno.watchFs` and `fs.watch` need no install.
- [`pathe`](https://www.npmjs.com/package/pathe) (MIT): optional: normalised paths. Fits because: plain functions.

## Notes and gaps

- Deno permissions (`--allow-read`, `--allow-write`) surface as `Deno.errors.NotCapable` / `PermissionDenied`; map them to a typed failure if the op should handle them, otherwise let them be defects (DL-27).
- Open handles: `using file = await Deno.open(path)` (Deno files are disposable) is upstream's scoped `open`.
