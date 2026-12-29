# Conversion bundle C35-platform-04 (platform-node, platform-node-shared part 2 (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/platform/node-shared/NodeSocket.md -->

# packages/platform/node-shared/NodeSocket → better-effect

Upstream purpose: Client-side TCP and TLS connections for upstream's socket abstraction: opens a `node:net` or `node:tls` connection (or adapts any Node `Duplex`), reads in batches, writes with backpressure, supports an in-place upgrade to TLS, and closes the connection with the scope. Also exposes the raw `net.Socket` of the current connection as a service, plus channel and layer wrappers.

Module disposition: platform → `node:net` / `node:tls` called directly, with `Duplex.toWeb` when Web Streams are wanted (C30 `socket/Socket`)

Package fate: see package summary (`packages/platform/node-shared/index`, stated in C34): not needed. It is upstream's internal package shared by the Node, Bun and Deno bindings; with no bindings there is nothing to share. Only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `NetSocket` | class | `not-needed` | the variable you already hold: `const sock = net.connect({ host, port })`, then `sock.remoteAddress`, `sock.setNoDelay(true)`; in a server, the `sock` argument of `net.createServer((sock) => …)` | A service tag whose only job is to hand back the raw `net.Socket` hidden behind the abstraction. With no abstraction in front of it, there is nothing to look up (CC-03: deps are a declared object, not tags) |
| `makeNet` | const | `platform` | `const sock = net.connect({ host, port, signal }); try { await once(sock, 'connect', { signal: AbortSignal.timeout(5_000) }) } catch (e) { sock.destroy(); throw e }` (`once` from `node:events`) | `signal` on `net.connect` destroys the socket when the op is aborted, which is the scope-bound close. The open timeout sits on the `once` wait only, so it cannot fire after the connection is up. In an op: `airlock({ classify: (cause) => new SocketOpenFailed({ kind: isTimeout(cause) ? 'Timeout' : 'Unknown', cause }) })(…)` (C30 failure tags) |
| `fromDuplex` | const | `platform` | `const { readable, writable } = Duplex.toWeb(duplex)` (`Duplex` from `node:stream`); upgrade in place: `const secure = tls.connect({ socket: sock, servername: host }); await once(secure, 'secureConnect')` | Upstream's integration adds batched reads (`chunkSize`), drain-aware writes, STARTTLS-style upgrade and a no-reconnect switch. Batching is the stream's own `highWaterMark`; drain is `pipeTo` or `if (!sock.write(b)) await once(sock, 'drain')`; reconnecting is `retry(connectOp, { times, delay })` around the op that opens the connection (`@better-effect/schedule`). Upgrade failure tag: `TlsUpgradeFailed` (C30) |
| `makeNetChannel` | const | `platform` | `for await (const chunk of sock) handle(chunk)` to read; `sock.write(bytes)` to write; as a transform: `await readable.pipeThrough(transform, { signal }).pipeTo(writable)` | A duplex channel of byte batches in, byte batches out. A `net.Socket` is an `AsyncIterable<Buffer>` and a writable; `@better-effect/stream` operators take the iterable directly (stream error typing: Q-C08-10) |
| `layerNet` | const | `platform` | `await using stack = new AsyncDisposableStack(); const sock = net.connect({ host, port }); stack.defer(() => { sock.destroySoon() }); await run(main, { sock })` | The connection as a `deps` field instead of a layer. `destroySoon` flushes pending writes first, which is what upstream does for an open connection; a never-opened one gets `destroy()` |
| `makeTls` | const | `platform` | `const sock = tls.connect({ host, port, servername: host, ca, signal }); await once(sock, 'secureConnect', { signal: AbortSignal.timeout(5_000) })` | Same shape as `makeNet` with `node:tls` and the `secureConnect` event. Certificate errors reject the `once` wait and map to `SocketOpenFailed` like any other open failure |
| `makeTlsChannel` | const | `platform` | `const { readable, writable } = Duplex.toWeb(tls.connect({ host, port, servername: host }))` | Same as `makeNetChannel` over the TLS socket |
| `layerTls` | const | `platform` | `const sock = tls.connect(opts); stack.defer(() => { sock.destroySoon() }); await run(main, { sock })` | Same as `layerNet`. A test fake is `fakeDeps<{ sock: Pick<Duplex, 'write'> }>(…)` |

## You already have this

**The runtime already does this (`platform`)** (7)

- `NodeSocket.makeNet` → `const sock = net.connect({ host, port, signal }); try { await once(sock, 'connect', { signal: AbortSignal.timeout(5_000) }) } catch (e) { sock.destroy(); throw e }` (`once` from `node:events`)
- `NodeSocket.fromDuplex` → `const { readable, writable } = Duplex.toWeb(duplex)` (`Duplex` from `node:stream`); upgrade in place: `const secure = tls.connect({ socket: sock, servername: host }); await once(secure, 'secureConnect')`
- `NodeSocket.makeNetChannel` → `for await (const chunk of sock) handle(chunk)` to read; `sock.write(bytes)` to write; as a transform: `await readable.pipeThrough(transform, { signal }).pipeTo(writable)`
- `NodeSocket.layerNet` → `await using stack = new AsyncDisposableStack(); const sock = net.connect({ host, port }); stack.defer(() => { sock.destroySoon() }); await run(main, { sock })`
- `NodeSocket.makeTls` → `const sock = tls.connect({ host, port, servername: host, ca, signal }); await once(sock, 'secureConnect', { signal: AbortSignal.timeout(5_000) })`
- `NodeSocket.makeTlsChannel` → `const { readable, writable } = Duplex.toWeb(tls.connect({ host, port, servername: host }))`
- `NodeSocket.layerTls` → `const sock = tls.connect(opts); stack.defer(() => { sock.destroySoon() }); await run(main, { sock })`

**The concept disappears; write this instead (`not-needed`)** (1)

- `NodeSocket.NetSocket` → the variable you already hold: `const sock = net.connect({ host, port })`, then `sock.remoteAddress`, `sock.setNoDelay(true)`; in a server, the `sock` argument of `net.createServer((sock) => …)`

## Use these instead

`NodeSocket`: several hundred lines of listener bookkeeping so a TCP connection can impersonate a service. `net.connect` returns the connection. It always did.

- Nothing to install for the default path: the built-ins named above. Optional:
- [`partysocket`](https://www.npmjs.com/package/partysocket) (MIT): optional: reconnecting WebSocket client when the peer speaks WebSocket rather than raw TCP. Fits because: a drop-in `WebSocket` with the standard events, no runtime of its own.

## Notes and gaps

- No better-effect API is added. The recipe page suggested in C30, "Sockets: use the runtime", covers this module: open with `net.connect` / `tls.connect`, lift the open step with `airlock`, read with `for await`, close with `using` or the op's `signal`.
- Failure tags follow C30 (`SocketOpenFailed { kind }`, `SocketReadFailed`, `SocketWriteFailed`, `SocketCloseError { code, reason }`, `TlsUpgradeFailed`). Upstream folds end-of-stream into an error with a WebSocket-style close code (1000 clean, 1006 abnormal); here the `for await` loop simply ends on a clean close and throws on an abnormal one.
- Deno caveat that upstream works around (its `node:net` shim misbehaves after an explicit `pause()`): not relevant when you do not pause; `for await` and `Duplex.toWeb` manage flow themselves.
- A WebSocket-to-stream bridge in `@better-effect/stream` remains the already-open Q-C30-02; nothing new is asked here.

---
<!-- file: api/packages/platform/node-shared/NodeSocketServer.md -->

# packages/platform/node-shared/NodeSocketServer → better-effect

Upstream purpose: Server side of upstream's socket abstraction for Node: scoped TCP, TLS and WebSocket (`ws` package) listeners that report their bound address, pause each accepted connection until a handler is attached, run one handler fiber per connection, and on shutdown destroy pending connections and close the listener. Also exposes the HTTP upgrade request of a WebSocket connection as a service.

Module disposition: platform → `net.createServer` / `tls.createServer` (and `WebSocketServer` from `ws`, since Node has no built-in WebSocket server) with one op per connection spawned in a `scope` (C30 `socket/SocketServer`)

Package fate: see package summary (`packages/platform/node-shared/index`, stated in C34): not needed. It is upstream's internal package shared by the Node, Bun and Deno bindings; with no bindings there is nothing to share. Only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `IncomingMessage` | class | `not-needed` | the second argument of the `ws` connection event: `wss.on('connection', (ws, req) => { const ip = req.socket.remoteAddress; const auth = req.headers.authorization })` | A service tag carrying the upgrade request into the handler. It is already a parameter; pass what the op needs as an argument (`handle(ws, { ip })`) |
| `make` | const | `platform` | `const server = net.createServer(); server.listen({ port, host }); await once(server, 'listening'); await scope(async (group) => { for await (const [sock] of on(server, 'connection', { signal })) group.spawn(handle(sock)) }, { onExit: 'abort' })` | `on` / `once` from `node:events`; same loop as C30 `SocketServer`. Bound address: `server.address()`. Start-up failure (`EADDRINUSE`) rejects `once` → `ListenFailed` (C30) or simply a defect at start-up (DL-27). Shutdown: the scope aborts the handlers, then `server.close()`; `sock.destroy()` for stragglers |
| `layer` | const | `platform` | `await using stack = new AsyncDisposableStack(); const server = net.createServer(); stack.defer(() => new Promise<void>((r) => server.close(() => r())))` | Scope-bound listener. No server service: the listener is a local in the op that accepts connections |
| `makeTls` | const | `platform` | `const server = tls.createServer({ key, cert }); server.on('tlsClientError', (_e, sock) => sock.destroy()); server.listen(port)`, then the same loop on `'secureConnection'` | Upstream also destroys sockets whose handshake fails; that is the one `tlsClientError` line. Keys come from `@better-effect/config` as `redacted` values and are revealed at this call only |
| `layerTls` | const | `platform` | `stack.defer(() => new Promise<void>((r) => server.close(() => r())))` around the `tls.createServer` listener | Same as `layer` |
| `makeWebSocket` | const | `platform` | `const wss = new WebSocketServer({ port }); await once(wss, 'listening'); await scope(async (group) => { for await (const [ws, req] of on(wss, 'connection', { signal })) group.spawn(handle(ws, req)) }, { onExit: 'abort' })` (`WebSocketServer` from `ws`) | Not strictly a built-in: Node ships a WebSocket client but no server, so `ws` is the pick (MIT, same library upstream wraps). Counted `platform` to stay with C30 `SocketServer`. Handler result → close code is one line: `ws.close(r.kind === 'ok' ? 1000 : 1011)` |
| `layerWebSocket` | const | `platform` | `stack.defer(() => new Promise<void>((r) => { for (const c of wss.clients) c.terminate(); wss.close(() => r()) }))` | Scope-bound WebSocket server: terminate clients, then close. On the same port as HTTP: `@hono/node-ws` (see `packages/platform/node/NodeHttpServer`) |

## You already have this

**The runtime already does this (`platform`)** (6)

- `NodeSocketServer.make` → `const server = net.createServer(); server.listen({ port, host }); await once(server, 'listening'); await scope(async (group) => { for await (const [sock] of on(server, 'connection', { signal })) group.spawn(handle(sock)) }, { onExit: 'abort' })`
- `NodeSocketServer.layer` → `await using stack = new AsyncDisposableStack(); const server = net.createServer(); stack.defer(() => new Promise<void>((r) => server.close(() => r())))`
- `NodeSocketServer.makeTls` → `const server = tls.createServer({ key, cert }); server.on('tlsClientError', (_e, sock) => sock.destroy()); server.listen(port)`, then the same loop on `'secureConnection'`
- `NodeSocketServer.layerTls` → `stack.defer(() => new Promise<void>((r) => server.close(() => r())))` around the `tls.createServer` listener
- `NodeSocketServer.makeWebSocket` → `const wss = new WebSocketServer({ port }); await once(wss, 'listening'); await scope(async (group) => { for await (const [ws, req] of on(wss, 'connection', { signal })) group.spawn(handle(ws, req)) }, { onExit: 'abort' })` (`WebSocketServer` from `ws`)
- `NodeSocketServer.layerWebSocket` → `stack.defer(() => new Promise<void>((r) => { for (const c of wss.clients) c.terminate(); wss.close(() => r()) }))`

**The concept disappears; write this instead (`not-needed`)** (1)

- `NodeSocketServer.IncomingMessage` → the second argument of the `ws` connection event: `wss.on('connection', (ws, req) => { const ip = req.socket.remoteAddress; const auth = req.headers.authorization })`

## Use these instead

`NodeSocketServer`: a service that tells you which address you asked it to listen on.

- Nothing to install for the default path: the built-ins named above. Optional:
- [`ws`](https://www.npmjs.com/package/ws) (MIT): WebSocket server for Node (the one piece the runtime does not ship). Fits because: plain events and callbacks; `on(wss, 'connection', { signal })` turns it into an async iterable.
- [`crossws`](https://www.npmjs.com/package/crossws) (MIT): optional: one WebSocket server API across Node, Bun, Deno and Workers. Fits because: hooks are plain async functions.
- [`@hono/node-ws`](https://www.npmjs.com/package/@hono/node-ws) (MIT): optional: WebSocket routes on the same Hono app as your HTTP routes. Fits because: pairs with the Hono recipe (`airlocks/hono.ts`); handlers are plain callbacks.

## Notes and gaps

- Upstream pauses every accepted connection until a handler subscribes, so no bytes are lost in between. With the loop above the handler is attached in the same tick the connection is delivered, so there is no gap to cover. If you buffer connections before handling them, call `sock.pause()` yourself.
- Per-connection concurrency limit: `semaphore` from `@better-effect/sync` around `group.spawn`, or `server.maxConnections = n`.
- No new questions. Typed listener failure (`ListenFailed`) follows C30.

---
<!-- file: api/packages/platform/node-shared/NodeStdio.md -->

# packages/platform/node-shared/NodeStdio → better-effect

Upstream purpose: Provides upstream's standard-I/O service from the Node process object: the argument list without the runtime and script entries, TTY flags for the three streams, sinks for stdout and stderr that by default do not end the stream, and stdin as a stream that is paused again (not closed) when the consumer is done.

Module disposition: platform → `process.argv`, `process.stdin`, `process.stdout`, `process.stderr` (C11 `Stdio`)

Package fate: see package summary (`packages/platform/node-shared/index`, stated in C34): not needed. It is upstream's internal package shared by the Node, Bun and Deno bindings; with no bindings there is nothing to share. Only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layer` | const | `platform` | `const args = process.argv.slice(2); const input = await text(process.stdin)` (`text` from `node:stream/consumers`); `process.stdout.write(out)`; TTY check: `process.stdout.isTTY === true` | Streaming stdin: `for await (const line of splitLines(process.stdin))` with `@better-effect/stream` (N-C18-01). Piping out with backpressure: `await source.pipeTo(Writable.toWeb(process.stdout), { preventClose: true })` (`preventClose` is upstream's default of not ending stdout). When a test must fake it: `deps: { io: { args: string[]; stdin: ReadableStream<Uint8Array>; stdout: (s: string) => void } }` (C11, same as `BunStdio`) |

## You already have this

**The runtime already does this (`platform`)** (1)

- `NodeStdio.layer` → `const args = process.argv.slice(2); const input = await text(process.stdin)` (`text` from `node:stream/consumers`); `process.stdout.write(out)`; TTY check: `process.stdout.isTTY === true`

## Use these instead

`NodeStdio.layer`: dependency injection for `process.argv`.

- Nothing to install for the default path: the built-ins named above. Optional:
- [`get-stdin`](https://www.npmjs.com/package/get-stdin) (MIT): optional: read all of stdin as a string or buffer, returning empty when stdin is a TTY. Fits because: one promise, no stream type.

## Notes and gaps

- Upstream re-pauses stdin after reading so the process can exit while stdin stays open. With `for await` the iterator's `return()` does the equivalent when the loop ends; if the process still hangs on an open TTY, `process.stdin.pause()` (or `unref()`) is the one-liner.

---
<!-- file: api/packages/platform/node-shared/NodeStream.md -->

# packages/platform/node-shared/NodeStream → better-effect

Upstream purpose: Conversions between Node streams and upstream's stream and channel types: read a `Readable` in batches, write through a `Duplex`, pipe an upstream stream through a Node transform, expose an upstream stream as a `Readable`, and drain a `Readable` into a string, `ArrayBuffer` or `Uint8Array` with an optional byte limit and a dedicated limit error.

Module disposition: platform → nothing to convert: a Node `Readable` is an `AsyncIterable`, which `@better-effect/stream` accepts; `Readable.toWeb` / `Readable.fromWeb` / `Duplex.toWeb` (`node:stream`) and `text` / `arrayBuffer` / `buffer` (`node:stream/consumers`) cover the rest

Package fate: see package summary (`packages/platform/node-shared/index`, stated in C34): not needed. It is upstream's internal package shared by the Node, Bun and Deno bindings; with no bindings there is nothing to share. Only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (11)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `MaxBytesError` | class | `core` | `class BodyTooLarge extends NamedError('BodyTooLarge')<{ maxBytes: number }> {}`, then `return fail(new BodyTooLarge({ maxBytes }))` | An app-declared failure built with `NamedError` from `@better-effect/core` (CC-01: flat tagged failures). Upstream uses a plain `Error` subclass with a `name` field, i.e. the same idea without the declaration in the op's spec |
| `fromReadable` | const | `platform` | `for await (const chunk of readable) { … }`; with operators: `await collect(map(readable, parse))` from `@better-effect/stream`; as a Web stream: `Readable.toWeb(readable)` | `evaluate` (lazy creation) is just creating the stream inside the op. `onError`: `airlock({ classify: toMyError })(…)` around the loop (Q-C08-10). `closeOnDone: false` → `readable.iterator({ destroyOnReturn: false })`. `chunkSize` / `readSize`: `highWaterMark` on the stream, or `batch(src, { size })` (N-C08-05) |
| `fromReadableChannel` | const | `platform` | `readable[Symbol.asyncIterator]()` (pull one chunk: `await it.next()`) | The channel form is the pull-based reader under the stream form. The async iterator is that reader |
| `fromDuplex` | const | `platform` | `const { readable, writable } = Duplex.toWeb(duplex)` | Write side with backpressure: `const w = writable.getWriter(); await w.write(chunk)`. `endOnDone: false` → `pipeTo(writable, { preventClose: true })`. `encoding` → `Buffer.from(str, encoding)` or a `TextEncoderStream` |
| `pipeThroughDuplex` | const | `platform` | `const out = source.pipeThrough(Duplex.toWeb(createGzip()))`; all-Node: `await pipeline(src, createGzip(), dst, { signal })` from `node:stream/promises` | `pipeline` forwards errors and destroys every stage, which is the bookkeeping upstream does by hand. For compression specifically the Web built-in is `new CompressionStream('gzip')` |
| `pipeThroughSimple` | const | `platform` | `source.pipeThrough(Duplex.toWeb(duplex))` | The same call with default options |
| `toReadable` | const | `platform` | `Readable.fromWeb(webStream)`; from an async iterable or generator: `Readable.from(iterable)` | Upstream needs an effect here to capture the caller's services for the recipe. An async iterable captures its closure, so the conversion is a plain function call |
| `toReadableNever` | const | `platform` | `Readable.from(iterable)` | The variant for streams with no service requirements. Same call: there is no requirement channel to be empty |
| `toString` | const | `platform` | `const s = await text(readable)` (`node:stream/consumers`); other encodings: `(await buffer(readable)).toString('latin1')`; with a limit: `let n = 0; const parts: Buffer[] = []; for await (const c of readable) { if ((n += c.length) > max) return fail(new BodyTooLarge({ maxBytes: max })); parts.push(c) }` | Leaving the loop early destroys the stream, which is upstream's `destroyOnOverflow: true`; to keep draining instead (so the peer can finish sending), call `readable.resume()` before returning. Or `raw-body` with `{ limit }` |
| `toArrayBuffer` | const | `platform` | `const ab = await arrayBuffer(readable)` (`node:stream/consumers`) | Same limit loop as `toString` when a byte cap is needed |
| `toUint8Array` | const | `platform` | `const bytes = new Uint8Array(await arrayBuffer(readable))`, or `await buffer(readable)` (a `Buffer` is a `Uint8Array`) | Same limit loop as `toString` when a byte cap is needed. A `Buffer` may share a pooled `ArrayBuffer`; copy with `new Uint8Array(buf)` before transferring it to a worker |

## You already have this

**In `@better-effect/core`** (1)

- `NodeStream.MaxBytesError` → `class BodyTooLarge extends NamedError('BodyTooLarge')<{ maxBytes: number }> {}`, then `return fail(new BodyTooLarge({ maxBytes }))`

**The runtime already does this (`platform`)** (10)

- `NodeStream.fromReadable` → `for await (const chunk of readable) { … }`; with operators: `await collect(map(readable, parse))` from `@better-effect/stream`; as a Web stream: `Readable.toWeb(readable)`
- `NodeStream.fromReadableChannel` → `readable[Symbol.asyncIterator]()` (pull one chunk: `await it.next()`)
- `NodeStream.fromDuplex` → `const { readable, writable } = Duplex.toWeb(duplex)`
- `NodeStream.pipeThroughDuplex` → `const out = source.pipeThrough(Duplex.toWeb(createGzip()))`; all-Node: `await pipeline(src, createGzip(), dst, { signal })` from `node:stream/promises`
- `NodeStream.pipeThroughSimple` → `source.pipeThrough(Duplex.toWeb(duplex))`
- `NodeStream.toReadable` → `Readable.fromWeb(webStream)`; from an async iterable or generator: `Readable.from(iterable)`
- `NodeStream.toReadableNever` → `Readable.from(iterable)`
- `NodeStream.toString` → `const s = await text(readable)` (`node:stream/consumers`); other encodings: `(await buffer(readable)).toString('latin1')`; with a limit: `let n = 0; const parts: Buffer[] = []; for await (const c of readable) { if ((n += c.length) > max) return fail(new BodyTooLarge({ maxBytes: max })); parts.push(c) }`
- `NodeStream.toArrayBuffer` → `const ab = await arrayBuffer(readable)` (`node:stream/consumers`)
- `NodeStream.toUint8Array` → `const bytes = new Uint8Array(await arrayBuffer(readable))`, or `await buffer(readable)` (a `Buffer` is a `Uint8Array`)

## Use these instead

`NodeStream`: eleven exports for crossing a border that `for await` walks across without showing a passport.

- Nothing to install for the default path: the built-ins named above. Optional:
- [`raw-body`](https://www.npmjs.com/package/raw-body) (MIT): optional: read a Node stream fully with a byte `limit` and declared `length`. Fits because: one promise that rejects with a typed `entity.too.large` error, easy to lift with `airlock`.

## Notes and gaps

- `@better-effect/stream` takes `AsyncIterable` and `ReadableStream` as sources (G2), so Node streams need no recipe in either direction. This matches C33 `BunStream` / `BunSink`.
- Byte limits for HTTP bodies belong to the HTTP edge (`bodyLimit` middleware in Hono, `bodyLimit` option in Fastify); the loop above is for non-HTTP streams.
- No gaps and no new questions. Stream error typing stays Q-C08-10.

---
<!-- file: api/packages/platform/node-shared/NodeTerminal.md -->

# packages/platform/node-shared/NodeTerminal → better-effect

Upstream purpose: A process-backed terminal service built on `node:readline`: read a line, read key presses (raw mode is switched on only while a key reader is active, and a configurable predicate ends key input, by default Escape, Ctrl+C or Ctrl+D), report columns and rows and their changes, and write a prompt to stdout. Handles end-of-input so readers do not hang on a closed stdin.

Module disposition: platform → `node:readline/promises` (`createInterface`, `rl.question`), `readline.emitKeypressEvents`, `process.stdout.columns` / `rows` (C11 `Terminal`)

Package fate: see package summary (`packages/platform/node-shared/index`, stated in C34): not needed. It is upstream's internal package shared by the Node, Bun and Deno bindings; with no bindings there is nothing to share. Only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `make` | const | `platform` | `const rl = createInterface({ input: process.stdin, output: process.stdout }); try { const name = await rl.question('Name? ', { signal }) } finally { rl.close() }` | `createInterface` from `node:readline/promises`. Keys: `emitKeypressEvents(process.stdin); process.stdin.setRawMode(true); for await (const [str, key] of on(process.stdin, 'keypress', { signal })) { if (key.name === 'escape' \|\| (key.ctrl && key.name === 'c')) break }`, with `setRawMode(false)` in `finally`. The quit predicate is that `if`. Size: `process.stdout.columns`, `process.stdout.rows`, changes via `process.stdout.on('resize', …)`. End of input rejects or ends the wait; map it to a `NamedError` `InputClosed` when the op must tell it apart |
| `layer` | const | `not-needed` | `deps: { ask: (q: string) => Promise<string> }` wired as `{ ask: (q) => rl.question(q) }` when tests need a fake; otherwise call `rl.question` directly | A port only where it buys a test (C-07); same row as `BunTerminal.layer` R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |

## You already have this

**The runtime already does this (`platform`)** (2)

- `NodeTerminal.make` → `const rl = createInterface({ input: process.stdin, output: process.stdout }); try { const name = await rl.question('Name? ', { signal }) } finally { rl.close() }`
- `NodeTerminal.layer` → `deps: { ask: (q: string) => Promise<string> }` wired as `{ ask: (q) => rl.question(q) }` when tests need a fake; otherwise call `rl.question` directly

## Use these instead

`NodeTerminal`: reference-counted raw mode, for programs that ask one question.

- Nothing to install for the default path: the built-ins named above. Optional:
- [`@clack/prompts`](https://www.npmjs.com/package/@clack/prompts) (MIT): interactive prompts (text, select, confirm, spinner). Fits because: each prompt is one awaited call returning a value or a cancel symbol; wrap with `airlock` when the op must branch on cancel.
- [`@inquirer/prompts`](https://www.npmjs.com/package/@inquirer/prompts) (MIT): interactive prompts with an `AbortSignal` option. Fits because: `await input({ message }, { signal })` cancels with the op.

## Notes and gaps

- CLI prompts as a product area follow C14 (no CLI framework; `citty` + a prompt library; a user-owned cli recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/cli.ts`) vs recipe is Q-C14-01).

---
<!-- file: api/packages/platform/node-shared/NodeWS.md -->

# packages/platform/node-shared/NodeWS → better-effect

Upstream purpose: Re-exports the whole public surface of the third-party `ws` package (WebSocket client and server for Node) under an upstream module name, so the rest of upstream imports it from one place.

Module disposition: platform → the global `WebSocket` for clients (Node 24+); for servers `import { WebSocketServer } from 'ws'`, the library imported by its own name

Package fate: see package summary (`packages/platform/node-shared/index`, stated in C34): not needed. It is upstream's internal package shared by the Node, Bun and Deno bindings; with no bindings there is nothing to share. Only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `*` (star re-export of `ws`) | star-re-export | `platform` | client side needs no import: `new WebSocket(url)` is a global on Node 24+; servers and client options the global lacks: `import { WebSocketServer, type WebSocket } from 'ws'` | Star re-export of the `ws` package: every name it exports (`WebSocket`, `WebSocketServer`, `createWebSocketStream`, option types) is reachable by importing `ws` directly. One row covers them because none belongs to upstream. Recorded `platform` to match the `NodeWS` row on `node-shared/index` (C34); the server half is a library, not a built-in, hence the picks below. Re-exporting someone else's package pins your users to your copy of it; better-effect does not |

## You already have this

**The runtime already does this (`platform`)** (1)

- `NodeWS.*` → client side needs no import: `new WebSocket(url)` is a global on Node 24+; servers and client options the global lacks: `import { WebSocketServer, type WebSocket } from 'ws'`

## Use these instead

`NodeWS`: `export * from 'ws'`. The import path got longer; the library stayed the same.

- Nothing to install for the default path: the built-ins named above. Optional:
- [`ws`](https://www.npmjs.com/package/ws) (MIT): WebSocket server (and client) for Node. Fits because: the library this module re-exports; plain events, MIT.
- [`crossws`](https://www.npmjs.com/package/crossws) (MIT): optional: runtime-neutral WebSocket server hooks. Fits because: plain async functions on Node, Bun, Deno and Workers.

## Notes and gaps

- Rule-covered: the single `*` row stands for the entire `ws` export surface (third-party names, not upstream's).
- Server recipes are in `NodeSocketServer` (this batch) and C30 `socket/SocketServer`.

---
<!-- file: api/packages/platform/node/NodeAddressResolver.md -->

# packages/platform/node/NodeAddressResolver → better-effect

Upstream purpose: Re-exports the shared Node address resolver: a layer that turns host names into socket addresses through the DNS service, including the numeric scope id of link-local IPv6 addresses taken from the machine's network interfaces.

Module disposition: not-needed → nothing to wire: `net.connect({ host })` resolves names itself; `lookup` from `node:dns/promises` (and `os.networkInterfaces()` for IPv6 scope ids) when you want the list; C23 `net/AddressResolver`

Package fate: see package summary (`packages/platform/node/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `*` (star re-export of `@effect/platform-node-shared/NodeAddressResolver`) | star-re-export | `not-needed` | nothing to wire. Addresses: `const addrs = await lookup(host, { all: true })` (`node:dns/promises`); scope id: `networkInterfaces()['eth0']?.find((i) => i.family === 'IPv6')?.scopeid` (`node:os`); or just `net.connect({ host: 'fe80::1%eth0', port })` | Star re-export of `@effect/platform-node-shared/NodeAddressResolver`; its exports are mapped one by one in C34, and this row covers the re-export. It has one export, `layer`, recorded `not-needed` there (and in C23); same here. Lift with `airlock({ classify: toDnsError(host) })(…)` when the op must branch on it. No resolver service; a fake is `deps: { resolve: (host: string) => Promise<string[]> }` |

## You already have this

**The concept disappears; write this instead (`not-needed`)** (1)

- `NodeAddressResolver.*` → nothing to wire. Addresses: `const addrs = await lookup(host, { all: true })` (`node:dns/promises`); scope id: `networkInterfaces()['eth0']?.find((i) => i.family === 'IPv6')?.scopeid` (`node:os`); or just `net.connect({ host: 'fe80::1%eth0', port })`

## Use these instead

`NodeAddressResolver`: a layer for the thing `net.connect({ host })` does on its own.

- [`ipaddr.js`](https://www.npmjs.com/package/ipaddr.js) (MIT): optional: parse and classify IPv4 / IPv6 addresses. Fits because: pure functions over strings, no service.

## Notes and gaps

- Rule-covered: one `*` row for the shared module's single export (`layer`), which C34 maps directly.

---
<!-- file: api/packages/platform/node/NodeChildProcessProxy.md -->

# packages/platform/node/NodeChildProcessProxy → better-effect

Upstream purpose: Re-exports the entry point of upstream's proxy process: a small helper program that, when started by the spawner's proxy layer, launches commands on behalf of the main process and relays their stdio over local sockets. It exists so a large parent process does not pay the cost of spawning directly.

Module disposition: platform → `spawn` from `node:child_process`, called from your own process (C30 `process/ChildProcessSpawner`)

Package fate: see package summary (`packages/platform/node/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `*` (star re-export of `@effect/platform-node-shared/NodeChildProcessProxy`) | star-re-export | `platform` | `const child = spawn('git', ['status'], { signal })` (`node:child_process`). If spawn latency from a very large parent is measured to matter: start one helper early, `const helper = fork(new URL('./spawner.ts', import.meta.url))`, and `helper.send({ file, args })` | Star re-export of `@effect/platform-node-shared/NodeChildProcessProxy`; its exports are mapped one by one in C34, and this row covers the re-export. It has one export, `run`, the helper's main function. better-effect ships no helper process: the default is a direct `spawn`, and the `fork` + IPC pattern above is the platform's version when a profile calls for it. Whether the process-main recipe (`airlocks/main.ts`) gets an exec helper at all is the already-open Q-C30-01 |

## You already have this

**The runtime already does this (`platform`)** (1)

- `NodeChildProcessProxy.*` → `const child = spawn('git', ['status'], { signal })` (`node:child_process`). If spawn latency from a very large parent is measured to matter: start one helper early, `const helper = fork(new URL('./spawner.ts', import.meta.url))`, and `helper.send({ file, args })`

## Use these instead

`NodeChildProcessProxy`: a process whose job is to start processes for a process.

- Nothing to install for the default path: the built-ins named above. Optional:
- [`tinyexec`](https://www.npmjs.com/package/tinyexec) (MIT): small `exec` with `signal`, timeout and async-iterable output. Fits because: argument arrays only, plain promises.
- [`execa`](https://www.npmjs.com/package/execa) (MIT): full-featured process runner (pipes, IPC, template syntax). Fits because: `cancelSignal` takes the op's `signal`; errors carry `exitCode` and `stderr` for a `CommandFailed` tag.

## Notes and gaps

- Rule-covered: one `*` row for the shared module's single export (`run`), which C34 maps directly.

---
<!-- file: api/packages/platform/node/NodeChildProcessSpawner.md -->

# packages/platform/node/NodeChildProcessSpawner → better-effect

Upstream purpose: Re-exports the shared Node implementation of upstream's child-process spawner: launching commands and pipelines with piped or inherited stdio, exit-status tracking, kill with escalation, and the optional proxy-process mode.

Module disposition: platform → `node:child_process` (`spawn`, `promisify(execFile)`) with the op's `signal`; argument arrays, never shell strings (C30)

Package fate: see package summary (`packages/platform/node/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `*` (star re-export of `@effect/platform-node-shared/NodeChildProcessSpawner`) | star-re-export | `platform` | `const { stdout } = await promisify(execFile)('git', ['status', '--short'], { signal })`; streaming: `const child = spawn('git', ['log'], { signal }); for await (const chunk of child.stdout) { … }` | Star re-export of `@effect/platform-node-shared/NodeChildProcessSpawner`; its exports are mapped one by one in C34, and this row covers the re-export. In an op: `airlock({ classify: (e) => new CommandFailed({ file, code: e.code, signal: e.signal, stderr: e.stderr }) })((signal) => …)` (C30 tag). As a port: `type Exec = (file: string, args: string[]) => Op<{ stdout: string; stderr: string }, CommandFailed, {}>`. The shared `layer` row is held `open` under Q-C30-01 in C34 (does the process-main recipe (`airlocks/main.ts`) ship an `exec` helper, with or without a helper-process mode?); this re-export row shows what you write today and adds no question |

## You already have this

**The runtime already does this (`platform`)** (1)

- `NodeChildProcessSpawner.*` → `const { stdout } = await promisify(execFile)('git', ['status', '--short'], { signal })`; streaming: `const child = spawn('git', ['log'], { signal }); for await (const chunk of child.stdout) { … }`

## Use these instead

`NodeChildProcessSpawner`: `spawn`, with a service in front so it can be provided back to you.

- Nothing to install for the default path: the built-ins named above. Optional:
- [`execa`](https://www.npmjs.com/package/execa) (MIT): process runner with pipelines and good error objects. Fits because: `cancelSignal`, argument arrays, promises.
- [`tinyexec`](https://www.npmjs.com/package/tinyexec) (MIT): minimal `exec`. Fits because: tiny, `signal` and timeout options.
- [`nano-spawn`](https://www.npmjs.com/package/nano-spawn) (MIT): minimal `spawn` wrapper with pipes. Fits because: promise plus async iteration over output lines.

## Notes and gaps

- Rule-covered: one `*` row for the shared module's exports, which C34 maps one by one.

---
<!-- file: api/packages/platform/node/NodeClusterHttp.md -->

# packages/platform/node/NodeClusterHttp → better-effect

Upstream purpose: Assembles a complete cluster node for Node over HTTP or WebSocket transport: runner client and (unless client-only) an HTTP server on the configured runner address, runner health by ping or by Kubernetes pod lookup, message and runner storage (in-memory, SQL, or supplied by the caller), sharding config from the environment and a choice of binary or NDJSON RPC serialization.

Module disposition: out-of-scope → no cluster in better-effect (C15 `HttpRunner`, DL-05): a durable-execution platform owns sharding, storage and transport; your service exposes handlers whose bodies are `unwrap(await run(op, deps))`

Package fate: see package summary (`packages/platform/node/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layerK8sHttpClient` | re-export | `out-of-scope` | `const agent = new Agent({ connect: { ca: await readFile('/var/run/secrets/kubernetes.io/serviceaccount/ca.crt') } }); await fetch(url, { dispatcher: agent, headers: { authorization: `Bearer ${token}` }, signal })` (`Agent`, `fetch` from `undici`) | Re-export of `NodeClusterSocket.layerK8sHttpClient` (this batch). An HTTP client that trusts the in-cluster CA when the file exists. Needed only for upstream's pod-based runner health; a typed client is `@kubernetes/client-node` (C15 `K8sHttpClient`) |
| `layer` | const | `out-of-scope` | `restate.serve({ services: [orders], port: 9080 })` (Restate), or `const worker = await Worker.create({ taskQueue: 'orders', activities }); await worker.run()` (Temporal); each handler body is `unwrap(await run(op, deps))` | No runner mesh, shard storage, health layer or serialization switch to assemble. Check the chosen SDK's current entry point; what matters is that handlers are plain async functions. Recipe vs recipe for Temporal is the already-open Q-C31-01 |
| `layerHttpServer` | const | `out-of-scope` | `const server = serve({ fetch: app.fetch, hostname: cfg.HOST, port: cfg.PORT })` from `@hono/node-server`, with `const cfg = unwrap(await run(config(z.object({ HOST: z.string(), PORT: z.pipe(z.string(), z.transform(Number)) }), envSource(process.env)), {}))` | An HTTP server on the runner's listen address, taken from sharding config. The server part is ordinary HTTP serving (C22 → recipe); `Deno.serve` made the Deno sibling `platform` in C33, Node has no fetch-style listener built in. `config(schema, source)` as in the G1 parity table; C33 rows spell the loader `loadConfig`, to normalise at reconciliation; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |

## You already have this

**A recipe (user-owned airlock) over a library (`out-of-scope`, recipe (Q-P3-18))** (1)

- `NodeClusterHttp.layerHttpServer` → `const server = serve({ fetch: app.fetch, hostname: cfg.HOST, port: cfg.PORT })` from `@hono/node-server`, with `const cfg = unwrap(await run(config(z.object({ HOST: z.string(), PORT: z.pipe(z.string(), z.transform(Number)) }), envSource(process.env)), {}))`

**Not our product area; write this instead (`out-of-scope`)** (2)

- `NodeClusterHttp.layerK8sHttpClient` → `const agent = new Agent({ connect: { ca: await readFile('/var/run/secrets/kubernetes.io/serviceaccount/ca.crt') } }); await fetch(url, { dispatcher: agent, headers: { authorization: `Bearer ${token}` }, signal })` (`Agent`, `fetch` from `undici`)
- `NodeClusterHttp.layer` → `restate.serve({ services: [orders], port: 9080 })` (Restate), or `const worker = await Worker.create({ taskQueue: 'orders', activities }); await worker.run()` (Temporal); each handler body is `unwrap(await run(op, deps))`

## Use these instead

`NodeClusterHttp.layer`: one options bag that quietly decides your storage, transport, health checks and wire format. Distributed systems, but make it a function call.

- [`@restatedev/restate-sdk`](https://www.npmjs.com/package/@restatedev/restate-sdk) (MIT): durable handlers and virtual objects over plain HTTP. Fits because: handlers are async functions; call `unwrap(await run(op, deps))` inside.
- [`@temporalio/worker`](https://www.npmjs.com/package/@temporalio/worker) (MIT): durable workflows and activities. Fits because: activities are async functions with a cancellation signal (C31 recipe).
- [`inngest`](https://www.npmjs.com/package/inngest) (Apache-2.0): event-driven durable functions served from your HTTP app. Fits because: mounts on Hono / Fastify routes; steps are async functions.

## Notes and gaps

- Out of scope with a recipe, per C15/C16: suggested docs page "Cluster and actors: bring a durable platform" already exists in those batches; this module adds only the Node entry-point snippets above.
- Typed calls between your own services (not durable): the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) over HTTP (C27).
- No new questions.

---
<!-- file: api/packages/platform/node/NodeClusterSocket.md -->

# packages/platform/node/NodeClusterSocket → better-effect

Upstream purpose: The raw-TCP variant of the cluster node assembly for Node: the same choices of health check, storage, sharding config and serialization as the HTTP variant, with the runner protocol and server on TCP sockets. Also builds an Undici dispatcher that trusts the Kubernetes service-account CA, and a Kubernetes HTTP client on top of it.

Module disposition: out-of-scope → no cluster in better-effect (C16 `SocketRunner`): the durable platform's SDK owns its transport

Package fate: see package summary (`packages/platform/node/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layerClientProtocol` | re-export | `out-of-scope` | `const sock = net.connect({ host, port, signal }); await once(sock, 'connect', { signal: AbortSignal.timeout(1_000) })`, then frames over `Duplex.toWeb(sock)` | Re-export from `@effect/platform-node-shared/NodeClusterSocket` (mapped in C34). One TCP connection per peer with a one-second open timeout, framed by the RPC serialization. For typed calls between your own services use the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) over HTTP (C27) |
| `layerSocketServer` | re-export | `out-of-scope` | `const server = net.createServer(); server.listen({ host, port }); await scope(async (group) => { for await (const [sock] of on(server, 'connection', { signal })) group.spawn(handle(sock)) }, { onExit: 'abort' })` | Re-export from `@effect/platform-node-shared/NodeClusterSocket` (mapped in C34). A TCP listener on the runner address; one op per connection, tied to the scope (C30 `SocketServer`, `node-shared/NodeSocketServer` in this batch). `out-of-scope` to match the shared row in C34 (with a durable platform you do not write this listener at all: `restate.serve({ services, port })`); the Deno sibling in C33 is recorded `platform` with the same snippet, to align at reconciliation |
| `layer` | const | `out-of-scope` | nothing to write: `const client = new Client({ connection: await Connection.connect({ address }) })` (Temporal) and the SDK dials | Full socket-based cluster node. Out of scope with the rest of cluster |
| `layerDispatcherK8s` | const | `out-of-scope` | `const ca = await readFile('/var/run/secrets/kubernetes.io/serviceaccount/ca.crt').catch(() => undefined); const agent = ca ? new Agent({ connect: { ca } }) : new Agent(); stack.defer(() => agent.close())` | Reads the service-account CA if present, otherwise a default agent; destroyed with the scope. `Agent` from `undici`, `readFile` from `node:fs/promises` |
| `layerK8sHttpClient` | const | `out-of-scope` | `const res = await fetch(`https://kubernetes.default.svc/api/v1/namespaces/${ns}/pods?labelSelector=${sel}`, { dispatcher: agent, headers: { authorization: `Bearer ${token}` }, signal }); const pods = await use(decode(PodList)(await res.json()))` | Typed alternative: `const kc = new KubeConfig(); kc.loadFromCluster(); await kc.makeApiClient(CoreV1Api).listNamespacedPod({ namespace: ns, labelSelector: sel })` from `@kubernetes/client-node`. `PodList` is any Standard Schema validator (snippets use valibot) |

## You already have this

**Not our product area; write this instead (`out-of-scope`)** (5)

- `NodeClusterSocket.layerClientProtocol` → `const sock = net.connect({ host, port, signal }); await once(sock, 'connect', { signal: AbortSignal.timeout(1_000) })`, then frames over `Duplex.toWeb(sock)`
- `NodeClusterSocket.layerSocketServer` → `const server = net.createServer(); server.listen({ host, port }); await scope(async (group) => { for await (const [sock] of on(server, 'connection', { signal })) group.spawn(handle(sock)) }, { onExit: 'abort' })`
- `NodeClusterSocket.layer` → nothing to write: `const client = new Client({ connection: await Connection.connect({ address }) })` (Temporal) and the SDK dials
- `NodeClusterSocket.layerDispatcherK8s` → `const ca = await readFile('/var/run/secrets/kubernetes.io/serviceaccount/ca.crt').catch(() => undefined); const agent = ca ? new Agent({ connect: { ca } }) : new Agent(); stack.defer(() => agent.close())`
- `NodeClusterSocket.layerK8sHttpClient` → `const res = await fetch(`https://kubernetes.default.svc/api/v1/namespaces/${ns}/pods?labelSelector=${sel}`, { dispatcher: agent, headers: { authorization: `Bearer ${token}` }, signal }); const pods = await use(decode(PodList)(await res.json()))`

## Use these instead

`NodeClusterSocket`: for when HTTP between your own machines felt too observable.

- [`@temporalio/client`](https://www.npmjs.com/package/@temporalio/client) (MIT): start and signal durable workflows. Fits because: plain async client; lift calls with `airlock`.
- [`@restatedev/restate-sdk`](https://www.npmjs.com/package/@restatedev/restate-sdk) (MIT): durable handlers over HTTP. Fits because: async functions, no custom socket protocol to run.
- [`@kubernetes/client-node`](https://www.npmjs.com/package/@kubernetes/client-node) (Apache-2.0): typed Kubernetes API client (pod lists, watches). Fits because: in-cluster config in one call, promise API.

## Notes and gaps

- Out of scope with the rest of cluster (C15, C16). The Kubernetes rows are kept concrete because "list my sibling pods" is a legitimate need outside any cluster framework.
- No new questions.

---
<!-- file: api/packages/platform/node/NodeCrypto.md -->

# packages/platform/node/NodeCrypto → better-effect

Upstream purpose: Re-exports the shared Node implementation of upstream's cryptography services (secure random, digest, MAC, key derivation, AEAD and plain ciphers, signatures, key agreement, key wrap) and the layer that bundles them.

Module disposition: platform → `globalThis.crypto` (Web Crypto) called directly; `node:crypto` for what Web Crypto lacks (scrypt, `timingSafeEqual`); C17 "Cryptography: use the platform"

Package fate: see package summary (`packages/platform/node/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `*` (star re-export of `@effect/platform-node-shared/NodeCrypto`) | star-re-export | `platform` | `const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data))`; `crypto.getRandomValues(new Uint8Array(32))`; `crypto.randomUUID()`; HMAC check: `await crypto.subtle.verify('HMAC', key, sig, body)`; Node-only: `timingSafeEqual(a, b)`, `await promisify(scrypt)(pw, salt, 64)` from `node:crypto` | Star re-export of `@effect/platform-node-shared/NodeCrypto`; its exports are mapped one by one in C34, and this row covers the re-export. Same mapping as C33 `DenoCrypto`, row by row. Verify returns a boolean and the op decides to `fail`; decrypt and unwrap failures are lifted with `airlock` to a `NamedError` failure (shipping those tags: Q-C17-01). Ambient randomness inside ops: Q-C10-05 |

## You already have this

**The runtime already does this (`platform`)** (1)

- `NodeCrypto.*` → `const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data))`; `crypto.getRandomValues(new Uint8Array(32))`; `crypto.randomUUID()`; HMAC check: `await crypto.subtle.verify('HMAC', key, sig, body)`; Node-only: `timingSafeEqual(a, b)`, `await promisify(scrypt)(pw, salt, 64)` from `node:crypto`

## Use these instead

`NodeCrypto`: nine layers providing a global.

- Nothing to install for the default path: the built-ins named above. Optional:
- [`@noble/hashes`](https://www.npmjs.com/package/@noble/hashes) (MIT): optional: audited pure-JS hashes and KDFs (Argon2, scrypt, BLAKE3) where the platform has none. Fits because: plain functions over `Uint8Array`, no service.

## Notes and gaps

- Rule-covered: one `*` row for the shared module's exports, which C34 maps one by one.

---
<!-- file: api/packages/platform/node/NodeDatagramSocket.md -->

# packages/platform/node/NodeDatagramSocket → better-effect

Upstream purpose: Re-exports the shared Node UDP implementation: opening or adopting a `node:dgram` socket, bind and multicast options, receive buffering, sending to an endpoint, and a layer.

Module disposition: platform → `node:dgram` (`createSocket`, `bind`, `send`, `message` events); C30 `socket/DatagramSocket`

Package fate: see package summary (`packages/platform/node/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `*` (star re-export of `@effect/platform-node-shared/NodeDatagramSocket`) | star-re-export | `platform` | `const sock = createSocket({ type: 'udp4', reuseAddr: true, signal }); sock.bind(41234); for await (const [msg, rinfo] of on(sock, 'message', { signal })) sock.send(msg, rinfo.port, rinfo.address)` (`node:dgram`, `on` from `node:events`) | Star re-export of `@effect/platform-node-shared/NodeDatagramSocket`; its exports are mapped one by one in C34, and this row covers the re-export. Same mapping as C33 `DenoDatagramSocket`. Bounded receive buffer: a `channel({ capacity, overflow: 'drop' })` from `@better-effect/sync` between the listener and the consumer. Failure classes `DatagramSocketOpenError` / `DatagramSocketWriteError` / `DatagramSocketClosedError` (C30) |

## You already have this

**The runtime already does this (`platform`)** (1)

- `NodeDatagramSocket.*` → `const sock = createSocket({ type: 'udp4', reuseAddr: true, signal }); sock.bind(41234); for await (const [msg, rinfo] of on(sock, 'message', { signal })) sock.send(msg, rinfo.port, rinfo.address)` (`node:dgram`, `on` from `node:events`)

## Use these instead

`NodeDatagramSocket`: connectionless networking, now with a lifecycle.

- Nothing to install: the built-ins named above cover it.

## Notes and gaps

- Rule-covered: one `*` row for the shared module's exports, which C34 maps one by one.

---
<!-- file: api/packages/platform/node/NodeDns.md -->

# packages/platform/node/NodeDns → better-effect

Upstream purpose: Re-exports four names from the shared Node DNS implementation: the options type (custom name servers, timeout, tries), the constructor of the DNS service on `node:dns`, a layer with the default resolver and a layer that reads the options from config.

Module disposition: platform → `node:dns/promises` (`resolve4`, `resolveMx`, `lookup`, `Resolver`), lifted with `airlock`; C23 `net/Dns`

Package fate: see package summary (`packages/platform/node/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Options` | re-export | `platform` | `const r = new Resolver({ timeout: 2_000, tries: 2 }); r.setServers(['1.1.1.1', '[2606:4700:4700::1111]:53'])` (`Resolver` from `node:dns/promises`) | Re-export of the shared type (mapped in C34). Name servers are strings at the boundary (C23 `NetAddress`); durations are milliseconds |
| `layer` | re-export | `not-needed` | `import { lookup, resolve4 } from 'node:dns/promises'`; when tests need a fake: `deps: { resolve4: (name: string) => Promise<string[]> }` wired as `{ resolve4 }` | Re-export; `not-needed` as the shared row in C34 (an import, not a layer). A port only where it buys a test (C-07) |
| `layerConfig` | re-export | `package` | `const cfg = unwrap(await run(config(z.object({ DNS_SERVER: z.optional(z.string().check(z.refine((s: string) => z.safeParse(z.union([z.ipv4(), z.ipv6()]), s).success))) }), envSource(process.env)), {})); const r = new Resolver(); if (cfg.DNS_SERVER) r.setServers([cfg.DNS_SERVER])` | Re-export; `package` (`@better-effect/config`) as the shared row in C34. Options from config, validated by a Standard Schema validator (`config(schema, source)` as in the G1 parity table; C33 rows spell the loader `loadConfig`, to normalise at reconciliation) |
| `make` | re-export | `platform` | `const mx = await resolveMx('example.com')`; system resolver (hosts file included): `await lookup(host, { all: true })` | Re-export. In an op: `airlock({ classify: toDnsError(name) })((signal) => { const r = new Resolver(); return queryDns(r, signal, () => r.resolve4(name)); })`. `toDnsError` maps the common resolver codes to a `kind` and keeps the code; `queryDns` cancels the pending query on `signal` abort and needs one `Resolver` per op (both are in the example on `platform/node-shared/NodeDns`, with the reason in the note after it) |

## You already have this

**In another `@better-effect/*` package** (1)

- `NodeDns.layerConfig` → `const cfg = unwrap(await run(config(z.object({ DNS_SERVER: z.optional(z.string().check(z.refine((s: string) => z.safeParse(z.union([z.ipv4(), z.ipv6()]), s).success))) }), envSource(process.env)), {})); const r = new Resolver(); if (cfg.DNS_SERVER) r.setServers([cfg.DNS_SERVER])`

**The runtime already does this (`platform`)** (2)

- `NodeDns.Options` → `const r = new Resolver({ timeout: 2_000, tries: 2 }); r.setServers(['1.1.1.1', '[2606:4700:4700::1111]:53'])` (`Resolver` from `node:dns/promises`)
- `NodeDns.make` → `const mx = await resolveMx('example.com')`; system resolver (hosts file included): `await lookup(host, { all: true })`

**The concept disappears; write this instead (`not-needed`)** (1)

- `NodeDns.layer` → `import { lookup, resolve4 } from 'node:dns/promises'`; when tests need a fake: `deps: { resolve4: (name: string) => Promise<string[]> }` wired as `{ resolve4 }`

## Use these instead

`NodeDns`: the resolver that resolves the resolver.

- Nothing to install for the default path: the built-ins named above. Optional:
- [`dns-packet`](https://www.npmjs.com/package/dns-packet) (MIT): optional: encode and decode raw DNS messages (DoH, unusual record types). Fits because: pure functions over buffers; send with `fetch`.

## Notes and gaps

- The other exports of the shared module (error mapping and record-decoding helpers) are not re-exported by this package and are mapped in C34.

---
<!-- file: api/packages/platform/node/NodeFileSystem.md -->

# packages/platform/node/NodeFileSystem → better-effect

Upstream purpose: Provides upstream's file-system service backed by Node's `fs` APIs (the shared Node implementation, re-typed).

Module disposition: platform → `node:fs/promises` called directly, lifted with `airlock` (C09 `FileSystem`)

Package fate: see package summary (`packages/platform/node/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layer` | const | `platform` | `const text = await readFile(path, { encoding: 'utf8', signal })` from `node:fs/promises`; temp dir with cleanup: `const dir = await mkdtemp(join(tmpdir(), 'job-')); try { … } finally { await rm(dir, { recursive: true, force: true }) }`; watch: `for await (const ev of watch(dir, { signal })) { … }` | In an op: `airlock({ classify: toFsError })((signal) => readFile(p, { signal }))` with `e.code === 'ENOENT'` mapped to a `NamedError` `FileNotFound`. Whether the process-main recipe (`airlocks/main.ts`) ships pre-lifted fs ops and an `FsError` is the already-open Q-C09-03. A test fake: `fakeDeps<{ fs: Pick<typeof import('node:fs/promises'), 'readFile'> }>(…)`. `await using dir = await mkdtempDisposable(…)` on Node 24+ (runtime floor is Node ≥ 24, DL-36) |

## You already have this

**The runtime already does this (`platform`)** (1)

- `NodeFileSystem.layer` → `const text = await readFile(path, { encoding: 'utf8', signal })` from `node:fs/promises`; temp dir with cleanup: `const dir = await mkdtemp(join(tmpdir(), 'job-')); try { … } finally { await rm(dir, { recursive: true, force: true }) }`; watch: `for await (const ev of watch(dir, { signal })) { … }`

## Use these instead

`NodeFileSystem.layer`: so that reading a file can first require a file system.

- Nothing to install for the default path: the built-ins named above. Optional:
- [`chokidar`](https://www.npmjs.com/package/chokidar) (MIT): optional: robust recursive file watching. Fits because: events or async iteration; closes with one call.

## Notes and gaps

- Page: "Files, paths and terminals: use the runtime" shows the upstream `FileSystem` calls beside these.

---
<!-- file: api/packages/platform/node/NodeHttpClient.md -->

# packages/platform/node/NodeHttpClient → better-effect

Upstream purpose: Three interchangeable implementations of upstream's HTTP client for Node: one on `fetch` (re-exported from core), one on Undici with a scoped or process-global dispatcher and default request options held in a fiber reference, and one on `node:http` / `node:https` with a scoped pair of agents. Each comes as constructor, service tag and several layer combinations; the non-fetch clients also handle protocol upgrades.

Module disposition: platform → `fetch` (taken from `deps` when tests fake it); pool, proxy and CA tuning through an Undici `dispatcher`; resilience from `@better-effect/schedule` `retry`, `@better-effect/core` `timeout`, `@better-effect/opentelemetry` `withSpan` (C22 `http/HttpClient`)

Package fate: see package summary (`packages/platform/node/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (23)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Fetch` | re-export | `platform` | `deps: { fetch: typeof fetch }`, wired as `await run(main, { fetch })` | Re-export from upstream core (C22 `FetchHttpClient`). A service tag for "which fetch"; in better-effect it is a `deps` field, present only when a test substitutes it |
| `layerFetch` | re-export | `not-needed` | `const res = await deps.fetch(url, { signal })` | Re-export (C22). The op-level lift to `NetworkError \| HttpStatusError` is the already-open Q-C22-01 R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |
| `RequestInit` | re-export | `platform` | `const myFetch: typeof fetch = (input, init) => fetch(input, { credentials: 'include', ...init })` | Re-export (C22). Default request options are a closure over `fetch`, not ambient state |
| `Dispatcher` | class | `not-needed` | `const agent = new Agent({ connections: 16 })` held in a `const` at the composition root (`Agent` from `undici`) | Service tag for the Undici dispatcher. The agent is a value you pass to `fetch`; nothing to look up |
| `makeDispatcherOptions` | const | `platform` | `await using stack = new AsyncDisposableStack(); const agent = new Agent({ connections: 16, keepAliveTimeout: 10_000, connect: { timeout: 5_000 } }); stack.defer(() => agent.close())` | Scope-bound agent. Upstream calls `destroy()` (drops in-flight requests); `close()` waits for them. Choose per shutdown policy |
| `makeDispatcher` | const | `platform` | `const agent = new Agent()` | The same with default options |
| `layerDispatcherOptions` | const | `platform` | `import { fetch, Agent } from 'undici'; const myFetch = (url: string, init?: RequestInit) => fetch(url, { ...init, dispatcher: agent })`, then `await run(main, { fetch: myFetch })` | Import `fetch` and `Agent` from the same `undici` install so their versions match; the global `fetch` also accepts `dispatcher`, but pairs with Node's bundled copy |
| `layerDispatcher` | const | `platform` | `await run(main, { fetch: (u, i) => fetch(u, { ...i, dispatcher: new Agent() }) })`; usually just `{ fetch }` | Default-options variant. Without tuning needs, skip the agent: the global dispatcher already pools connections |
| `dispatcherLayerGlobal` | const | `platform` | `setGlobalDispatcher(new Agent({ connections: 16 }))` once at start-up; read it with `getGlobalDispatcher()` (both from `undici`) | Uses the process-wide dispatcher without owning its lifetime. Applies to the global `fetch` too when the installed `undici` is compatible with Node's bundled one |
| `UndiciOptions` | const | `platform` | `await request(url, { ...defaults, headersTimeout: 5_000, bodyTimeout: 30_000, signal })` (`request` from `undici`); agent-wide: `new Agent({ headersTimeout: 5_000 })` | A fiber reference with default request options merged into every call. Here defaults are an object you spread, or agent options; no ambient per-fiber state (CC-08) |
| `makeUndici` | const | `platform` | `const res = await fetch(url, { method: 'POST', body: JSON.stringify(input), headers: { 'content-type': 'application/json' }, dispatcher: agent, signal }); if (!res.ok) return fail(new HttpStatusError({ status: res.status }))` | The client itself. Upstream's request model, body conversion and response wrapper are the Fetch `Request` / `Response` (C22). Decoding: `await use(decode(User)(await res.json()))` |
| `layerUndiciNoDispatcher` | const | `platform` | `await run(main, { fetch: myFetch })` with `myFetch` closing over an agent created elsewhere | Client layer that expects a dispatcher from the environment |
| `layerUndici` | const | `platform` | `await run(main, { fetch })` | Client plus default scoped dispatcher: the global `fetch` is exactly that |
| `layerUndiciOptions` | const | `platform` | `const agent = new Agent(opts); stack.defer(() => agent.close()); await run(main, { fetch: (u, i) => fetch(u, { ...i, dispatcher: agent }) })` | Client plus scoped dispatcher with options |
| `HttpAgent` | class | `not-needed` | `const agent = new https.Agent({ keepAlive: true })` held in a `const` | Service tag for a pair of `node:http` / `node:https` agents. Values, not services |
| `HttpAgentOptions` | interface | `platform` | `const opts: https.AgentOptions = { keepAlive: true, maxSockets: 50 }`; Unix socket with Undici: `new Agent({ connect: { socketPath: '/var/run/docker.sock' } })` | `https.AgentOptions` plus a socket path. The platform type is the type |
| `makeAgent` | const | `platform` | `const agent = new https.Agent({ keepAlive: true }); stack.defer(() => agent.destroy())` | Scope-bound agents, destroyed on close |
| `layerAgentOptions` | const | `platform` | `await run(main, { agent: new https.Agent(opts) })` for code that still calls `https.request` | Only relevant if you keep the `node:http` client; with `fetch` there is no agent to provide |
| `layerAgent` | const | `platform` | `await run(main, { agent: https.globalAgent })` | Default-options variant; Node's global agent already keeps connections alive |
| `makeNodeHttp` | const | `platform` | `const res = await fetch(url, { signal })`. If a dependency insists on `node:http`: `const req = https.request(url, { agent, method, headers, signal }); req.end(body); const [res] = await once(req, 'response'); const data = await text(res)` | `once` from `node:events`, `text` from `node:stream/consumers`. Prefer `fetch`; legacy agent-based proxy libraries are the usual reason not to, and Undici's `ProxyAgent` / `EnvHttpProxyAgent` replace most of them |
| `layerNodeHttpNoAgent` | const | `platform` | `await run(main, { fetch })` | Client layer expecting agents from the environment |
| `layerNodeHttp` | const | `platform` | `await run(main, { fetch })` | Client plus default agents |
| `layerNodeHttpOptions` | const | `platform` | `await run(main, { fetch: (u, i) => fetch(u, { ...i, dispatcher: new Agent({ connections: 50 }) }) })` | Client plus agents with options; pool size moves to the Undici agent |

## You already have this

**The runtime already does this (`platform`)** (21)

- `NodeHttpClient.Fetch` → `deps: { fetch: typeof fetch }`, wired as `await run(main, { fetch })`
- `NodeHttpClient.layerFetch` → `const res = await deps.fetch(url, { signal })`
- `NodeHttpClient.RequestInit` → `const myFetch: typeof fetch = (input, init) => fetch(input, { credentials: 'include', ...init })`
- `NodeHttpClient.makeDispatcherOptions` → `await using stack = new AsyncDisposableStack(); const agent = new Agent({ connections: 16, keepAliveTimeout: 10_000, connect: { timeout: 5_000 } }); stack.defer(() => agent.close())`
- `NodeHttpClient.makeDispatcher` → `const agent = new Agent()`
- `NodeHttpClient.layerDispatcherOptions` → `import { fetch, Agent } from 'undici'; const myFetch = (url: string, init?: RequestInit) => fetch(url, { ...init, dispatcher: agent })`, then `await run(main, { fetch: myFetch })`
- `NodeHttpClient.layerDispatcher` → `await run(main, { fetch: (u, i) => fetch(u, { ...i, dispatcher: new Agent() }) })`; usually just `{ fetch }`
- `NodeHttpClient.dispatcherLayerGlobal` → `setGlobalDispatcher(new Agent({ connections: 16 }))` once at start-up; read it with `getGlobalDispatcher()` (both from `undici`)
- `NodeHttpClient.UndiciOptions` → `await request(url, { ...defaults, headersTimeout: 5_000, bodyTimeout: 30_000, signal })` (`request` from `undici`); agent-wide: `new Agent({ headersTimeout: 5_000 })`
- `NodeHttpClient.makeUndici` → `const res = await fetch(url, { method: 'POST', body: JSON.stringify(input), headers: { 'content-type': 'application/json' }, dispatcher: agent, signal }); if (!res.ok) return fail(new HttpStatusError({ status: res.status }))`
- `NodeHttpClient.layerUndiciNoDispatcher` → `await run(main, { fetch: myFetch })` with `myFetch` closing over an agent created elsewhere
- `NodeHttpClient.layerUndici` → `await run(main, { fetch })`
- `NodeHttpClient.layerUndiciOptions` → `const agent = new Agent(opts); stack.defer(() => agent.close()); await run(main, { fetch: (u, i) => fetch(u, { ...i, dispatcher: agent }) })`
- `NodeHttpClient.HttpAgentOptions` → `const opts: https.AgentOptions = { keepAlive: true, maxSockets: 50 }`; Unix socket with Undici: `new Agent({ connect: { socketPath: '/var/run/docker.sock' } })`
- `NodeHttpClient.makeAgent` → `const agent = new https.Agent({ keepAlive: true }); stack.defer(() => agent.destroy())`
- `NodeHttpClient.layerAgentOptions` → `await run(main, { agent: new https.Agent(opts) })` for code that still calls `https.request`
- `NodeHttpClient.layerAgent` → `await run(main, { agent: https.globalAgent })`
- `NodeHttpClient.makeNodeHttp` → `const res = await fetch(url, { signal })`. If a dependency insists on `node:http`: `const req = https.request(url, { agent, method, headers, signal }); req.end(body); const [res] = await once(req, 'response'); const data = await text(res)`
- `NodeHttpClient.layerNodeHttpNoAgent` → `await run(main, { fetch })`
- `NodeHttpClient.layerNodeHttp` → `await run(main, { fetch })`
- `NodeHttpClient.layerNodeHttpOptions` → `await run(main, { fetch: (u, i) => fetch(u, { ...i, dispatcher: new Agent({ connections: 50 }) }) })`

**The concept disappears; write this instead (`not-needed`)** (2)

- `NodeHttpClient.Dispatcher` → `const agent = new Agent({ connections: 16 })` held in a `const` at the composition root (`Agent` from `undici`)
- `NodeHttpClient.HttpAgent` → `const agent = new https.Agent({ keepAlive: true })` held in a `const`

## Use these instead

`NodeHttpClient`: twenty-three exports arranging three ways to not call `fetch`.

- Nothing to install for the default path: the built-ins named above. Optional:
- [`undici`](https://www.npmjs.com/package/undici) (MIT): connection pools, proxies, custom CAs, mocks for `fetch`. Fits because: the engine behind Node's `fetch`; a `dispatcher` is one option on the call.
- [`ky`](https://www.npmjs.com/package/ky) (MIT): optional: small `fetch` wrapper (JSON helpers, hooks, timeouts). Fits because: returns promises, takes `signal`, accepts a custom `fetch`.
- [`@opentelemetry/instrumentation-undici`](https://www.npmjs.com/package/@opentelemetry/instrumentation-undici) (Apache-2.0): client spans for `fetch` and Undici calls. Fits because: standard OpenTelemetry instrumentation; no tracing switch in our API.

## Notes and gaps

- One HTTP client, the platform's. The choice upstream offers between three engines collapses to `fetch`, with Undici options when you need to tune the engine that is already underneath it.
- Client-side protocol upgrades (WebSocket over the HTTP client): `new WebSocket(url, { headers })` on Node 24+ (see `NodeSocket` in this batch).
- Retry, timeout, tracing, rate limit and circuit breaker around a call follow C22: `retry(op, { times, delay, retryIf })`, `timeout(op, ms)` (Q-C08-01), `withSpan('http.getUser', op)`, Q-C22-02 (circuit breaker) and Q-C22-03 (rate limiter) unchanged.
- Test fakes: `fakeDeps<{ fetch: typeof fetch }>({ fetch: async () => Response.json({ id: '1' }) })`, or Undici's `MockAgent`, or `msw`.

---
<!-- file: api/packages/platform/node/NodeHttpIncomingMessage.md -->

# packages/platform/node/NodeHttpIncomingMessage → better-effect

Upstream purpose: An abstract base class that adapts Node's `http.IncomingMessage` to upstream's incoming-message interface: headers, remote address (with an override), and cached body readers for text, JSON, URL-encoded form, raw bytes and a stream, honouring the ambient maximum body size.

Module disposition: platform → the Web `Request` your recipe hands you (`request.json()`, `.text()`, `.formData()`, `.headers`); on a raw `IncomingMessage`, `node:stream/consumers` (C22 `http/HttpIncomingMessage`)

Package fate: see package summary (`packages/platform/node/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `NodeHttpIncomingMessage` | class | `platform` | behind a recipe: `const body = await c.req.json()`; on a raw request: `const body = await json(req)` (`json`, `text`, `arrayBuffer` from `node:stream/consumers`); headers `req.headers['content-type']`; peer `req.socket.remoteAddress`; form `new URLSearchParams(await text(req))` | Body-size cap: `bodyLimit({ maxSize })` middleware (Hono) or the `bodyLimit` option (Fastify) at the edge, instead of an ambient setting. Upstream caches the body so it can be read twice; a `Request` can be read once, so read it at the edge and pass the validated value to the op: `await use(decode(CreateUser)(body))` |

## You already have this

**The runtime already does this (`platform`)** (1)

- `NodeHttpIncomingMessage.NodeHttpIncomingMessage` → behind a recipe: `const body = await c.req.json()`; on a raw request: `const body = await json(req)` (`json`, `text`, `arrayBuffer` from `node:stream/consumers`); headers `req.headers['content-type']`; peer `req.socket.remoteAddress`; form `new URLSearchParams(await text(req))`

## Use these instead

`NodeHttpIncomingMessage`: an abstract class to teach `IncomingMessage` the methods `Request` was born with.

- Nothing to install for the default path: the built-ins named above. Optional:
- [`@hono/node-server`](https://www.npmjs.com/package/@hono/node-server) (MIT): converts `IncomingMessage` to a Web `Request` (and back) for you. Fits because: after it, every handler sees the Fetch API.
- [`raw-body`](https://www.npmjs.com/package/raw-body) (MIT): optional: read a raw Node request body with a byte limit. Fits because: one promise with a typed limit error.

## Notes and gaps

- Ops never see the transport object: the route handler reads and validates, the op receives typed arguments (C22).

---
<!-- file: api/packages/platform/node/NodeHttpPlatform.md -->

# packages/platform/node/NodeHttpPlatform → better-effect

Upstream purpose: The Node flavour of upstream's HTTP platform service: builds lazily opened file responses from a path (with byte ranges, content type from the extension and content length) or from a Web `File` (offset and length), and wires response compression through Node's zlib transforms.

Module disposition: platform → `new Response(stream)` over `createReadStream` / `openAsBlob`, `CompressionStream`; in practice the framework's static-file and compression middleware (C22 `http/HttpPlatform`)

Package fate: see package summary (`packages/platform/node/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `make` | const | `platform` | `app.use('/static/*', serveStatic({ root: './public' }))` (`@hono/node-server/serve-static`); by hand: `return new Response(Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream, { status: 206, headers: { 'content-type': mime.getType(path) ?? 'application/octet-stream', 'content-length': String(end - start + 1) } })` | `createReadStream`'s `end` is inclusive. A Web `File`/`Blob` slice: `new Response(file.slice(offset, offset + length))`; from a path, `await openAsBlob(path)` (`node:fs`, experimental on older Node lines; floor is Node ≥ 24, DL-36). Compression: `app.use(compress())` from `hono/compress`, or `res.body.pipeThrough(new CompressionStream('gzip'))`; Brotli and zstd via `node:zlib` transforms (`Duplex.toWeb(createBrotliCompress())`), see `node-shared/NodeHttpCompression` in C34 |
| `layer` | const | `not-needed` | nothing to provide: `serveStatic` and `compress()` are middleware you register on the app | Bundles the platform service with the file system and ETag generator. ETag is a string from `stat`: `` `W/"${s.size.toString(16)}-${s.mtimeMs.toString(16)}"` `` (C22 `Etag`); static middleware sets it for you |

## You already have this

**The runtime already does this (`platform`)** (1)

- `NodeHttpPlatform.make` → `app.use('/static/*', serveStatic({ root: './public' }))` (`@hono/node-server/serve-static`); by hand: `return new Response(Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream, { status: 206, headers: { 'content-type': mime.getType(path) ?? 'application/octet-stream', 'content-length': String(end - start + 1) } })`

**The concept disappears; write this instead (`not-needed`)** (1)

- `NodeHttpPlatform.layer` → nothing to provide: `serveStatic` and `compress()` are middleware you register on the app

## Use these instead

`NodeHttpPlatform`: a platform service for the platform, so the platform can serve a file.

- Nothing to install for the default path: the built-ins named above. Optional:
- [`@hono/node-server`](https://www.npmjs.com/package/@hono/node-server) (MIT): `serveStatic` middleware for Hono on Node. Fits because: conditional and range requests handled; returns Web `Response`s.
- [`@fastify/static`](https://www.npmjs.com/package/@fastify/static) (MIT): static files for Fastify (ranges, ETag, caching headers). Fits because: plugin registration, no service.
- [`mime`](https://www.npmjs.com/package/mime) (MIT): optional: file extension → content type. Fits because: one pure function.

## Notes and gaps

- Upstream opens the file lazily so a discarded response never opens it. A `Response` built from `createReadStream` opens on first read as well; if you build one and drop it, cancel its body.

---
<!-- file: api/packages/platform/node/NodeHttpServer.md -->

# packages/platform/node/NodeHttpServer → better-effect

Upstream purpose: Runs upstream's HTTP application on a Node `http`, `https` or `http2` server: a scoped server that reports its bound address and shuts down gracefully (stops accepting, waits up to a default 20 seconds, closes lingering HTTP/2 sessions and upgraded sockets), request and upgrade event handlers that run the app per request, optional WebSocket upgrades through `ws`, layer variants (bare, with support services, from config) and a test layer that listens on an ephemeral port with a client pointed at it.

Module disposition: out-of-scope (recipe: airlocks/hono.ts; Q-P3-18 open: disposition word) → the Hono recipe (`airlocks/hono.ts`) (or the Fastify recipe (`airlocks/fastify.ts`)) on the framework's Node listener: `serve({ fetch: app.fetch, port })` from `@hono/node-server`; tests call `app.request()` without a socket (C22 `http/HttpServer`)

Package fate: see package summary (`packages/platform/node/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (9)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Options` | interface | `out-of-scope` | `serve({ fetch: app.fetch, port: 3000, hostname: '127.0.0.1' })`; shutdown budget: `server.close(); setTimeout(() => server.closeAllConnections(), 20_000).unref()` | Listen options plus two shutdown switches and WebSocket options. Listen options are the listener's own; the shutdown budget is two platform calls (`closeAllConnections` exists on `http.Server` since Node 18.2); WebSocket options go to `createNodeWebSocket`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `make` | const | `out-of-scope` | `const server = serve({ fetch: app.fetch, port }, (info) => console.log(`listening on ${info.port}`))`; HTTP/2: `serve({ fetch: app.fetch, createServer: createSecureServer, serverOptions: { key, cert } })` | Scoped server over a server you construct. `serve` returns the Node server, so `server.address()` and `server.close()` are the platform's. With `runMain`: `signal.addEventListener('abort', () => server.close(), { once: true })` in the main op; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `makeHandler` | const | `out-of-scope` | `const listener = getRequestListener(app.fetch); const server = http.createServer(listener)` (`getRequestListener` from `@hono/node-server`) | A `request` event handler for a server you own (for example one shared with another framework). Middleware is `app.use(…)` on the app, not a handler option; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `makeUpgradeHandler` | const | `out-of-scope` | `const { injectWebSocket, upgradeWebSocket } = createNodeWebSocket({ app }); app.get('/ws', upgradeWebSocket(() => ({ onMessage(ev, ws) { ws.send(String(ev.data)) } }))); injectWebSocket(server)` (`@hono/node-ws`) | An `upgrade` event handler. Bare `ws`: `server.on('upgrade', (req, sock, head) => wss.handleUpgrade(req, sock, head, (ws) => wss.emit('connection', ws, req)))` with `new WebSocketServer({ noServer: true })`. Running an op per socket: `scope` + `group.spawn`, as in `node-shared/NodeSocketServer`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `layerServer` | const | `out-of-scope` | `await using stack = new AsyncDisposableStack(); const server = serve({ fetch: app.fetch, port }); stack.defer(() => new Promise<void>((r) => server.close(() => r())))` | Scope-bound server without the support services; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `layerHttpServices` | const | `not-needed` | nothing to provide: file serving, ETag and compression are middleware (`serveStatic`, `etag()`, `compress()`); fs and path are imports | Bundle of the HTTP platform service, ETag generator and the Node service bundle. No layer graph to satisfy (DL-02) |
| `layer` | const | `out-of-scope` | `const app = new Hono(); app.get('/users/:id', (c) => respond(c, getUser(c.req.param('id')))); serve({ fetch: app.fetch, port: 3000 })` | Server plus support services: the whole thing. `respond` stands for the Hono recipe (`airlocks/hono.ts`) op-to-response helper (typed failure → status mapping); its exact name is the already-open Q-C22-04; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `layerConfig` | const | `out-of-scope` | `const cfg = unwrap(await run(config(z.object({ PORT: z.pipe(z.string(), z.transform(Number)), HOST: z.prefault(z.string(), '0.0.0.0') }), envSource(process.env)), {})); serve({ fetch: app.fetch, port: cfg.PORT, hostname: cfg.HOST })` | Listen options from config: read once at the composition root with `@better-effect/config` and a Standard Schema validator (`config(schema, source)` as in the G1 parity table; C33 rows spell the loader `loadConfig`, to normalise at reconciliation); recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `layerTest` | const | `out-of-scope` | `const res = await app.request('/users/1'); expect(res.status).toBe(200)` (no socket); Fastify: `await app.inject({ method: 'GET', url: '/users/1' })` | Upstream starts a real server on port 0 and aims a fetch client at it. When a real socket matters: `const server = serve({ fetch: app.fetch, port: 0 }); const { port } = server.address() as AddressInfo; await fetch(`http://127.0.0.1:${port}/users/1`)`. Op-level tests need no HTTP at all: `await run(getUser('1'), fakeDeps<Deps>(…))`; recipe: airlocks/fastify.ts (Q-P3-18 open: disposition word) |

## You already have this

**A recipe (user-owned airlock) over a library (`out-of-scope`, recipe (Q-P3-18))** (8)

- `NodeHttpServer.Options` → `serve({ fetch: app.fetch, port: 3000, hostname: '127.0.0.1' })`; shutdown budget: `server.close(); setTimeout(() => server.closeAllConnections(), 20_000).unref()`
- `NodeHttpServer.make` → `const server = serve({ fetch: app.fetch, port }, (info) => console.log(`listening on ${info.port}`))`; HTTP/2: `serve({ fetch: app.fetch, createServer: createSecureServer, serverOptions: { key, cert } })`
- `NodeHttpServer.makeHandler` → `const listener = getRequestListener(app.fetch); const server = http.createServer(listener)` (`getRequestListener` from `@hono/node-server`)
- `NodeHttpServer.makeUpgradeHandler` → `const { injectWebSocket, upgradeWebSocket } = createNodeWebSocket({ app }); app.get('/ws', upgradeWebSocket(() => ({ onMessage(ev, ws) { ws.send(String(ev.data)) } }))); injectWebSocket(server)` (`@hono/node-ws`)
- `NodeHttpServer.layerServer` → `await using stack = new AsyncDisposableStack(); const server = serve({ fetch: app.fetch, port }); stack.defer(() => new Promise<void>((r) => server.close(() => r())))`
- `NodeHttpServer.layer` → `const app = new Hono(); app.get('/users/:id', (c) => respond(c, getUser(c.req.param('id')))); serve({ fetch: app.fetch, port: 3000 })`
- `NodeHttpServer.layerConfig` → `const cfg = expectOk(await run(config(z.object({ PORT: z.pipe(z.string(), z.transform(Number)), HOST: z.prefault(z.string(), '0.0.0.0') }), envSource(process.env)), {})); serve({ fetch: app.fetch, port: cfg.PORT, hostname: cfg.HOST })`
- `NodeHttpServer.layerTest` → `const res = await app.request('/users/1'); expect(res.status).toBe(200)` (no socket); Fastify: `await app.inject({ method: 'GET', url: '/users/1' })`

**The concept disappears; write this instead (`not-needed`)** (1)

- `NodeHttpServer.layerHttpServices` → nothing to provide: file serving, ETag and compression are middleware (`serveStatic`, `etag()`, `compress()`); fs and path are imports

## Use these instead

`NodeHttpServer`: thirteen hundred lines to arrive at `(req, res) => …`, the long way round.

- [`@hono/node-server`](https://www.npmjs.com/package/@hono/node-server) (MIT): serve a Hono (or any fetch-style) app on `node:http` / `http2`. Fits because: Web `Request` → `Response`; the Hono recipe (`airlocks/hono.ts`) turns an op's `Result` into the response.
- [`fastify`](https://www.npmjs.com/package/fastify) (MIT): Node-native HTTP framework with schema validation and `inject()` for tests. Fits because: async handlers; the Fastify recipe (`airlocks/fastify.ts`) maps `Result` to replies.
- [`@hono/node-ws`](https://www.npmjs.com/package/@hono/node-ws) (MIT): WebSocket upgrades on the same server and router. Fits because: handlers are plain callbacks; built on `ws`.

## Notes and gaps

- Follows C22 exactly: HTTP serving is a framework's job; better-effect contributes the recipe that turns `Op` results into responses and passes the request's `AbortSignal` into `run` so a client disconnect cancels the op.
- Graceful shutdown is `runMain`'s signal handling plus `server.close()`; telemetry flush ordering at exit is the already-open Q-C24-01.
- Upstream answers requests that arrive during shutdown as unavailable and force-closes after the budget; `server.close()` stops accepting and `closeIdleConnections()` / `closeAllConnections()` cover the rest. `close-with-grace` packages the deadline if you want it.
- No new questions.

---
<!-- file: api/packages/platform/node/NodeHttpServerRequest.md -->

# packages/platform/node/NodeHttpServerRequest → better-effect

Upstream purpose: Two escape hatches that return the underlying Node `IncomingMessage` (or HTTP/2 request) and `ServerResponse` behind upstream's server request object.

Module disposition: out-of-scope (recipe: airlocks/hono.ts; Q-P3-18 open: disposition word) → the framework's own raw accessors: `c.env.incoming` / `c.env.outgoing` (Hono on Node), `request.raw` / `reply.raw` (Fastify)

Package fate: see package summary (`packages/platform/node/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `toIncomingMessage` | const | `out-of-scope` | `const app = new Hono<{ Bindings: HttpBindings }>(); app.get('/', (c) => c.text(c.env.incoming.socket.remoteAddress ?? ''))` (`HttpBindings` from `@hono/node-server`) | With bare `http.createServer((req, res) => …)` it is the `req` parameter. Keep it at the edge; ops take plain values (C22); recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `toServerResponse` | const | `out-of-scope` | `c.env.outgoing` (Hono on Node); `reply.raw` (Fastify) | For libraries that must write to the Node response directly (server-sent events helpers, legacy middleware). Once you write to it, return the framework's "already sent" marker so it does not respond twice; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |

## You already have this

**A recipe (user-owned airlock) over a library (`out-of-scope`, recipe (Q-P3-18))** (2)

- `NodeHttpServerRequest.toIncomingMessage` → `const app = new Hono<{ Bindings: HttpBindings }>(); app.get('/', (c) => c.text(c.env.incoming.socket.remoteAddress ?? ''))` (`HttpBindings` from `@hono/node-server`)
- `NodeHttpServerRequest.toServerResponse` → `c.env.outgoing` (Hono on Node); `reply.raw` (Fastify)

## Use these instead

`NodeHttpServerRequest`: two functions to get back the objects Node gave you in the first place.

- [`@hono/node-server`](https://www.npmjs.com/package/@hono/node-server) (MIT): exposes the Node request and response as `c.env.incoming` / `c.env.outgoing`. Fits because: typed through `HttpBindings`; the rest of the handler stays on the Web `Request`.
- [`fastify`](https://www.npmjs.com/package/fastify) (MIT): `request.raw` / `reply.raw` are the Node objects. Fits because: no conversion step.

## Notes and gaps

- No gaps: every export has a direct replacement above. Nothing skipped, nothing deferred.

---
<!-- file: api/packages/platform/node/NodeMultipart.md -->

# packages/platform/node/NodeMultipart → better-effect

Upstream purpose: Multipart form parsing for Node request bodies: a stream of parts (fields and file streams) from a `Readable` plus headers, a helper that persists file parts to disk within a scope, a conversion from a file part back to a Node `Readable`, and a mapping from parser limit errors to upstream's multipart error reasons.

Module disposition: platform → `await request.formData()` on the Web `Request` your recipe hands you; a streaming parser (`@remix-run/multipart-parser`) for uploads too large to buffer (C22 `http/Multipart`)

Package fate: see package summary (`packages/platform/node/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `stream` | const | `platform` | `const form = await c.req.formData(); const file = form.get('avatar')` (a `File`); streaming from a raw Node request: `for await (const part of parseMultipartRequest(req, { maxFileSize })) { … }` from `@remix-run/multipart-parser/node` | The parser's limit errors are lifted to a `NamedError` failure with `airlock` (C17 error mapping), for example `UploadTooLarge { limit }`; upstream's reasons are too many parts, field too large, file too large, body too large, parse error |
| `persisted` | const | `platform` | `const dir = await mkdtemp(join(tmpdir(), 'up-')); try { for (const [, v] of form) if (v instanceof File) await pipeline(Readable.fromWeb(v.stream()), createWriteStream(join(dir, randomUUID())), { signal }) } finally { await rm(dir, { recursive: true, force: true }) }` | Upstream writes file parts to temp files removed when the scope closes; `try` / `finally` is that scope (`await using dir = await mkdtempDisposable(…)` on Node 24+; floor is Node ≥ 24, DL-36). `pipeline` from `node:stream/promises` |
| `fileToReadable` | const | `platform` | `Readable.fromWeb(file.stream())` (`Readable` from `node:stream`) | A `File` already has `.stream()`, `.arrayBuffer()` and `.text()`; convert only for APIs that insist on a Node stream |

## You already have this

**The runtime already does this (`platform`)** (3)

- `NodeMultipart.stream` → `const form = await c.req.formData(); const file = form.get('avatar')` (a `File`); streaming from a raw Node request: `for await (const part of parseMultipartRequest(req, { maxFileSize })) { … }` from `@remix-run/multipart-parser/node`
- `NodeMultipart.persisted` → `const dir = await mkdtemp(join(tmpdir(), 'up-')); try { for (const [, v] of form) if (v instanceof File) await pipeline(Readable.fromWeb(v.stream()), createWriteStream(join(dir, randomUUID())), { signal }) } finally { await rm(dir, { recursive: true, force: true }) }`
- `NodeMultipart.fileToReadable` → `Readable.fromWeb(file.stream())` (`Readable` from `node:stream`)

## Use these instead

`NodeMultipart`: a stream of parts of a stream, for a form with two fields.

- Nothing to install for the default path: the built-ins named above. Optional:
- [`@remix-run/multipart-parser`](https://www.npmjs.com/package/@remix-run/multipart-parser) (MIT): streaming `multipart/form-data` parser; `/node` entry takes an `IncomingMessage`. Fits because: an async generator: `for await` inside an op, limits as options.
- [`@fastify/multipart`](https://www.npmjs.com/package/@fastify/multipart) (MIT): multipart for Fastify (streams or temp files). Fits because: `request.parts()` is an async iterator; limits are options.
- [`valibot`](https://www.npmjs.com/package/valibot) (MIT): validate the decoded fields. Fits because: Standard Schema, so `decode(schema)(fields)` gives a typed failure.

## Notes and gaps

- Field validation after parsing: `const fields = await use(decode(z.object({ title: z.string() }))(Object.fromEntries(form)))` (any Standard Schema validator; snippets use valibot).
- No better-effect API is added; this module follows C22 `http/Multipart` and C33 `BunMultipart`.

---
<!-- file: api/packages/platform/node/NodeMultipartParser.md -->

# packages/platform/node/NodeMultipartParser → better-effect

Upstream purpose: A Node `Duplex` that wraps upstream's multipart parser: bytes are written in, part objects come out in object mode (fields with their bytes, files as readable streams), with backpressure from the file currently being read and error propagation to it.

Module disposition: platform → the parser's async iterable over a request: `parseMultipartRequest(req, opts)` from `@remix-run/multipart-parser/node`; parts are `File`-like objects (C22 `http/MultipartParser`)

Package fate: see package summary (`packages/platform/node/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Part` | type | `platform` | `type Part = FormDataEntryValue` (that is `string \| File`) after `request.formData()`; in the streaming parser, its `MultipartPart` | Union of field and file-stream. `typeof v === 'string'` is the discriminant; no `name` needed for a two-case platform union |
| `Field` | interface | `platform` | `const title = form.get('title')` (a `string`); streaming: `if (!part.isFile) fields[part.name] = part.text` | A text field: name, content type and bytes. `FormData` has decoded it already |
| `MultipartStream` (interface) | interface | `platform` | `const parts: AsyncIterable<MultipartPart> = parseMultipartRequest(req)` | The event-typed interface of the duplex (declaration-merged with the class). An async iterable needs no event overloads |
| `NodeConfig` | type | `platform` | `{ maxFileSize: 10 * 1024 * 1024, maxHeaderSize: 8 * 1024 }` as the second argument of `parseMultipartRequest`; part-count cap: count in the loop and `return fail(new TooManyParts({ max }))` | Parser limits plus the request headers (the boundary comes from `content-type`; the parser reads it from the request) |
| `MultipartStream` (class) | class | `platform` | `for await (const part of parseMultipartRequest(req, { maxFileSize })) { if (part.isFile) await save(part) }` | The duplex itself. Backpressure comes from awaiting inside the loop: the parser does not read ahead while you are saving a file |
| `make` | const | `platform` | `parseMultipartRequest(req, opts)` | Constructor function for the duplex |
| `FileStream` | class | `platform` | `const file = form.get('avatar') as File; file.stream()`; streaming parser: `await writeFile(dest, part.bytes)` | A readable for one uploaded file with its filename and part info. The platform type is `File` (`name`, `type`, `size`, `stream()`) |

## You already have this

**The runtime already does this (`platform`)** (7)

- `NodeMultipartParser.Part` → `type Part = FormDataEntryValue` (that is `string | File`) after `request.formData()`; in the streaming parser, its `MultipartPart`
- `NodeMultipartParser.Field` → `const title = form.get('title')` (a `string`); streaming: `if (!part.isFile) fields[part.name] = part.text`
- `NodeMultipartParser.MultipartStream` (interface) → `const parts: AsyncIterable<MultipartPart> = parseMultipartRequest(req)`
- `NodeMultipartParser.NodeConfig` → `{ maxFileSize: 10 * 1024 * 1024, maxHeaderSize: 8 * 1024 }` as the second argument of `parseMultipartRequest`; part-count cap: count in the loop and `return fail(new TooManyParts({ max }))`
- `NodeMultipartParser.MultipartStream` (class) → `for await (const part of parseMultipartRequest(req, { maxFileSize })) { if (part.isFile) await save(part) }`
- `NodeMultipartParser.make` → `parseMultipartRequest(req, opts)`
- `NodeMultipartParser.FileStream` → `const file = form.get('avatar') as File; file.stream()`; streaming parser: `await writeFile(dest, part.bytes)`

## Use these instead

`NodeMultipartParser`: a duplex stream that emits streams, in case one level of streaming was not enough.

- Nothing to install for the default path: the built-ins named above. Optional:
- [`@remix-run/multipart-parser`](https://www.npmjs.com/package/@remix-run/multipart-parser) (MIT): streaming multipart parser for Web and Node requests. Fits because: async generator of parts with `.name`, `.filename`, `.mediaType`, `.bytes`, `.text`.
- [`@fastify/multipart`](https://www.npmjs.com/package/@fastify/multipart) (MIT): multipart inside Fastify. Fits because: `for await (const part of request.parts())`.

## Notes and gaps

- `MultipartStream` appears twice in the batch (interface and class, merged upstream); both rows are kept and the ledger distinguishes them by `kind`.
- Property names of the streaming parser's part object are those of `@remix-run/multipart-parser` 1.x; check its README when upgrading.

---
<!-- file: api/packages/platform/node/NodePath.md -->

# packages/platform/node/NodePath → better-effect

Upstream purpose: Provides upstream's path service from `node:path`: the default follows the host OS, and two more force POSIX or Windows rules.

Module disposition: platform → `node:path` (`path`, `path.posix`, `path.win32`); C10 `Path`

Package fate: see package summary (`packages/platform/node/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layer` | const | `not-needed` | `import * as path from 'node:path'` then `path.join(dir, name)` | No service: path functions are pure, so nothing needs faking in tests (C10) R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |
| `layerPosix` | const | `platform` | `import { posix } from 'node:path'` then `posix.join('a', 'b')` | Forces `/` rules on every OS |
| `layerWin32` | const | `platform` | `import { win32 } from 'node:path'` then `win32.join('a', 'b')` | Forces `\` rules on every OS |

## You already have this

**The runtime already does this (`platform`)** (3)

- `NodePath.layer` → `import * as path from 'node:path'` then `path.join(dir, name)`
- `NodePath.layerPosix` → `import { posix } from 'node:path'` then `posix.join('a', 'b')`
- `NodePath.layerWin32` → `import { win32 } from 'node:path'` then `win32.join('a', 'b')`

## Use these instead

`NodePath.layer`: so pure string functions can be dependency-injected.

- Nothing to install for the default path: the built-ins named above. Optional:
- [`pathe`](https://www.npmjs.com/package/pathe) (MIT): optional: `node:path` with forward slashes on every OS. Fits because: same function names, no service.

## Notes and gaps

- File URLs: `fileURLToPath(import.meta.url)` / `pathToFileURL(p)` from `node:url`; `import.meta.dirname` on Node 20.11+.

---
<!-- file: api/packages/platform/node/NodeRedis.md -->

# packages/platform/node/NodeRedis → better-effect

Upstream purpose: Connects upstream's generic Redis service to the `redis` (node-redis) client: one shared client for ordinary commands with a reconnect strategy, a pool of non-reconnecting dedicated connections for blocking or transactional use, a separate connection per pub/sub subscription, an error listener so transient socket errors do not crash the process, all closed with the scope. Also exposes the raw client behind a small service with a promise-lifting helper, and a layer that reads options from config.

Module disposition: package → the Redis recipe package (`@better-effect/redis`, DL-82, DL-83) binds node-redis (`redis`), the same client this module wraps (decided 1 Dec, DL-86, Q-RL-04); `ioredis` is the listed alternative. Each call is lifted with `airlock`

Package fate: see package summary (`packages/platform/node/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `NodeRedis` | class | `package` | `deps: { redis: RedisClientType }` with `const redis = await createClient({ url: process.env.REDIS_URL }).connect()` from `redis` (node-redis, DL-86); a call is `await use(airlock({ classify: (cause) => new RedisFailed({ cause }) })(() => deps.redis.get(key)))` | Upstream's `use(f)` helper is `airlock`. With node-redis: `const client = await createClient({ url }).on('error', (e) => log.warn(e)).connect()`; keep that `error` listener, node-redis rethrows unhandled `error` events. Whether better-effect ships a thin a user-owned redis recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/redis.ts`) is the already-open Q-C25-02 (user-owned: package-or-recipe); working assumption: recipe |
| `layer` | const | `package` | `await using stack = new AsyncDisposableStack(); const redis = await createClient({ url }).connect(); stack.defer(async () => { await redis.close() })`, then pass `{ redis }` in deps | Scope-bound client. A dedicated connection for `BLPOP` / `MULTI` or a subscriber: `const sub = redis.duplicate()`; bound their number with `semaphore` from `@better-effect/sync` (general pool: Q-C10-02). Upstream's pool options (min, max, idle and acquire timeouts) have no counterpart until that question is settled |
| `layerConfig` | const | `package` | `const cfg = unwrap(await run(config(z.object({ REDIS_URL: z.url() }), envSource(process.env)), {})); const redis = await createClient({ url: cfg.REDIS_URL }).connect()` | Config is read once at the composition root with `@better-effect/config` and a Standard Schema validator (`config(schema, source)` as in the G1 parity table; C33 rows spell the loader `loadConfig`, to normalise at reconciliation) |

## You already have this

**Not our product area; write this instead (`out-of-scope`)** (3)

- `NodeRedis.NodeRedis` → `deps: { redis: RedisClientType }` with `const redis = await createClient({ url: process.env.REDIS_URL }).connect()` from `redis` (node-redis, DL-86); a call is `await use(airlock({ classify: (cause) => new RedisFailed({ cause }) })(() => deps.redis.get(key)))`
- `NodeRedis.layer` → `await using stack = new AsyncDisposableStack(); const redis = await createClient({ url }).connect(); stack.defer(async () => { await redis.close() })`, then pass `{ redis }` in deps
- `NodeRedis.layerConfig` → `const cfg = unwrap(await run(config(z.object({ REDIS_URL: z.url() }), envSource(process.env)), {})); const redis = await createClient({ url: cfg.REDIS_URL }).connect()`

## Use these instead

`NodeRedis`: a service that provides a client that you then ask for the client.

- [`redis`](https://www.npmjs.com/package/redis) (MIT): the official node-redis client, the one upstream wraps and the one the Redis recipe package binds (DL-86). Fits because: promise API; `duplicate()` for dedicated connections.
- [`ioredis`](https://www.npmjs.com/package/ioredis) (MIT): the listed alternative (DL-86): cluster, sentinel, pipelines and pub/sub. Fits because: promise API, auto-reconnect.
- [`@upstash/redis`](https://www.npmjs.com/package/@upstash/redis) (MIT): HTTP Redis client for serverless and edge. Fits because: plain `fetch` underneath, nothing to keep open.

## Notes and gaps

- Same fate as C33 `BunRedis` and C25: KV use goes through an app port (`KeyValueStore { get, set(key, value, ttlMs?), delete }`) or the client directly; queues are `bullmq` territory ("Queues and Redis: bring a client library").
- Open, already recorded: Q-C25-02 (a user-owned redis recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/redis.ts`) vs recipe), Q-C10-02 (pool). No new question.

---
<!-- file: api/packages/platform/node/NodeRuntime.md -->

# packages/platform/node/NodeRuntime → better-effect

Upstream purpose: The process entry point for Node: runs one program as the main fiber, interrupts it on SIGINT or SIGTERM, optionally reports the failure, and lets a teardown hook choose the exit code (the process is only force-exited when a signal arrived or the code is non-zero).

Module disposition: new-in-be → `runMain(op, deps, { exitCode? })` from the proposed the process-main recipe (`airlocks/main.ts`) (proposal from P01/C11, reused)

Package fate: see package summary (`packages/platform/node/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `runMain` | const | `new-in-be` | `import { runMain } from './airlocks/main.ts'` then `runMain(main, deps)`. By hand: `const ac = new AbortController(); for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => ac.abort()); const r = await run(main, deps, { signal: ac.signal }); process.exitCode = r.kind === 'ok' ? 0 : 1` | Reuses the accepted `runMain` proposal (P01, C11 `Runtime`); not a new proposal. `disableErrorReporting` → the `report` option; `teardown` → `exitCode` / `onShutdown` (names are the open item recorded in P02 `platform/runtime.mdx`). Setting `process.exitCode` instead of calling `process.exit()` lets pending output flush, which is the behaviour upstream approximates by exiting only when it must. Whether this one function is the tested entry point for Bun and Deno too is Q-C33-01; what failure metadata reaches it is Q-C11-04; who flushes telemetry is Q-C24-01 |

## You already have this

**Proposed better-effect API (existing proposal, reused)** (1)

- `NodeRuntime.runMain` → `import { runMain } from './airlocks/main.ts'` then `runMain(main, deps)`. By hand: `const ac = new AbortController(); for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => ac.abort()); const r = await run(main, deps, { signal: ac.signal }); process.exitCode = r.kind === 'ok' ? 0 : 1`

## Use these instead

`NodeRuntime.runMain`: the one export in this package that does something Node does not already do. It gets to stay.

- [`close-with-grace`](https://www.npmjs.com/package/close-with-grace) (MIT): optional: graceful shutdown hook if you are not using `runMain`. Fits because: one callback with a deadline, no runtime.

## Notes and gaps

- This is the reference implementation site of the proposal: `@effect/platform-node`'s `runMain` is the upstream export that the process-main recipe (`airlocks/main.ts`) `runMain` replaces; the Bun and Deno rows (C33, C34) point at the same function.
- Open, referenced: Q-C33-01, Q-C11-04, Q-C24-01. No new question, no new N-id.

---
<!-- file: api/packages/platform/node/NodeServices.md -->

# packages/platform/node/NodeServices → better-effect

Upstream purpose: A type naming the union of five core platform services (child-process spawner, file system, path, stdio, terminal) and one layer that provides the Node implementation of all five at once.

Module disposition: not-needed → no service bundle: import the `node:` module you use; declare in `deps` only what tests must fake

Package fate: see package summary (`packages/platform/node/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `NodeServices` | type | `not-needed` | `type Deps = { fs: Pick<typeof import('node:fs/promises'), 'readFile' \| 'writeFile'> }`, listing only what the op uses | A union of five service tags. In better-effect deps are a declared object type; there is nothing to union |
| `layer` | const | `not-needed` | `import * as fs from 'node:fs/promises'` then `await run(main, { fs })` | No layer graph (DL-02 spirit: wiring is a function call). In tests: `fakeDeps<Deps>({ fs: { readFile: async () => 'x' } })` |

## You already have this

**The concept disappears; write this instead (`not-needed`)** (2)

- `NodeServices.NodeServices` → `type Deps = { fs: Pick<typeof import('node:fs/promises'), 'readFile' | 'writeFile'> }`, listing only what the op uses
- `NodeServices.layer` → `import * as fs from 'node:fs/promises'` then `await run(main, { fs })`

## Use these instead

`NodeServices.layer`: the line every upstream program must add so that the computer it runs on becomes available to it.

- Nothing to install: the built-ins named above cover it.

## Notes and gaps

- Same rows as C33 `BunServices`.

---
<!-- file: api/packages/platform/node/NodeSink.md -->

# packages/platform/node/NodeSink → better-effect

Upstream purpose: Re-exports the shared Node sink helpers: write an upstream stream into a Node `Writable` with backpressure, an error mapper and a choice of ending the writable when done.

Module disposition: platform → `Writable.toWeb(nodeWritable)` (`node:stream`) as the target of `pipeTo`, or `pipeline` from `node:stream/promises`

Package fate: see package summary (`packages/platform/node/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `*` (star re-export of `@effect/platform-node-shared/NodeSink`) | star-re-export | `platform` | `await source.pipeTo(Writable.toWeb(createWriteStream(path)), { signal })` (`Writable` from `node:stream`); all-Node: `await pipeline(readable, createWriteStream(path), { signal })`; keep the target open: `{ preventClose: true }` | Star re-export of `@effect/platform-node-shared/NodeSink`; its exports are mapped one by one in C34, and this row covers the re-export. A sink is a `WritableStream`; errors reject `pipeTo` and are lifted with `airlock` (same as C33 `BunSink`). `preventClose` is upstream's `endOnDone: false` |

## You already have this

**The runtime already does this (`platform`)** (1)

- `NodeSink.*` → `await source.pipeTo(Writable.toWeb(createWriteStream(path)), { signal })` (`Writable` from `node:stream`); all-Node: `await pipeline(readable, createWriteStream(path), { signal })`; keep the target open: `{ preventClose: true }`

## Use these instead

`NodeSink`: a sink abstraction over the thing already named `Writable`.

- Nothing to install: the built-ins named above cover it.

## Notes and gaps

- Rule-covered: one `*` row for the shared module's exports, which C34 maps one by one.

---
<!-- file: api/packages/platform/node/NodeSocket.md -->

# packages/platform/node/NodeSocket → better-effect

Upstream purpose: Re-exports the shared Node TCP/TLS socket module and adds two Node-specific layers: a WebSocket constructor on Node's global `WebSocket` that forwards request headers alongside subprotocols, and a ready-made WebSocket-backed socket layer for a URL.

Module disposition: platform → the global `WebSocket` (Node 24+ accepts `{ headers, protocols }` as second argument); `node:net` / `node:tls` for TCP (C30 `socket/Socket`)

Package fate: see package summary (`packages/platform/node/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `*` (star re-export of `@effect/platform-node-shared/NodeSocket`) | star-re-export | `platform` | `const sock = net.connect({ host, port, signal }); await once(sock, 'connect'); const { readable, writable } = Duplex.toWeb(sock)` (`node:net`, `node:events`, `node:stream`); TLS: `tls.connect({ host, port, servername: host })` | Star re-export of `@effect/platform-node-shared/NodeSocket`; its exports are mapped one by one in this batch (`packages/platform/node-shared/NodeSocket`), and this row covers the re-export. Same replacement as C30 `socket/Socket` |
| `layerWebSocketConstructor` | const | `not-needed` | `new WebSocket(url, { headers: { authorization: `Bearer ${token}` }, protocols: ['v1'] })` | Node's extension of the standard constructor (an options object instead of the protocols list); with DOM typings loaded that overload is hidden, so a cast may be needed. No constructor service: if a test must fake it, put `connect: (url: string) => WebSocket` in `deps` R-B: layers are not-needed across runtimes (C17 convention); the snippet is the platform call you write instead. |
| `layerWebSocket` | const | `platform` | `const ws = new WebSocket(url); await once(ws, 'open', { signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) })` (`once` from `node:events`), then `ws.send(data)` / `ws.addEventListener('message', …)` | Open timeout, subprotocols and headers are constructor arguments and one `AbortSignal`. Messages as an async iterable: `on(ws, 'message', { signal })`. The C30 recipe `openWebSocket(url)` packages this; a WebSocket-to-stream bridge in `@better-effect/stream` is the already-open Q-C30-02 |

## You already have this

**The runtime already does this (`platform`)** (3)

- `NodeSocket.*` → `const sock = net.connect({ host, port, signal }); await once(sock, 'connect'); const { readable, writable } = Duplex.toWeb(sock)` (`node:net`, `node:events`, `node:stream`); TLS: `tls.connect({ host, port, servername: host })`
- `NodeSocket.layerWebSocketConstructor` → `new WebSocket(url, { headers: { authorization: `Bearer ${token}` }, protocols: ['v1'] })`
- `NodeSocket.layerWebSocket` → `const ws = new WebSocket(url); await once(ws, 'open', { signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) })` (`once` from `node:events`), then `ws.send(data)` / `ws.addEventListener('message', …)`

## Use these instead

`NodeSocket.layerWebSocketConstructor`: a service that provides `new`.

- Nothing to install for the default path: the built-ins named above. Optional:
- [`partysocket`](https://www.npmjs.com/package/partysocket) (MIT): optional: reconnecting `WebSocket` client. Fits because: same events and methods as the platform class.
- [`ws`](https://www.npmjs.com/package/ws) (MIT): only where a WebSocket server (or client options the global lacks) is needed. Fits because: plain events, no runtime.

## Notes and gaps

- No socket service type in better-effect; a connection is a value created inside an op and released with `using` or the op's `signal` (C30).
- Rule-covered: the `*` row stands for the eight exports of `node-shared/NodeSocket`, each mapped in this batch.

---
<!-- file: api/packages/platform/node/NodeSocketServer.md -->

# packages/platform/node/NodeSocketServer → better-effect

Upstream purpose: Re-exports the shared Node socket-server module: scoped TCP, TLS and `ws`-backed WebSocket listeners that run one handler per connection.

Module disposition: platform → `net.createServer` / `tls.createServer` (and `WebSocketServer` from `ws`) with one op per connection spawned in a `scope` (C30 `socket/SocketServer`)

Package fate: see package summary (`packages/platform/node/index`): not needed; only `runMain` survives, in the process-main recipe (`airlocks/main.ts`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `*` (star re-export of `@effect/platform-node-shared/NodeSocketServer`) | star-re-export | `platform` | `const server = net.createServer(); server.listen(port); await once(server, 'listening'); await scope(async (group) => { for await (const [sock] of on(server, 'connection', { signal })) group.spawn(handle(sock)) }, { onExit: 'abort' })`; WebSocket: the same loop over `new WebSocketServer({ port })` from `ws` | Star re-export of `@effect/platform-node-shared/NodeSocketServer`; its exports are mapped one by one in this batch (`packages/platform/node-shared/NodeSocketServer`), and this row covers the re-export. `group.spawn` ties each connection handler to the server's scope, so shutdown aborts them (CC-02) |

## You already have this

**The runtime already does this (`platform`)** (1)

- `NodeSocketServer.*` → `const server = net.createServer(); server.listen(port); await once(server, 'listening'); await scope(async (group) => { for await (const [sock] of on(server, 'connection', { signal })) group.spawn(handle(sock)) }, { onExit: 'abort' })`; WebSocket: the same loop over `new WebSocketServer({ port })` from `ws`

## Use these instead

`NodeSocketServer`: the re-export of the wrapper of `createServer`.

- Nothing to install for the default path: the built-ins named above. Optional:
- [`ws`](https://www.npmjs.com/package/ws) (MIT): WebSocket server for Node. Fits because: plain events; `on(wss, 'connection', { signal })` makes it an async iterable.
- [`crossws`](https://www.npmjs.com/package/crossws) (MIT): optional: one WebSocket server API across runtimes. Fits because: hooks are plain async functions.

## Notes and gaps

- Rule-covered: the `*` row stands for the seven exports of `node-shared/NodeSocketServer`, each mapped in this batch.

---
<!-- file: api/packages/platform/node/index.md -->

# packages/platform/node/index → better-effect

Upstream purpose: Barrel of `@effect/platform-node`: one namespace per module, covering Node implementations of upstream's platform services (file system, path, stdio, terminal, child processes, workers, TCP/TLS/UDP/WebSocket sockets, DNS, crypto, HTTP client and server, multipart, Redis, cluster transports), the Node stream conversions, and the process entry point.

Module disposition: not-needed → no package: `node:` built-ins and Web APIs called directly from op bodies; `runMain` from the process-main recipe (`airlocks/main.ts`)

Package fate: not needed. There is no `@better-effect/platform-node`: Node's `node:` built-ins and Web APIs (`fetch`, `WebSocket`, Web Streams, Web Crypto, `AbortSignal`) are called directly from op bodies, and anything a test must fake is a field in the op's declared `deps` (C-02, C-03, DL-03). The one surviving export is `runMain`, which is the already-proposed `runMain(op, deps, { exitCode? })` in the process-main recipe (`airlocks/main.ts`) (P01, C11; reused, not a new proposal). HTTP serving goes to the framework recipes (the Hono recipe (`airlocks/hono.ts`), the Fastify recipe (`airlocks/fastify.ts`); C22), Redis to an app port or a client library (C25), cluster transports are out of scope (C15, C16). Same fate as `@effect/platform-bun` and `-deno` (C33) and `-browser`. Stated once, here

## Exports (29)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `NodeAddressResolver` | namespace-re-export | `not-needed` | nothing to wire: `const addrs = await lookup(host, { all: true })` from `node:dns/promises` | See `NodeAddressResolver` (this batch; underlying module in C34). C23 `net/AddressResolver` |
| `NodeChildProcessProxy` | namespace-re-export | `platform` | `const child = spawn('git', ['status'], { signal })` from `node:child_process`, straight from your own process | See `NodeChildProcessProxy` (this batch; underlying module in C34) |
| `NodeChildProcessSpawner` | namespace-re-export | `platform` | `const { stdout } = await promisify(execFile)('git', ['status', '--short'], { signal })` | See `NodeChildProcessSpawner` (this batch; underlying module in C34). C30 `process/ChildProcessSpawner`; kill-with-deadline helper: Q-C30-01 |
| `NodeClusterHttp` | namespace-re-export | `out-of-scope` | `restate.serve({ services: [orders], port: 9080 })` or a Temporal `Worker.create({ taskQueue, activities })`; each handler body is `unwrap(await run(op, deps))` | See `NodeClusterHttp`. Cluster is out of scope (C15 `HttpRunner`, DL-05) |
| `NodeClusterSocket` | namespace-re-export | `out-of-scope` | nothing to write: the durable platform's SDK owns its transport (`new Client({ connection })` for Temporal) | See `NodeClusterSocket`. C16 `SocketRunner` |
| `NodeCrypto` | namespace-re-export | `platform` | `await crypto.subtle.digest('SHA-256', data)`, `crypto.getRandomValues(new Uint8Array(16))`, `crypto.randomUUID()` | See `NodeCrypto` (this batch; underlying module in C34). C17 "Cryptography: use the platform" |
| `NodeDatagramSocket` | namespace-re-export | `platform` | `const sock = createSocket('udp4'); sock.bind(41234)` from `node:dgram` | See `NodeDatagramSocket` (this batch; underlying module in C34). C30 `socket/DatagramSocket` |
| `NodeDns` | namespace-re-export | `platform` | `await resolve4('example.com')` from `node:dns/promises` | See `NodeDns`. C23 `net/Dns` |
| `NodeFileSystem` | namespace-re-export | `platform` | `await readFile(path, { encoding: 'utf8', signal })` from `node:fs/promises` | See `NodeFileSystem`. C09 `FileSystem` (pre-lifted fs ops: Q-C09-03) |
| `NodeHttpClient` | namespace-re-export | `platform` | `const res = await fetch(url, { signal })` | See `NodeHttpClient`. C22 (fetch lift helper: Q-C22-01) |
| `NodeHttpIncomingMessage` | namespace-re-export | `platform` | `const body = await json(req)` from `node:stream/consumers`; behind a recipe: `await c.req.json()` on the Web `Request` | See `NodeHttpIncomingMessage` |
| `NodeHttpPlatform` | namespace-re-export | `platform` | `return new Response(Readable.toWeb(createReadStream(path)))`; in practice `serveStatic({ root: './public' })` | See `NodeHttpPlatform`. C22 file responses |
| `NodeHttpServer` | namespace-re-export | `out-of-scope` | `const app = new Hono(); app.get('/users/:id', (c) => respond(c, getUser(c.req.param('id')))); serve({ fetch: app.fetch, port: 3000 })` with the Hono recipe (`airlocks/hono.ts`) and `@hono/node-server` | See `NodeHttpServer`. C22 fate (http → platform fetch + recipes). `respond` stands for the recipe's op-to-response helper, whose exact name is Q-C22-04; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `NodeHttpServerRequest` | namespace-re-export | `out-of-scope` | `c.env.incoming` / `c.env.outgoing` (Hono on Node with `HttpBindings`); `request.raw` / `reply.raw` in Fastify | See `NodeHttpServerRequest`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `NodeMultipart` | namespace-re-export | `platform` | `const form = await request.formData()` | See `NodeMultipart`. C22 `http/Multipart` |
| `NodeMultipartParser` | namespace-re-export | `platform` | `for await (const part of parseMultipartRequest(req, { maxFileSize })) { … }` from `@remix-run/multipart-parser/node` | See `NodeMultipartParser` |
| `NodePath` | namespace-re-export | `platform` | `import * as path from 'node:path'` | See `NodePath`. C10 `Path` |
| `NodeRedis` | namespace-re-export | `out-of-scope` | `const redis = new Redis(process.env.REDIS_URL)` from `ioredis`, passed in `deps` | See `NodeRedis`. C25; recipe vs recipe is Q-C25-02 |
| `NodeRuntime` | namespace-re-export | `new-in-be` | `runMain(main, deps)` from the process-main recipe (`airlocks/main.ts`) (existing proposal, reused) | See `NodeRuntime`. Q-C33-01 (one entry point for Node, Bun and Deno?) |
| `NodeServices` | namespace-re-export | `not-needed` | import what you use; `deps` lists only what tests fake | See `NodeServices` |
| `NodeSink` | namespace-re-export | `platform` | `await source.pipeTo(Writable.toWeb(createWriteStream(path)), { signal })` | See `NodeSink` (this batch; underlying module in C34) |
| `NodeSocket` | namespace-re-export | `platform` | `net.connect({ host, port, signal })`; WebSocket: `new WebSocket(url)` | See `NodeSocket`. C30 `socket/Socket` |
| `NodeSocketServer` | namespace-re-export | `platform` | `net.createServer()` plus `for await (const [sock] of on(server, 'connection', { signal })) group.spawn(handle(sock))` | See `NodeSocketServer`. C30 `socket/SocketServer` |
| `NodeStdio` | namespace-re-export | `platform` | `process.argv.slice(2)`, `process.stdin`, `process.stdout.write(out)` | Node-package module converted in C40; shared implementation `node-shared/NodeStdio` is in this batch |
| `NodeStream` | namespace-re-export | `platform` | `for await (const chunk of readable)`; `Readable.toWeb(readable)` / `Readable.fromWeb(webStream)` | Node-package module converted in C40; shared implementation `node-shared/NodeStream` is in this batch |
| `NodeTerminal` | namespace-re-export | `platform` | `createInterface({ input: process.stdin, output: process.stdout })` from `node:readline/promises` | Node-package module converted in C40; shared implementation `node-shared/NodeTerminal` is in this batch |
| `NodeWorker` | namespace-re-export | `platform` | `new Worker(new URL('./worker.ts', import.meta.url), { workerData })` from `node:worker_threads` | Module converted in C40. C30 workers → platform; pools are the already-open Q-C10-02 (`tinypool` / `piscina` today) |
| `NodeWorkerRunner` | namespace-re-export | `platform` | `parentPort!.on('message', async (job) => parentPort!.postMessage(await run(handle(job), deps)))` | Module converted in C40. Typed calls across the port: oRPC `message-port` transport (C27) |
| `NodeWS` | namespace-re-export | `platform` | `new WebSocket(url)` (global on Node 24+); servers: `import { WebSocketServer } from 'ws'` | Module converted in C40; shared re-export `node-shared/NodeWS` is in this batch. Import the library by its own name |

## You already have this

**Proposed better-effect API (existing proposal, reused)** (1)

- `NodeRuntime` → `runMain(main, deps)` from the process-main recipe (`airlocks/main.ts`) (existing proposal, reused)

**The runtime already does this (`platform`)** (21)

- `NodeChildProcessProxy` → `const child = spawn('git', ['status'], { signal })` from `node:child_process`, straight from your own process
- `NodeChildProcessSpawner` → `const { stdout } = await promisify(execFile)('git', ['status', '--short'], { signal })`
- `NodeCrypto` → `await crypto.subtle.digest('SHA-256', data)`, `crypto.getRandomValues(new Uint8Array(16))`, `crypto.randomUUID()`
- `NodeDatagramSocket` → `const sock = createSocket('udp4'); sock.bind(41234)` from `node:dgram`
- `NodeDns` → `await resolve4('example.com')` from `node:dns/promises`
- `NodeFileSystem` → `await readFile(path, { encoding: 'utf8', signal })` from `node:fs/promises`
- `NodeHttpClient` → `const res = await fetch(url, { signal })`
- `NodeHttpIncomingMessage` → `const body = await json(req)` from `node:stream/consumers`; behind a recipe: `await c.req.json()` on the Web `Request`
- `NodeHttpPlatform` → `return new Response(Readable.toWeb(createReadStream(path)))`; in practice `serveStatic({ root: './public' })`
- `NodeMultipart` → `const form = await request.formData()`
- `NodeMultipartParser` → `for await (const part of parseMultipartRequest(req, { maxFileSize })) { … }` from `@remix-run/multipart-parser/node`
- `NodePath` → `import * as path from 'node:path'`
- `NodeSink` → `await source.pipeTo(Writable.toWeb(createWriteStream(path)), { signal })`
- `NodeSocket` → `net.connect({ host, port, signal })`; WebSocket: `new WebSocket(url)`
- `NodeSocketServer` → `net.createServer()` plus `for await (const [sock] of on(server, 'connection', { signal })) group.spawn(handle(sock))`
- `NodeStdio` → `process.argv.slice(2)`, `process.stdin`, `process.stdout.write(out)`
- `NodeStream` → `for await (const chunk of readable)`; `Readable.toWeb(readable)` / `Readable.fromWeb(webStream)`
- `NodeTerminal` → `createInterface({ input: process.stdin, output: process.stdout })` from `node:readline/promises`
- `NodeWorker` → `new Worker(new URL('./worker.ts', import.meta.url), { workerData })` from `node:worker_threads`
- `NodeWorkerRunner` → `parentPort!.on('message', async (job) => parentPort!.postMessage(await run(handle(job), deps)))`
- `NodeWS` → `new WebSocket(url)` (global on Node 24+); servers: `import { WebSocketServer } from 'ws'`

**A recipe (user-owned airlock) over a library (`out-of-scope`, recipe (Q-P3-18))** (2)

- `NodeHttpServer` → `const app = new Hono(); app.get('/users/:id', (c) => respond(c, getUser(c.req.param('id')))); serve({ fetch: app.fetch, port: 3000 })` with the Hono recipe (`airlocks/hono.ts`) and `@hono/node-server`
- `NodeHttpServerRequest` → `c.env.incoming` / `c.env.outgoing` (Hono on Node with `HttpBindings`); `request.raw` / `reply.raw` in Fastify

**The concept disappears; write this instead (`not-needed`)** (2)

- `NodeAddressResolver` → nothing to wire: `const addrs = await lookup(host, { all: true })` from `node:dns/promises`
- `NodeServices` → import what you use; `deps` lists only what tests fake

**Not our product area; write this instead (`out-of-scope`)** (3)

- `NodeClusterHttp` → `restate.serve({ services: [orders], port: 9080 })` or a Temporal `Worker.create({ taskQueue, activities })`; each handler body is `unwrap(await run(op, deps))`
- `NodeClusterSocket` → nothing to write: the durable platform's SDK owns its transport (`new Client({ connection })` for Temporal)
- `NodeRedis` → `const redis = new Redis(process.env.REDIS_URL)` from `ioredis`, passed in `deps`

## Use these instead

`@effect/platform-node`: twenty-nine namespaces whose shared purpose is to stand between you and the standard library you already have installed. It is called Node.

- [`@hono/node-server`](https://www.npmjs.com/package/@hono/node-server) (MIT): serve a fetch-style app on `node:http` (and `http2`). Fits because: Web `Request` in, `Response` out; pairs with the Hono recipe (`airlocks/hono.ts`).
- [`undici`](https://www.npmjs.com/package/undici) (MIT): connection pools, proxies and custom CAs for `fetch`. Fits because: it is the library behind Node's own `fetch`; `dispatcher` is one option, not a service.
- [`close-with-grace`](https://www.npmjs.com/package/close-with-grace) (MIT): optional: graceful shutdown hook if you are not using `runMain`. Fits because: one callback with a deadline, no runtime.

## Notes and gaps

- Package fate stated here: `@effect/platform-node` is not needed. Of its 29 namespaces, 21 are `platform`, 2 `recipe` (HTTP server pieces, per C22), 3 `out-of-scope` (two cluster transports, Redis), 2 `not-needed` (service bundle, address-resolver layer) and 1 `new-in-be` (`runMain`, a reused proposal).
- Open, referenced not re-asked: Q-C33-01 (is `runMain` the single entry point for Node, Bun and Deno, and is there a package at all? No: no per-platform packages (DL-05)?), Q-C30-01 (exec helper in the process-main recipe (`airlocks/main.ts`) vs recipe), Q-C30-02 (WebSocket bridge in `@better-effect/stream`), Q-C09-03 (`FsError` and pre-lifted fs ops in the process-main recipe (`airlocks/main.ts`)), Q-C10-02 (pools), Q-C24-01 (who flushes telemetry at exit), Q-C22-01 / Q-C22-04 (fetch lift helper, recipe response helper name), Q-C25-02 (a user-owned redis recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/redis.ts`) vs recipe).
- User-owned and still open: the Node runtime floor (H1 §6). Upstream requires Node >= 22.19; snippets here that need something newer say so on the row.
- Docs: the modules of this package feed the existing pages "Files, paths and terminals: use the runtime", "Running ops", and the C30 suggestions "Sockets: use the runtime" and "Workers: use the runtime". No page is dropped.
