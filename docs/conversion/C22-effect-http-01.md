# Conversion bundle C22-effect-http-01 (effect/http (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/effect/http/Cookies.md -->

# packages/effect/http/Cookies → better-effect

Upstream purpose: An immutable cookie collection keyed by name, domain and path, with validated construction, parsing of `Cookie` and `Set-Cookie` headers, serialization back to both, expiry helpers, and a small client-side jar (store what a URL set, pick what to send to a URL).

Module disposition: platform → request cookies are a `Record<string, string | undefined>`; header strings come from the `cookie` package or your framework's cookie helpers; a client jar is `tough-cookie`

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (33)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `isCookies` | const | `not-needed` | Nothing to write: `const cookies: Record<string, string \| undefined> = parseCookie(req.headers.get('cookie') ?? '')` | Brand checks exist because upstream values are opaque; a plain object or a platform class needs none |
| `Cookies` | interface | `platform` | `type Cookies = Record<string, string \| undefined>` for reading; `SetCookie[]` (type from `cookie`) for writing | Two plain shapes, one per direction, instead of one collection that serializes both ways |
| `Cookie` | interface | `standard` | `import type { SetCookie } from 'cookie'`: `{ name, value, domain?, path?, maxAge?, expires?, httpOnly?, secure?, sameSite?, partitioned?, priority? }` | RFC 6265 attribute set as a plain object |
| `isCookie` | const | `not-needed` | Nothing to write; `typeof x === 'object' && x !== null && 'name' in x && 'value' in x` if you truly hold an `unknown` | Brand checks exist because upstream values are opaque; a plain object or a platform class needs none |
| `CookiesErrorReason` | class | `not-needed` | `class InvalidCookie extends NamedError('InvalidCookie')<{ field: 'name' \| 'value' \| 'domain' \| 'path' \| 'maxAge'; cause?: unknown }> {}` only if cookie fields come from user input | A reason is a field on a flat `NamedError` failure (CONVENTIONS: flat unions) |
| `CookiesError` | class | `core` | `try { return stringifySetCookie(c) } catch (cause) { return fail(new InvalidCookie({ field: 'name', cause })) }` | For cookies you wrote in source, a bad name is a defect: let `stringifySetCookie` throw (DL-27) |
| `isCookiesError` | const | `platform` | `e instanceof InvalidCookie`, or `e.name === 'InvalidCookie'` | `name` narrows a `NamedError` union |
| `fromReadonlyRecord` | const | `platform` | `const list: SetCookie[] = Object.values(byName)` | A record of cookies is already iterable through `Object.values` |
| `fromIterable` | const | `platform` | `const list: SetCookie[] = [...cookies]` | Spread |
| `fromSetCookie` | const | `standard` | `const list = res.headers.getSetCookie().map((h) => parseSetCookie(h))` | `Headers.getSetCookie()` is the Fetch Standard accessor; `parseSetCookie` is from `cookie` |
| `empty` | const | `platform` | `const cookies: SetCookie[] = []` | An empty array, available since 1995 |
| `isEmpty` | const | `platform` | `cookies.length === 0` | Array length |
| `makeCookie` | function | `core` | `const c: SetCookie = { name: 'sid', value: id, httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 3600 }`; validate untrusted names with `/^[\w!#$%&'*+.^`\|~-]+$/.test(name) \|\| fail(new InvalidCookie({ field: 'name' }))` | An object literal; validation only matters when the fields are not literals |
| `makeCookieUnsafe` | const | `platform` | `const c: SetCookie = { name: 'sid', value: id, httpOnly: true }` | `stringifySetCookie` throws on an invalid name when you serialize, which is the unsafe behaviour |
| `setCookie` | const | `platform` | `const next = [...cookies.filter((c) => !(c.name === nc.name && c.domain === nc.domain && c.path === nc.path)), nc]` | Replace-by-identity as a filter plus append. On a server: `setCookie(c, 'sid', id, opts)` from `hono/cookie` |
| `setAllCookie` | const | `platform` | `const key = (c: SetCookie) => [c.name, c.domain, c.path].join('\|'); const next = [...new Map([...cookies, ...more].map((c) => [key(c), c])).values()]` | A `Map` keyed by name, domain and path dedupes with last-wins |
| `merge` | const | `platform` | `const merged = [...new Map([...a, ...b].map((c) => [key(c), c])).values()]` | Same `Map` trick; entries of `b` win |
| `remove` | const | `platform` | `const next = cookies.filter((c) => c.name !== 'sid')` | `filter` |
| `get` | const | `platform` | `const c = cookies.find((c) => c.name === 'sid')` | `undefined` when absent (optional = `T \| undefined`) |
| `getValue` | const | `platform` | `const sid = parseCookie(req.headers.get('cookie') ?? '').sid`; in Hono `getCookie(c, 'sid')` | `parseCookie` already percent-decodes values |
| `set` | const | `platform` | `const next = [...cookies, { name: 'sid', value: id, path: '/' }]`; in Hono `setCookie(c, 'sid', id, { path: '/' })` | Validation happens at serialization |
| `setUnsafe` | const | `platform` | `cookies.push({ name: 'sid', value: id })` on a local array | Same thing; there is no safe/unsafe pair to choose between |
| `expireCookie` | const | `platform` | `const gone: SetCookie = { name: 'sid', value: '', maxAge: 0, expires: new Date(0), path: '/' }`; in Hono `deleteCookie(c, 'sid', { path: '/' })` | Domain and path must match the cookie being removed, as upstream also requires |
| `expireCookieUnsafe` | const | `platform` | `{ name: 'sid', value: '', maxAge: 0, expires: new Date(0) }` | Same object |
| `setAll` | const | `platform` | `const next = [...cookies, ...pairs.map(([name, value, opts]) => ({ name, value, ...opts }))]` | `map` over the tuples |
| `setAllUnsafe` | const | `platform` | `cookies.push(...pairs.map(([name, value, opts]) => ({ name, value, ...opts })))` | Same |
| `serializeCookie` | function | `standard` | `stringifySetCookie({ name: 'sid', value: id, httpOnly: true, sameSite: 'lax' })` from `cookie` | RFC 6265 serialization |
| `toCookieHeader` | const | `standard` | `stringifyCookie({ sid: id, theme: 'dark' })` from `cookie`; by hand `cookies.map((c) => c.name + '=' + encodeURIComponent(c.value)).join('; ')` | The request-side `Cookie` header |
| `toRecord` | const | `platform` | `Object.fromEntries(cookies.map((c) => [c.name, c.value]))` | `Object.fromEntries` |
| `toSetCookieHeaders` | const | `standard` | `for (const c of cookies) headers.append('set-cookie', stringifySetCookie(c))` | `Headers.append` keeps `Set-Cookie` values separate (Fetch Standard) |
| `mergeIntoArray` | const | `out-of-scope` | `await jar.setCookie(header, url)` for each `res.headers.getSetCookie()` entry, with `const jar = new CookieJar()` from `tough-cookie` | Domain matching, path matching, the public-suffix check and expiry are the jar's job; do not hand-roll them |
| `toRequestCookieHeader` | const | `out-of-scope` | `const cookie = await jar.getCookieString(url)`; then `fetch(url, { headers: { cookie }, signal })` | `tough-cookie` applies the RFC 6265 selection rules |
| `parseHeader` | function | `standard` | `parseCookie(req.headers.get('cookie') ?? '')` from `cookie` | Returns `Record<string, string \| undefined>` |

## You already have this

A cookie is a name, a value and a few attributes. It did not need its own persistent collection type.

**Already in the language or runtime** (`platform`, 20)

- `Cookies.Cookies` (interface) → `type Cookies = Record<string, string | undefined>` for reading; `SetCookie[]` (type from `cookie`) for writing
- `Cookies.isCookiesError` → `e instanceof InvalidCookie`, or `e.name === 'InvalidCookie'`
- `Cookies.fromReadonlyRecord` → `const list: SetCookie[] = Object.values(byName)`
- `Cookies.fromIterable` → `const list: SetCookie[] = [...cookies]`
- `Cookies.empty` → `const cookies: SetCookie[] = []`
- `Cookies.isEmpty` → `cookies.length === 0`
- `Cookies.makeCookieUnsafe` → `const c: SetCookie = { name: 'sid', value: id, httpOnly: true }`
- `Cookies.setCookie` → `const next = [...cookies.filter((c) => !(c.name === nc.name && c.domain === nc.domain && c.path === nc.path)), nc]`
- `Cookies.setAllCookie` → `const key = (c: SetCookie) => [c.name, c.domain, c.path].join('|'); const next = [...new Map([...cookies, ...more].map((c) => [key(c), c])).values()]`
- `Cookies.merge` → `const merged = [...new Map([...a, ...b].map((c) => [key(c), c])).values()]`
- `Cookies.remove` → `const next = cookies.filter((c) => c.name !== 'sid')`
- `Cookies.get` → `const c = cookies.find((c) => c.name === 'sid')`
- `Cookies.getValue` → `const sid = parseCookie(req.headers.get('cookie') ?? '').sid`; in Hono `getCookie(c, 'sid')`
- `Cookies.set` → `const next = [...cookies, { name: 'sid', value: id, path: '/' }]`; in Hono `setCookie(c, 'sid', id, { path: '/' })`
- `Cookies.setUnsafe` → `cookies.push({ name: 'sid', value: id })` on a local array
- `Cookies.expireCookie` → `const gone: SetCookie = { name: 'sid', value: '', maxAge: 0, expires: new Date(0), path: '/' }`; in Hono `deleteCookie(c, 'sid', { path: '/' })`
- `Cookies.expireCookieUnsafe` → `{ name: 'sid', value: '', maxAge: 0, expires: new Date(0) }`
- `Cookies.setAll` → `const next = [...cookies, ...pairs.map(([name, value, opts]) => ({ name, value, ...opts }))]`
- `Cookies.setAllUnsafe` → `cookies.push(...pairs.map(([name, value, opts]) => ({ name, value, ...opts })))`
- `Cookies.toRecord` → `Object.fromEntries(cookies.map((c) => [c.name, c.value]))`

**Covered by an open standard** (`standard`, 6)

- `Cookies.Cookie` (interface) → `import type { SetCookie } from 'cookie'`: `{ name, value, domain?, path?, maxAge?, expires?, httpOnly?, secure?, sameSite?, partitioned?, priority? }`
- `Cookies.fromSetCookie` → `const list = res.headers.getSetCookie().map((h) => parseSetCookie(h))`
- `Cookies.serializeCookie` → `stringifySetCookie({ name: 'sid', value: id, httpOnly: true, sameSite: 'lax' })` from `cookie`
- `Cookies.toCookieHeader` → `stringifyCookie({ sid: id, theme: 'dark' })` from `cookie`; by hand `cookies.map((c) => c.name + '=' + encodeURIComponent(c.value)).join('; ')`
- `Cookies.toSetCookieHeaders` → `for (const c of cookies) headers.append('set-cookie', stringifySetCookie(c))`
- `Cookies.parseHeader` → `parseCookie(req.headers.get('cookie') ?? '')` from `cookie`

**The concept is gone; write this instead** (`not-needed`, 3)

- `Cookies.isCookies` → Nothing to write: `const cookies: Record<string, string | undefined> = parseCookie(req.headers.get('cookie') ?? '')`
- `Cookies.isCookie` → Nothing to write; `typeof x === 'object' && x !== null && 'name' in x && 'value' in x` if you truly hold an `unknown`
- `Cookies.CookiesErrorReason` → `class InvalidCookie extends NamedError('InvalidCookie')<{ field: 'name' | 'value' | 'domain' | 'path' | 'maxAge'; cause?: unknown }> {}` only if cookie fields come from user input

**Not ours to ship; write or use this instead** (`out-of-scope`, 2)

- `Cookies.mergeIntoArray` → `await jar.setCookie(header, url)` for each `res.headers.getSetCookie()` entry, with `const jar = new CookieJar()` from `tough-cookie`
- `Cookies.toRequestCookieHeader` → `const cookie = await jar.getCookieString(url)`; then `fetch(url, { headers: { cookie }, signal })`

**Provided or proposed by better-effect, or still open** (2)

- `Cookies.CookiesError` → `try { return stringifySetCookie(c) } catch (cause) { return fail(new InvalidCookie({ field: 'name', cause })) }` (`core`)
- `Cookies.makeCookie` → `const c: SetCookie = { name: 'sid', value: id, httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 3600 }`; validate untrusted names with `/^[\w!#$%&'*+.^`|~-]+$/.test(name) || fail(new InvalidCookie({ field: 'name' }))` (`core`)

## Use these instead

`effect/http/Cookies`: thirty-three exports to move `name=value` in and out of a header.

- Nothing to install: `Headers.getSetCookie()` for reading `Set-Cookie`; `CookieStore` in browsers
- [cookie](https://www.npmjs.com/package/cookie): parse and serialize `Cookie` and `Set-Cookie` headers. Fits because: tiny, synchronous, plain objects in and out, no framework.
- [tough-cookie](https://www.npmjs.com/package/tough-cookie): RFC 6265 cookie jar for HTTP clients. Fits because: promise API, so one `airlock` per call; replaces upstream's cookie `Ref`.
- [hono](https://www.npmjs.com/package/hono): `hono/cookie` helpers (`getCookie`, `setCookie`, `deleteCookie`, signed cookies) when the server is Hono. Fits because: already the framework behind the Hono recipe (`airlocks/hono.ts`).

## Notes and gaps

- The identity of a cookie is name + domain + path. The snippets keep that rule (`key(c)`), which is the one piece of behaviour worth preserving from the upstream collection.
- Signed or encrypted cookies are not in this module upstream either; `hono/cookie` (`setSignedCookie`) or `@fastify/cookie` cover them.
- `InvalidCookie` is an app-defined `NamedError` class, shown only for the case where cookie names or values come from untrusted input (C17 convention: untrusted input failures are typed, misuse is a defect).

---
<!-- file: api/packages/effect/http/Etag.md -->

# packages/effect/http/Etag → better-effect

Upstream purpose: A weak/strong entity-tag value type with a formatter, and a service that derives an ETag from file metadata (size and modification time), in a strong and a weak flavour.

Module disposition: platform → a string: `'"' + size.toString(16) + '-' + mtimeMs.toString(16) + '"'`, prefixed with `W/` when weak; static-file middleware already sets it

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Etag` | type | `platform` | `type Etag = { weak: boolean; value: string }`, or just the header string | Data unions use `kind` when they need a discriminant; a boolean is enough for two cases |
| `Weak` | interface | `platform` | `{ weak: true, value: 'abc' }`; on the wire `W/"abc"` | Weak tags compare equal for semantically equivalent bodies (RFC 9110 section 8.8.1) |
| `Strong` | interface | `platform` | `{ weak: false, value: 'abc' }`; on the wire `"abc"` | Byte-for-byte equality |
| `toString` | const | `platform` | `const header = (e.weak ? 'W/' : '') + '"' + e.value + '"'` | String concatenation |
| `Generator` | class | `not-needed` | `const fileEtag = (s: { size: number; mtimeMs: number }) => '"' + s.size.toString(16) + '-' + Math.trunc(s.mtimeMs).toString(16) + '"'` | A pure function of two numbers does not need to be a service. No service tags or class-expression services (CC-03, C-07) |
| `layer` | const | `not-needed` | Nothing to wire; call `fileEtag(await stat(path))` | No layers (CC-08); the composition root is `wire()` |
| `layerWeak` | const | `not-needed` | `'W/' + fileEtag(await stat(path))` | No layers (CC-08); the composition root is `wire()` |

## You already have this

An ETag is a quoted string. Upstream gives it a union, two interfaces, a service and two layers.

**Already in the language or runtime** (`platform`, 4)

- `Etag.Etag` (type) → `type Etag = { weak: boolean; value: string }`, or just the header string
- `Etag.Weak` (interface) → `{ weak: true, value: 'abc' }`; on the wire `W/"abc"`
- `Etag.Strong` (interface) → `{ weak: false, value: 'abc' }`; on the wire `"abc"`
- `Etag.toString` → `const header = (e.weak ? 'W/' : '') + '"' + e.value + '"'`

**The concept is gone; write this instead** (`not-needed`, 3)

- `Etag.Generator` → `const fileEtag = (s: { size: number; mtimeMs: number }) => '"' + s.size.toString(16) + '-' + Math.trunc(s.mtimeMs).toString(16) + '"'`
- `Etag.layer` → Nothing to wire; call `fileEtag(await stat(path))`
- `Etag.layerWeak` → `'W/' + fileEtag(await stat(path))`

## Use these instead

`effect/http/Etag`: dependency injection for a hex-formatted file size.

- Nothing to install: `fs.stat` plus string concatenation; `crypto.subtle.digest('SHA-256', body)` for content-based tags
- [etag](https://www.npmjs.com/package/etag): ETag from a body or an `fs.Stats`. Fits because: one synchronous function, the same one Express uses.
- [@fastify/etag](https://www.npmjs.com/package/@fastify/etag): automatic ETag and `304` handling for Fastify replies. Fits because: plugs into the framework behind the Fastify recipe (`airlocks/fastify.ts`).
- [hono](https://www.npmjs.com/package/hono): `hono/etag` middleware does the same for Hono. Fits because: framework behind the Hono recipe (`airlocks/hono.ts`).

## Notes and gaps

- Conditional-request handling (`If-None-Match` → `304`) is not in this upstream module; it sits in the static file server. In better-effect it is the framework middleware's job (`hono/etag`, `@fastify/etag`, `@fastify/static`).

---
<!-- file: api/packages/effect/http/FetchHttpClient.md -->

# packages/effect/http/FetchHttpClient → better-effect

Upstream purpose: The `fetch`-backed implementation of upstream's HTTP client service, with two knobs: which `fetch` function to use and default `RequestInit` options, plus a switch for runtimes that cannot stream request bodies.

Module disposition: platform → `fetch` itself, passed in `deps` (`deps: { fetch: typeof fetch }`) so tests can substitute it

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Fetch` | const | `platform` | `deps: { fetch: typeof fetch }`; in the composition root `wire({ fetch: () => globalThis.fetch })` | A plain dep by name (CC-03). No service tags or class-expression services (CC-03, C-07) |
| `StreamBodyFallback` | const | `platform` | `const body = canStream ? stream : await new Response(stream).arrayBuffer()` | Buffering a stream is one Fetch Standard call; decide per call site. Streaming uploads also need `duplex: 'half'` |
| `RequestInit` | class | `platform` | `const withDefaults = (f: typeof fetch, defaults: RequestInit): typeof fetch => (input, init) => f(input, { ...defaults, ...init })`; then `wire({ fetch: () => withDefaults(fetch, { credentials: 'include' }) })` | Defaults are a wrapper function, not a service |
| `layer` | const | `not-needed` | Nothing to wire: `await fetch(url, { signal })` inside an op body | No layers (CC-08); the composition root is `wire()` |

## You already have this

A layer that provides `fetch`, for the runtimes where `fetch` is a global. That is all of them (C-02).

**Already in the language or runtime** (`platform`, 3)

- `FetchHttpClient.Fetch` → `deps: { fetch: typeof fetch }`; in the composition root `wire({ fetch: () => globalThis.fetch })`
- `FetchHttpClient.StreamBodyFallback` → `const body = canStream ? stream : await new Response(stream).arrayBuffer()`
- `FetchHttpClient.RequestInit` → `const withDefaults = (f: typeof fetch, defaults: RequestInit): typeof fetch => (input, init) => f(input, { ...defaults, ...init })`; then `wire({ fetch: () => withDefaults(fetch, { credentials: 'include' }) })`

**The concept is gone; write this instead** (`not-needed`, 1)

- `FetchHttpClient.layer` → Nothing to wire: `await fetch(url, { signal })` inside an op body

## Use these instead

`FetchHttpClient`: the recipe between `fetch` and the thing that was invented instead of `fetch`.

- Nothing to install: `fetch`, `Request`, `Response`, `Headers`, `AbortSignal` (Node ≥ 24, Bun, Deno, Workers, browsers)
- [undici](https://www.npmjs.com/package/undici): connection pools, proxies, `MockAgent` and HTTP/2 control under Node's `fetch`. Fits because: it is the engine behind Node's `fetch`; `setGlobalDispatcher` changes behaviour without touching call sites.
- [ky](https://www.npmjs.com/package/ky): `fetch` with retries, hooks, timeouts and JSON shortcuts. Fits because: tiny, promise-based, takes `signal`; lift with one `airlock`.

## Notes and gaps

- Putting `fetch` in `deps` instead of calling the global is what upstream's `Fetch` reference achieves; `@better-effect/test` `fakeDeps` or a three-line fake then replaces it (G1 parity: fakes are plain objects).
- Whether better-effect ships a ready-made lifter around `fetch` is open: see Q-C22-01 in `http/index`.

---
<!-- file: api/packages/effect/http/FindMyWay.md -->

# packages/effect/http/FindMyWay → better-effect

Upstream purpose: A vendored radix-tree HTTP router: register method + path patterns (static, `:param`, wildcard, regex and multi-param segments) with a handler, then look up a method and URL to get the handler, path parameters and search parameters.

Module disposition: out-of-scope (recipe: airlocks/hono.ts; Q-P3-18 open: disposition word) → the router inside the framework behind the Hono recipe (`airlocks/hono.ts`) or the Fastify recipe (`airlocks/fastify.ts`); standalone, `find-my-way` or `rou3`

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `RouterConfig` | interface | `out-of-scope` | `new Hono({ strict: false })`, or `findMyWay({ ignoreTrailingSlash: true, caseSensitive: false, maxParamLength: 100 })` | Same knobs, owned by the router library; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `strictConfig` | const | `out-of-scope` | `new Hono({ strict: true })`; `findMyWay({ ignoreTrailingSlash: false, ignoreDuplicateSlashes: false, caseSensitive: true })` | Strict matching is the default in both; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `PathInput` | type | `platform` | `` type Path = '/' \| `/${string}` `` | A template literal type |
| `Router` | interface | `out-of-scope` | `const app = new Hono(); app.get('/users/:id', handler)`; standalone `const r = findMyWay(); r.on('GET', '/users/:id', handler)` | The framework's router; better-effect does not ship one (DL-05); recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `FindResult` | interface | `out-of-scope` | `const m = r.find('GET', '/users/42')` gives `{ handler, params, searchParams }`; in Hono `c.req.param('id')`, `c.req.query('q')` | Same information, from the library; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `make` | const | `out-of-scope` | `const app = new Hono()`, `const app = fastify()`, or `const r = findMyWay()` | Fastify's router is `find-my-way` itself; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |

## You already have this

Upstream vendors a router so that its router can have a router. You can import one.

**Already in the language or runtime** (`platform`, 1)

- `FindMyWay.PathInput` (type) → `` type Path = '/' | `/${string}` ``

**Done by a recipe over the framework you already picked** (`out-of-scope`, recipe (Q-P3-18), 5)

- `FindMyWay.RouterConfig` (interface) → `new Hono({ strict: false })`, or `findMyWay({ ignoreTrailingSlash: true, caseSensitive: false, maxParamLength: 100 })`
- `FindMyWay.strictConfig` → `new Hono({ strict: true })`; `findMyWay({ ignoreTrailingSlash: false, ignoreDuplicateSlashes: false, caseSensitive: true })`
- `FindMyWay.Router` (interface) → `const app = new Hono(); app.get('/users/:id', handler)`; standalone `const r = findMyWay(); r.on('GET', '/users/:id', handler)`
- `FindMyWay.FindResult` (interface) → `const m = r.find('GET', '/users/42')` gives `{ handler, params, searchParams }`; in Hono `c.req.param('id')`, `c.req.query('q')`
- `FindMyWay.make` → `const app = new Hono()`, `const app = fastify()`, or `const r = findMyWay()`

## Use these instead

`effect/http/FindMyWay`: a copy of a well-known npm package, with the npm part removed.

- [find-my-way](https://www.npmjs.com/package/find-my-way): the radix-tree router this module is modelled on. Fits because: the original, maintained by the Fastify team, plain functions.
- [rou3](https://www.npmjs.com/package/rou3): small universal router (Node, Workers, browsers). Fits because: no Node built-ins, fits the edge targets in C-02.
- [hono](https://www.npmjs.com/package/hono): web framework whose routers (RegExp, Trie, Linear) cover the same patterns. Fits because: Web-standard `Request`/`Response`; framework behind the Hono recipe (`airlocks/hono.ts`).

## Notes and gaps

- Disposition is `adapter` because routing is part of the HTTP server area, which G2 assigns to the Hono recipe (`airlocks/hono.ts`) and the Fastify recipe (`airlocks/fastify.ts`). The recipes do not re-export a router; they connect a framework handler to `run(op, deps, { signal })`.

---
<!-- file: api/packages/effect/http/Headers.md -->

# packages/effect/http/Headers → better-effect

Upstream purpose: An immutable, lowercase-keyed header record with set/append/merge/remove helpers and log redaction of sensitive names, plus parsers and formatters for three header grammars: HTTP dates, `Retry-After` and `Link`.

Module disposition: platform → the Fetch Standard `Headers` class; `Date` for HTTP dates; small expressions for `Retry-After`; `http-link-header` for `Link`

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (37)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | const | `not-needed` | Nothing to write: `h instanceof Headers` | Brand checks exist because upstream values are opaque; a plain object or a platform class needs none |
| `TypeId` | type | `not-needed` | Nothing to write | No brand; `Headers` is a platform class |
| `isHeaders` | const | `platform` | `h instanceof Headers` | Platform class check |
| `Headers` | interface | `platform` | `Headers` (Fetch Standard); case-insensitive, iterable, `structuredClone`-free copying via `new Headers(h)` | Names are normalized to lowercase by the platform |
| `Equivalence` | const | `platform` | `const same = (a: Headers, b: Headers) => [...a].length === [...b].length && [...a].every(([k, v]) => b.get(k) === v)` | Iteration order is sorted by name, so `JSON.stringify([...a]) === JSON.stringify([...b])` also works |
| `Input` | type | `platform` | `HeadersInit` | DOM lib type: `Headers`, a record or an entry list |
| `empty` | const | `platform` | `new Headers()` | Constructor |
| `fromInput` | const | `platform` | `new Headers({ accept: 'application/json' })` or `new Headers([['set-cookie', a], ['set-cookie', b]])` | Constructor accepts all three input shapes |
| `fromRecordUnsafe` | const | `platform` | `new Headers(record)` | No unsafe cast to avoid; the constructor normalizes |
| `has` | const | `platform` | `h.has('content-type')` | Method |
| `get` | const | `platform` | `h.get('content-type') ?? undefined` | Returns `string \| null`; `?? undefined` if you want the house style |
| `set` | const | `platform` | `const next = new Headers(h); next.set('x-id', id)` | Copy, then set: the immutable form in two statements |
| `append` | const | `platform` | `const next = new Headers(h); next.append('vary', 'accept')` | Joins with `, ` (and keeps `Set-Cookie` separate) |
| `setAll` | const | `platform` | `const next = new Headers(h); for (const [k, v] of new Headers(more)) next.set(k, v)` | Loop |
| `merge` | const | `platform` | `const merged = new Headers([...a, ...b])` appends duplicates; use the `setAll` loop for last-wins | Pick the semantics you mean; upstream's merge is last-wins |
| `remove` | const | `platform` | `const next = new Headers(h); next.delete('authorization')` | Method |
| `removeMany` | const | `platform` | `const next = new Headers(h); for (const k of names) next.delete(k)` | Loop |
| `redact` | const | `package` | `Object.fromEntries([...h].map(([k, v]) => [k, SENSITIVE.has(k) ? redacted(v) : v]))` with `redacted` from `@better-effect/config` (proposal from the page batches) and `const SENSITIVE = new Set(['authorization', 'cookie', 'set-cookie', 'x-api-key'])` | Reuses the accepted `redacted`/`reveal` proposal; no new API. For logs, the logger's redaction paths do this (pino `redact`) |
| `isRedactedName` | const | `platform` | `SENSITIVE.has(name.toLowerCase())`, or `patterns.some((p) => typeof p === 'string' ? p === name : p.test(name))` | `Set.has` / `RegExp.test` |
| `CurrentRedactedNames` | const | `not-needed` | `const SENSITIVE = new Set([...])` as a module constant, or pino `redact: ['req.headers.authorization', 'req.headers.cookie']` | No ambient references; redaction is logger configuration (CC-07: no bespoke logger) |
| `HeaderParseErrorReason` | class | `not-needed` | `class BadHeader extends NamedError('BadHeader')<{ name: string; value: string }> {}` if a malformed header is a failure for you | Flat `NamedError` failure with the header name as a field |
| `HeaderParseError` | class | `core` | `const ms = Date.parse(v); if (Number.isNaN(ms)) return fail(new BadHeader({ name: 'date', value: v }))` | Usually a malformed optional header is treated as absent (`undefined`), which is also what RFC 9110 advises for dates |
| `isHeaderParseError` | const | `platform` | `e.name === 'BadHeader'` | `name` narrows |
| `parseHttpDate` | const | `platform` | `const d = new Date(h.get('last-modified') ?? ''); const ok = !Number.isNaN(d.getTime())` | `Date` parses IMF-fixdate; timestamps are `Date` by convention. Obsolete RFC 850 / asctime forms are engine-dependent: reject what does not end in `GMT` if you need strictness |
| `formatHttpDate` | const | `platform` | `new Date(ms).toUTCString()` | `toUTCString` emits IMF-fixdate (`Tue, 15 Nov 1994 08:12:31 GMT`) by specification |
| `RetryAfterDuration` | interface | `platform` | `{ kind: 'delay', ms: 120_000 }` | Data unions use `kind`; durations are milliseconds |
| `RetryAfterDateTime` | interface | `platform` | `{ kind: 'date', at: new Date('2026-12-01T00:00:00Z') }` | Timestamps are `Date` |
| `RetryAfter` | type | `platform` | `type RetryAfter = { kind: 'delay'; ms: number } \| { kind: 'date'; at: Date }`; most code only needs the delay: `number \| undefined` | A two-case union |
| `retryAfterDuration` | const | `platform` | `{ kind: 'delay', ms } as const` | Object literal |
| `retryAfterDateTime` | const | `platform` | `{ kind: 'date', at } as const` | Object literal |
| `parseRetryAfter` | const | `platform` | `const parseRetryAfter = (v: string \| null, nowMs: number): number \| undefined => { if (!v) return undefined; if (/^\d+$/.test(z.trim())) return Number(v) * 1000; const at = Date.parse(v); return Number.isNaN(at) ? undefined : Math.max(0, at - nowMs) }` | Both grammars (delta-seconds and HTTP-date) in one function returning milliseconds; pass `now()` from the op context so tests control time (CC-04) |
| `formatRetryAfter` | const | `platform` | `String(Math.ceil(ms / 1000))` or `at.toUTCString()` | Whole seconds, rounded up so the client never retries early |
| `retryAfterDelay` | const | `core` | `const waitMs = parseRetryAfter(res.headers.get('retry-after'), now())` | `now()` is the ambient clock of the op (DL-08) |
| `RetryAfterEquivalence` | const | `platform` | `a.kind === b.kind && (a.kind === 'delay' ? a.ms === (b as typeof a).ms : a.at.getTime() === (b as typeof a).at.getTime())` | Nobody has asked for this yet; here it is anyway |
| `Link` | interface | `standard` | `type Link = { uri: string; rel: string; [param: string]: string }` (the shape `http-link-header` returns) | RFC 8288 web linking |
| `parseLink` | const | `standard` | `const next = LinkHeader.parse(res.headers.get('link') ?? '').rel('next')[0]?.uri` with `import LinkHeader from 'http-link-header'` | For the GitHub-style simple case a regex works: `/<([^>]+)>;\s*rel="next"/.exec(link)?.[1]` |
| `formatLink` | const | `standard` | `new LinkHeader().set({ uri: next, rel: 'next' }).toString()`; by hand `'<' + uri + '>; rel="next"'` | RFC 8288 serialization |

## You already have this

`Headers` has shipped in every runtime since about 2015. Upstream's version is immutable, which matters a great deal if you were planning to mutate your headers by accident.

**Already in the language or runtime** (`platform`, 27)

- `Headers.isHeaders` → `h instanceof Headers`
- `Headers.Headers` (interface) → `Headers` (Fetch Standard); case-insensitive, iterable, `structuredClone`-free copying via `new Headers(h)`
- `Headers.Equivalence` → `const same = (a: Headers, b: Headers) => [...a].length === [...b].length && [...a].every(([k, v]) => b.get(k) === v)`
- `Headers.Input` (type) → `HeadersInit`
- `Headers.empty` → `new Headers()`
- `Headers.fromInput` → `new Headers({ accept: 'application/json' })` or `new Headers([['set-cookie', a], ['set-cookie', b]])`
- `Headers.fromRecordUnsafe` → `new Headers(record)`
- `Headers.has` → `h.has('content-type')`
- `Headers.get` → `h.get('content-type') ?? undefined`
- `Headers.set` → `const next = new Headers(h); next.set('x-id', id)`
- `Headers.append` → `const next = new Headers(h); next.append('vary', 'accept')`
- `Headers.setAll` → `const next = new Headers(h); for (const [k, v] of new Headers(more)) next.set(k, v)`
- `Headers.merge` → `const merged = new Headers([...a, ...b])` appends duplicates; use the `setAll` loop for last-wins
- `Headers.remove` → `const next = new Headers(h); next.delete('authorization')`
- `Headers.removeMany` → `const next = new Headers(h); for (const k of names) next.delete(k)`
- `Headers.isRedactedName` → `SENSITIVE.has(name.toLowerCase())`, or `patterns.some((p) => typeof p === 'string' ? p === name : p.test(name))`
- `Headers.isHeaderParseError` → `e.name === 'BadHeader'`
- `Headers.parseHttpDate` → `const d = new Date(h.get('last-modified') ?? ''); const ok = !Number.isNaN(d.getTime())`
- `Headers.formatHttpDate` → `new Date(ms).toUTCString()`
- `Headers.RetryAfterDuration` (interface) → `{ kind: 'delay', ms: 120_000 }`
- `Headers.RetryAfterDateTime` (interface) → `{ kind: 'date', at: new Date('2026-12-01T00:00:00Z') }`
- `Headers.RetryAfter` (type) → `type RetryAfter = { kind: 'delay'; ms: number } | { kind: 'date'; at: Date }`; most code only needs the delay: `number | undefined`
- `Headers.retryAfterDuration` → `{ kind: 'delay', ms } as const`
- `Headers.retryAfterDateTime` → `{ kind: 'date', at } as const`
- `Headers.parseRetryAfter` → `const parseRetryAfter = (v: string | null, nowMs: number): number | undefined => { if (!v) return undefined; if (/^\d+$/.test(v.trim())) return Number(v) * 1000; const at = Date.parse(v); return Number.isNaN(at) ? undefined : Math.max(0, at - nowMs) }`
- `Headers.formatRetryAfter` → `String(Math.ceil(ms / 1000))` or `at.toUTCString()`
- `Headers.RetryAfterEquivalence` → `a.kind === b.kind && (a.kind === 'delay' ? a.ms === (b as typeof a).ms : a.at.getTime() === (b as typeof a).at.getTime())`

**Covered by an open standard** (`standard`, 3)

- `Headers.Link` (interface) → `type Link = { uri: string; rel: string; [param: string]: string }` (the shape `http-link-header` returns)
- `Headers.parseLink` → `const next = LinkHeader.parse(res.headers.get('link') ?? '').rel('next')[0]?.uri` with `import LinkHeader from 'http-link-header'`
- `Headers.formatLink` → `new LinkHeader().set({ uri: next, rel: 'next' }).toString()`; by hand `'<' + uri + '>; rel="next"'`

**The concept is gone; write this instead** (`not-needed`, 4)

- `Headers.TypeId` → Nothing to write: `h instanceof Headers`
- `Headers.TypeId` (type) → Nothing to write
- `Headers.CurrentRedactedNames` → `const SENSITIVE = new Set([...])` as a module constant, or pino `redact: ['req.headers.authorization', 'req.headers.cookie']`
- `Headers.HeaderParseErrorReason` → `class BadHeader extends NamedError('BadHeader')<{ name: string; value: string }> {}` if a malformed header is a failure for you

**Provided or proposed by better-effect, or still open** (3)

- `Headers.redact` → `Object.fromEntries([...h].map(([k, v]) => [k, SENSITIVE.has(k) ? redacted(v) : v]))` with `redacted` from `@better-effect/config` (proposal from the page batches) and `const SENSITIVE = new Set(['authorization', 'cookie', 'set-cookie', 'x-api-key'])` (`package`)
- `Headers.HeaderParseError` → `const ms = Date.parse(v); if (Number.isNaN(ms)) return fail(new BadHeader({ name: 'date', value: v }))` (`core`)
- `Headers.retryAfterDelay` → `const waitMs = parseRetryAfter(res.headers.get('retry-after'), now())` (`core`)

## Use these instead

`effect/http/Headers`: the platform class, re-typed as a branded record so it can have a `dual` API.

- Nothing to install: `Headers`, `Date.parse`, `Date.prototype.toUTCString`
- [http-link-header](https://www.npmjs.com/package/http-link-header): parse and format RFC 8288 `Link` headers. Fits because: plain synchronous functions, no dependencies.
- [@remix-run/headers](https://www.npmjs.com/package/@remix-run/headers): typed parsers and builders for `Accept`, `Cache-Control`, `Content-Disposition`, `Set-Cookie` and friends. Fits because: extends the platform `Headers` instead of replacing it.
- [pino](https://www.npmjs.com/package/pino): logger with path-based redaction for sensitive headers. Fits because: replaces the ambient redacted-names list; logging stays the application's choice (CC-07).

## Notes and gaps

- The `redact` row is `package` (aligned with `http/UrlParams#redact`, C23): it reuses the accepted `redacted` / `reveal` in `@better-effect/config`; nothing new is proposed.
- `Retry-After` matters for retries: the natural use is a retry policy that honours it, `retry(call, { policy: ({ attempt, error }) => attempt > 4 ? undefined : (error?.retryAfterMs ?? 200 * 2 ** (attempt - 1)) })` (policy shape from CONVENTIONS; attempt numbering assumed to start at 1). See `http/HttpClient#retryTransient`.
- Node's `Headers` iterates in sorted lowercase order and combines repeated names, except `Set-Cookie`, which needs `getSetCookie()`.

---
<!-- file: api/packages/effect/http/HttpBody.md -->

# packages/effect/http/HttpBody → better-effect

Upstream purpose: A tagged union describing an outgoing HTTP body (empty, raw, bytes, form data, byte stream) with content type and length metadata, constructors for text, JSON, schema-encoded JSON, URL-encoded forms, `FormData` and files, and an error for JSON or schema encoding failures.

Module disposition: platform → `BodyInit` from the Fetch Standard: a string, `Uint8Array`, `Blob`, `FormData`, `URLSearchParams` or `ReadableStream`, passed as `body`

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (26)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `isHttpBody` | const | `not-needed` | Nothing to write; a body is whatever `BodyInit` accepts | Brand checks exist because upstream values are opaque; a plain object or a platform class needs none |
| `HttpBody` | type | `platform` | `BodyInit \| null` | DOM lib type |
| `HttpBody` | namespace | `platform` | `BodyInit` member types: `string`, `Uint8Array`, `Blob`, `FormData`, `URLSearchParams`, `ReadableStream<Uint8Array>` | No per-variant interfaces needed |
| `HttpBodyError` | class | `package` | `ParseError` from `@better-effect/schema` for the schema case; a thrown `TypeError` from `JSON.stringify` (cycles, BigInt) is a defect | Encoding your own value wrongly is a bug, not an expected failure (DL-27) |
| `isHttpBodyError` | const | `platform` | `e.name === 'ParseError'` | `name` narrows |
| `ErrorReason` | type | `not-needed` | Nothing to write: one failure (`ParseError`), one defect (`TypeError`) | No reason sub-union |
| `Empty` | class | `platform` | `body: null`, or omit `body` | Absence |
| `empty` | const | `platform` | `undefined` | The singleton empty body was always available |
| `Raw` | class | `platform` | `body: anything as BodyInit` | `fetch` takes the runtime value directly |
| `raw` | const | `platform` | `fetch(url, { method: 'POST', body: blob, headers: { 'content-type': 'application/pdf' }, signal })` | Content type goes in `headers`; `Blob.type` sets it automatically |
| `Uint8Array` | class | `platform` | `Uint8Array` | The platform class, under its own name |
| `uint8Array` | const | `platform` | `body: bytes, headers: { 'content-type': 'application/octet-stream' }` | Content length is set by the runtime |
| `text` | const | `platform` | `body: 'hello', headers: { 'content-type': 'text/plain; charset=utf-8' }` | A string body is UTF-8 encoded and defaults to `text/plain;charset=UTF-8` |
| `jsonUnsafe` | const | `platform` | `body: JSON.stringify(value), headers: { 'content-type': 'application/json' }` | `JSON.stringify` throws on cycles and BigInt: a defect |
| `json` | const | `platform` | `body: JSON.stringify(value), headers: { 'content-type': 'application/json' }` | Same expression; no effect wrapper needed for a synchronous call |
| `jsonSchema` | const | `open` | Q-C08-11. Today: `body: JSON.stringify(value satisfies z.input<typeof Body>)` when wire shape equals the input shape; otherwise an explicit `toWire(value)` function | Standard Schema v1 validates in one direction only; there is no encode. Already recorded as Q-C08-11 (schema encode direction), not re-asked here |
| `urlParams` | const | `platform` | `body: new URLSearchParams({ grant_type: 'client_credentials', scope })` | `fetch` sets `application/x-www-form-urlencoded;charset=UTF-8` itself |
| `FormData` | class | `platform` | `FormData` | The platform class |
| `formData` | const | `platform` | `body: form` | `fetch` sets the multipart boundary; do not set `content-type` yourself |
| `FormDataInput` | type | `platform` | `Record<string, string \| Blob \| ReadonlyArray<string \| Blob> \| undefined>` | A type alias if you want the record helper below |
| `FormDataCoercible` | type | `platform` | `string \| number \| boolean \| Blob \| File \| null \| undefined` | A union |
| `formDataRecord` | const | `platform` | `const form = new FormData(); for (const [k, val] of Object.entries(rec)) for (const x of [val].flat()) if (x != null) form.append(k, x instanceof Blob ? x : String(x))` | One loop; `File` extends `Blob` so file names survive |
| `Stream` | class | `standard` | `ReadableStream<Uint8Array>` | Web Streams |
| `stream` | const | `standard` | `fetch(url, { method: 'POST', body: readable, duplex: 'half', signal })` | Streaming request bodies need `duplex: 'half'` (Node, Chromium); from an async iterable: `ReadableStream.from(iter)` |
| `file` | const | `platform` | `body: await openAsBlob(path)` with `import { openAsBlob } from 'node:fs'`; Bun `Bun.file(path)`; Deno `(await Deno.open(path)).readable` | A file-backed `Blob` streams lazily and knows its size and, with `{ type }`, its content type |
| `fileFromInfo` | const | `platform` | `body: (await openAsBlob(path)).slice(start, end)` | `Blob.slice` covers the offset/length case without a second `stat` |

## You already have this

`fetch` already accepts six kinds of body and sets the content type for four of them. Upstream wraps each in a class so it can do that again.

**Already in the language or runtime** (`platform`, 20)

- `HttpBody.HttpBody` (type) → `BodyInit | null`
- `HttpBody.HttpBody` (namespace) → `BodyInit` member types: `string`, `Uint8Array`, `Blob`, `FormData`, `URLSearchParams`, `ReadableStream<Uint8Array>`
- `HttpBody.isHttpBodyError` → `e.name === 'ParseError'`
- `HttpBody.Empty` → `body: null`, or omit `body`
- `HttpBody.empty` → `undefined`
- `HttpBody.Raw` → `body: anything as BodyInit`
- `HttpBody.raw` → `fetch(url, { method: 'POST', body: blob, headers: { 'content-type': 'application/pdf' }, signal })`
- `HttpBody.Uint8Array` → `Uint8Array`
- `HttpBody.uint8Array` → `body: bytes, headers: { 'content-type': 'application/octet-stream' }`
- `HttpBody.text` → `body: 'hello', headers: { 'content-type': 'text/plain; charset=utf-8' }`
- `HttpBody.jsonUnsafe` → `body: JSON.stringify(value), headers: { 'content-type': 'application/json' }`
- `HttpBody.json` → `body: JSON.stringify(value), headers: { 'content-type': 'application/json' }`
- `HttpBody.urlParams` → `body: new URLSearchParams({ grant_type: 'client_credentials', scope })`
- `HttpBody.FormData` → `FormData`
- `HttpBody.formData` → `body: form`
- `HttpBody.FormDataInput` (type) → `Record<string, string | Blob | ReadonlyArray<string | Blob> | undefined>`
- `HttpBody.FormDataCoercible` (type) → `string | number | boolean | Blob | File | null | undefined`
- `HttpBody.formDataRecord` → `const form = new FormData(); for (const [k, val] of Object.entries(rec)) for (const x of [val].flat()) if (x != null) form.append(k, x instanceof Blob ? x : String(x))`
- `HttpBody.file` → `body: await openAsBlob(path)` with `import { openAsBlob } from 'node:fs'`; Bun `Bun.file(path)`; Deno `(await Deno.open(path)).readable`
- `HttpBody.fileFromInfo` → `body: (await openAsBlob(path)).slice(start, end)`

**Covered by an open standard** (`standard`, 2)

- `HttpBody.Stream` → `ReadableStream<Uint8Array>`
- `HttpBody.stream` → `fetch(url, { method: 'POST', body: readable, duplex: 'half', signal })`

**The concept is gone; write this instead** (`not-needed`, 2)

- `HttpBody.isHttpBody` → Nothing to write; a body is whatever `BodyInit` accepts
- `HttpBody.ErrorReason` (type) → Nothing to write: one failure (`ParseError`), one defect (`TypeError`)

**Provided or proposed by better-effect, or still open** (2)

- `HttpBody.HttpBodyError` → `ParseError` from `@better-effect/schema` for the schema case; a thrown `TypeError` from `JSON.stringify` (cycles, BigInt) is a defect (`package`)
- `HttpBody.jsonSchema` → Q-C08-11. Today: `body: JSON.stringify(value satisfies z.input<typeof Body>)` when wire shape equals the input shape; otherwise an explicit `toWire(value)` function (`open`)

## Use these instead

`effect/http/HttpBody`: six classes whose job is to remember what `typeof body` would have told you.

- Nothing to install: `BodyInit`, `FormData`, `URLSearchParams`, `Blob`, `ReadableStream`, `fs.openAsBlob`
- [valibot](https://www.npmjs.com/package/valibot): validate the value before you serialize it. Fits because: Standard Schema, so `decode(schema)(input)` from `@better-effect/schema` works on it; any compliant validator does.
- [ky](https://www.npmjs.com/package/ky): `ky.post(url, { json: value })` if you want the JSON shortcut. Fits because: sets the header and stringifies; still plain `fetch` underneath.

## Notes and gaps

- **Open (existing), Q-C08-11:** schema-driven encoding (`jsonSchema`) depends on whether `@better-effect/schema` gets an encode direction. This batch does not reopen it.
- File bodies touch the filesystem, which is runtime-specific; the page 'Files, paths and terminals: use the runtime' is the place for the three spellings.

---
<!-- file: api/packages/effect/http/HttpClient.md -->

# packages/effect/http/HttpClient → better-effect

Upstream purpose: Upstream's outgoing HTTP client: a service with `execute` and one shortcut per method, plus combinators that return a modified client (map the request, transform or filter the response, handle errors, retry including a transient-error preset, timeout, rate limit, circuit breaker, cookie jar, redirects) and tracing switches.

Module disposition: platform → `fetch` (taken from `deps`), lifted once into an op that fails with `NetworkError | HttpStatusError`; resilience comes from `@better-effect/schedule` `retry`, `@better-effect/core` `timeout` and `@better-effect/opentelemetry` `withSpan`

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (50)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `isHttpClient` | const | `not-needed` | Nothing to write: `typeof deps.fetch === 'function'` | A client is a function |
| `HttpClient` | interface | `platform` | `typeof fetch`: `(input: RequestInfo \| URL, init?: RequestInit) => Promise<Response>` | The Fetch Standard signature is the client interface |
| `HttpClient` | namespace | `platform` | `typeof fetch`, `RequestInit`, `Response` | DOM lib types replace the namespace's helper types |
| `HttpClient` | const | `platform` | `op<{ errors: …; deps: { fetch: typeof fetch } }>('loadUser')(async ({ deps, signal }) => deps.fetch(url, { signal }))` | A dep named `fetch` (CC-03). No service tags or class-expression services (CC-03, C-07) |
| `execute` | const | `platform` | `const res = await use(send(new Request(url, init)))`; without the recipe `await fetch(request, { signal })` | `send` is the app-owned lifter from the recipe in Notes (about 15 lines); whether better-effect ships it is Q-C22-01 |
| `get` | const | `platform` | `const res = await use(send(url))` | `GET` is the default method |
| `query` | const | `platform` | `await use(send(url, { method: 'QUERY', body, headers: { 'content-type': 'application/json' } }))` | `fetch` passes non-standard method names through unchanged; server support for `QUERY` is another matter |
| `head` | const | `platform` | `await use(send(url, { method: 'HEAD' }))` | `RequestInit` is a plain object; spread it |
| `post` | const | `platform` | `await use(send(url, { method: 'POST', body: JSON.stringify(input), headers: { 'content-type': 'application/json' } }))` | `RequestInit` is a plain object; spread it |
| `patch` | const | `platform` | `await use(send(url, { method: 'PATCH', body }))` | Method names are case-sensitive for `PATCH`; write it in upper case |
| `put` | const | `platform` | `await use(send(url, { method: 'PUT', body }))` | `RequestInit` is a plain object; spread it |
| `del` | const | `platform` | `await use(send(url, { method: 'DELETE' }))` | No reserved-word workaround needed for a string |
| `options` | const | `platform` | `await use(send(url, { method: 'OPTIONS' }))` | `RequestInit` is a plain object; spread it |
| `transform` | const | `platform` | `const withLog = (f: typeof fetch): typeof fetch => async (input, init) => { const res = await f(input, init); log(res.status); return res }` | A client transformation is a function `(f: typeof fetch) => typeof fetch`, applied once in `wire()` |
| `transformResponse` | const | `platform` | `const withEnvelope = (f: typeof fetch): typeof fetch => async (i, init) => unwrap(await f(i, init))` | A client transformation is a function `(f: typeof fetch) => typeof fetch`, applied once in `wire()` |
| `catch` | re-export | `core` | `orElse(send(url), () => send(mirrorUrl))` | `orElse` from `@better-effect/core` replaces every failure with another op |
| `catchTag` | const | `core` | `recover(send(url), { NetworkError: () => undefined })`: `Op<Response \| undefined, HttpStatusError, …>` | `recover` removes the handled tag from the error type (G1 parity); the rest stays in `E` |
| `catchTags` | const | `core` | `recover(send(url), { NetworkError: () => cached, HttpStatusError: (e) => fallbackFor(e.status) })` | Exhaustive when every tag has a handler |
| `filterOrElse` | const | `core` | `const res = await use(send(url)); if (!isFresh(res)) return use(send(originUrl))` | An `if` in the op body |
| `filterOrFail` | const | `core` | `if (res.headers.get('content-type') !== 'application/json') return fail(new BadBody({ url, reason: 'content-type' }))` | `fail` with a declared error |
| `filterStatus` | const | `core` | `if (res.status !== 200 && res.status !== 404) return fail(new HttpStatusError({ status: res.status, url }))` | Use a variant of `send` that does not reject non-2xx when you need custom rules |
| `filterStatusOk` | const | `platform` | `if (!res.ok) return fail(new HttpStatusError({ status: res.status, url: res.url }))` | `Response.ok` is the 2xx check; the recipe's `send` does this by default |
| `makeWith` | const | `not-needed` | Nothing to write: compose wrappers, `const client = withAuth(withBaseUrl(fetch))` | No separate pre/post-processing representation |
| `make` | const | `platform` | `const client: typeof fetch = async (input, init) => myTransport(new Request(input, init))` | Any function with the `fetch` signature is a client |
| `mapRequest` | const | `platform` | `const withBase = (f: typeof fetch, base: string): typeof fetch => (input, init) => f(new URL(String(input), base), init)` | A client transformation is a function `(f: typeof fetch) => typeof fetch`, applied once in `wire()` |
| `mapRequestEffect` | const | `platform` | `const withAuth = (f: typeof fetch, token: () => Promise<string>): typeof fetch => async (input, init) => { const h = new Headers(init?.headers); h.set('authorization', 'Bearer ' + await token()); return f(input, { ...init, headers: h }) }` | An `async` wrapper is the effectful variant |
| `mapRequestInput` | const | `platform` | `const client = inner(outer(fetch))`: nesting order decides which wrapper sees the request first | Append versus prepend is function composition order |
| `mapRequestInputEffect` | const | `platform` | `const client = withAuth(withBase(fetch, base), token)` | Same, with an `async` wrapper |
| `Retry` | namespace | `package` | The options object of `retry` from `@better-effect/schedule`: `{ times, delay \| policy, retryIf, retryOnError }` | One options type instead of a namespace of helper types |
| `retry` | const | `package` | `retry(send(url), { times: 3, policy: exponential({ base: 100 }) })` | `@better-effect/schedule`; every retry is bounded (CC-06); the count is `times`, an optional cap on one delay is `maxDelay` in ms (Q-API-schedule-02) |
| `retryTransient` | const | `package` | `retry(send(url), { policy: ({ attempt, error }) => attempt > 3 \|\| !isTransient(error) ? undefined : (error.name === 'HttpStatusError' ? error.retryAfterMs : undefined) ?? 200 * 2 ** (attempt - 1) })` | Policy-as-function shape from CONVENTIONS (attempt numbering assumed to start at 1). Honours `Retry-After`. Do not wrap non-idempotent calls unless they carry an idempotency key (CC-06) |
| `timeout` | const | `core` | `timeout(send(url), 5_000)`; the abort reaches the socket because `send` forwards `signal` | `@better-effect/core` `timeout` on `AbortSignal.timeout` (CC-02). Which error a bare timeout produces is Q-C08-01 |
| `WithRateLimiter` | namespace | `open` | Q-C22-03. Today: `{ limit: number; interval: number }` options of `p-throttle` | See `withRateLimiter` |
| `withRateLimiter` | const | `open` | Q-C22-03. Today: `const limited = pThrottle({ limit: 10, interval: 1000 })((input: RequestInfo \| URL, init?: RequestInit) => fetch(input, init))`, used as the `fetch` dep; for a concurrency cap, `@better-effect/sync` `semaphore` | Should `@better-effect/sync` (or `@better-effect/schedule`) provide a rate limiter for ops (N starts per interval, optional key), or is rate limiting left to a library? Upstream's `persistence/RateLimiter` is converted in batch C25; the two answers must match |
| `WithCircuitBreaker` | namespace | `open` | Q-C22-02. Today: the options of `cockatiel`'s `circuitBreaker(handleAll, { halfOpenAfter, breaker })` | See `withCircuitBreaker` |
| `withCircuitBreaker` | const | `open` | Q-C22-02. Today: `const breaker = circuitBreaker(handleWhen(isTransient), { halfOpenAfter: 10_000, breaker: new ConsecutiveBreaker(5) }); const res = await breaker.execute(({ signal }) => fetch(url, { signal }), signal)` with `cockatiel` | G3 CC-02 cites PT-23 Timeouts and circuit breakers, but G2 lists no breaker. Should `@better-effect/schedule` gain `breaker(op, { threshold, halfOpenAfter, isFailure })` failing with a `CircuitOpen` tag, or do we point to a library? Upstream's `persistence/CircuitBreaker` is converted in batch C25; the two answers must match |
| `circuitBreakerClassifier` | const | `open` | Q-C22-02. Today: `const isTransient = (e: unknown) => e instanceof NetworkError \|\| (e instanceof HttpStatusError && [408, 429, 500, 502, 503, 504].includes(e.status))` passed to `handleWhen` | The default rule (transport failures and retryable statuses count against the breaker, other 4xx do not) is a predicate either way |
| `tap` | const | `core` | `tap(send(url), (res) => { requests.add(1, { status: res.status }) })` | `tap` from `@better-effect/core` (G2 5.2 combinators) |
| `tapError` | const | `open` | Q-C08-02. Today: `const out = await use(settle(send(url))); if (out.kind === 'failure') { log(out.error); return fail(out.error) }` | Observing a failure without handling it is the already-recorded question Q-C08-02; not re-asked here |
| `tapRequest` | const | `platform` | `const withRequestLog = (f: typeof fetch): typeof fetch => (input, init) => { log(init?.method ?? 'GET', String(input)); return f(input, init) }` | A client transformation is a function `(f: typeof fetch) => typeof fetch`, applied once in `wire()` |
| `withCookiesRef` | const | `out-of-scope` | `const withJar = (f: typeof fetch, jar: CookieJar): typeof fetch => async (input, init) => { const url = String(input instanceof Request ? input.url : input); const h = new Headers(init?.headers); h.set('cookie', await jar.getCookieString(url)); const res = await f(input, { ...init, headers: h }); for (const c of res.headers.getSetCookie()) await jar.setCookie(c, url); return res }` with `tough-cookie` | A jar is a library object in `deps`, not a `Ref`; see `http/Cookies` |
| `withScope` | const | `core` | `scope(async (group) => { const res = await use(send(url)); … }, { onExit: 'abort' })`: leaving the scope aborts `signal`, which aborts the request and an unread body | Every op already has one `AbortSignal` linked to its scope (CC-02); nothing to opt into |
| `followRedirects` | const | `platform` | `fetch(url, { redirect: 'follow', signal })` (the default, up to 20 hops); `redirect: 'manual'` to handle `3xx` yourself, `'error'` to reject | Fetch Standard option |
| `TracerDisabledWhen` | const | `standard` | `new UndiciInstrumentation({ ignoreRequestHook: (req) => req.path === '/health' })` | OpenTelemetry instrumentation configuration (CC-07, ST-16); better-effect adds no tracing switches of its own |
| `TracerHeaderFilter` | const | `standard` | `new UndiciInstrumentation({ headersToSpanAttributes: { requestHeaders: ['x-request-id'], responseHeaders: ['content-type'] } })` | OpenTelemetry instrumentation configuration (CC-07, ST-16); better-effect adds no tracing switches of its own. An allow-list, so secrets are excluded by default |
| `TracerPropagationEnabled` | const | `standard` | `propagation.inject(context.active(), headers, { set: (h, k, v) => h.set(k, v) })` when you want it; leave it out for third-party hosts | W3C Trace Context injection from `@opentelemetry/api` (ST-17). The instrumentation injects automatically |
| `SpanNameGenerator` | const | `package` | `withSpan('GET /users/:id', send(url))` | `withSpan(name, op)` from `@better-effect/opentelemetry`: the name is the first argument (span options beyond the name: Q-C12-02) |
| `layerMergedContext` | const | `not-needed` | Nothing to write: `wire({ fetch: ({ auth }: { auth: Auth }) => withAuth(fetch, auth.token) })` | A factory's captured values are a closure. No layers (CC-08); the composition root is `wire()` |
| `isTransientError` | const | `platform` | `const isTransient = (e: NetworkError \| HttpStatusError) => e.name === 'NetworkError' \|\| [408, 429, 500, 502, 503, 504].includes(e.status)` | A predicate over the flat failure union; retryability lives in retry options, not on the error (CONVENTIONS) |
| `isTransientResponse` | const | `platform` | `const isTransientStatus = (res: Response) => [408, 429, 500, 502, 503, 504].includes(res.status)` | The same six statuses upstream treats as retryable |

## You already have this

Fifty exports for sending a request. `fetch` has one, and it takes a `signal`.

**Already in the language or runtime** (`platform`, 24)

- `HttpClient.HttpClient` (interface) → `typeof fetch`: `(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>`
- `HttpClient.HttpClient` (namespace) → `typeof fetch`, `RequestInit`, `Response`
- `HttpClient.HttpClient` → `op<{ errors: …; deps: { fetch: typeof fetch } }>('loadUser')(async ({ deps, signal }) => deps.fetch(url, { signal }))`
- `HttpClient.execute` → `const res = await use(send(new Request(url, init)))`; without the recipe `await fetch(request, { signal })`
- `HttpClient.get` → `const res = await use(send(url))`
- `HttpClient.query` → `await use(send(url, { method: 'QUERY', body, headers: { 'content-type': 'application/json' } }))`
- `HttpClient.head` → `await use(send(url, { method: 'HEAD' }))`
- `HttpClient.post` → `await use(send(url, { method: 'POST', body: JSON.stringify(input), headers: { 'content-type': 'application/json' } }))`
- `HttpClient.patch` → `await use(send(url, { method: 'PATCH', body }))`
- `HttpClient.put` → `await use(send(url, { method: 'PUT', body }))`
- `HttpClient.del` → `await use(send(url, { method: 'DELETE' }))`
- `HttpClient.options` → `await use(send(url, { method: 'OPTIONS' }))`
- `HttpClient.transform` → `const withLog = (f: typeof fetch): typeof fetch => async (input, init) => { const res = await f(input, init); log(res.status); return res }`
- `HttpClient.transformResponse` → `const withEnvelope = (f: typeof fetch): typeof fetch => async (i, init) => unwrap(await f(i, init))`
- `HttpClient.filterStatusOk` → `if (!res.ok) return fail(new HttpStatusError({ status: res.status, url: res.url }))`
- `HttpClient.make` → `const client: typeof fetch = async (input, init) => myTransport(new Request(input, init))`
- `HttpClient.mapRequest` → `const withBase = (f: typeof fetch, base: string): typeof fetch => (input, init) => f(new URL(String(input), base), init)`
- `HttpClient.mapRequestEffect` → `const withAuth = (f: typeof fetch, token: () => Promise<string>): typeof fetch => async (input, init) => { const h = new Headers(init?.headers); h.set('authorization', 'Bearer ' + await token()); return f(input, { ...init, headers: h }) }`
- `HttpClient.mapRequestInput` → `const client = inner(outer(fetch))`: nesting order decides which wrapper sees the request first
- `HttpClient.mapRequestInputEffect` → `const client = withAuth(withBase(fetch, base), token)`
- `HttpClient.tapRequest` → `const withRequestLog = (f: typeof fetch): typeof fetch => (input, init) => { log(init?.method ?? 'GET', String(input)); return f(input, init) }`
- `HttpClient.followRedirects` → `fetch(url, { redirect: 'follow', signal })` (the default, up to 20 hops); `redirect: 'manual'` to handle `3xx` yourself, `'error'` to reject
- `HttpClient.isTransientError` → `const isTransient = (e: NetworkError | HttpStatusError) => e.name === 'NetworkError' || [408, 429, 500, 502, 503, 504].includes(e.status)`
- `HttpClient.isTransientResponse` → `const isTransientStatus = (res: Response) => [408, 429, 500, 502, 503, 504].includes(res.status)`

**Covered by an open standard** (`standard`, 3)

- `HttpClient.TracerDisabledWhen` → `new UndiciInstrumentation({ ignoreRequestHook: (req) => req.path === '/health' })`
- `HttpClient.TracerHeaderFilter` → `new UndiciInstrumentation({ headersToSpanAttributes: { requestHeaders: ['x-request-id'], responseHeaders: ['content-type'] } })`
- `HttpClient.TracerPropagationEnabled` → `propagation.inject(context.active(), headers, { set: (h, k, v) => h.set(k, v) })` when you want it; leave it out for third-party hosts

**The concept is gone; write this instead** (`not-needed`, 3)

- `HttpClient.isHttpClient` → Nothing to write: `typeof deps.fetch === 'function'`
- `HttpClient.makeWith` → Nothing to write: compose wrappers, `const client = withAuth(withBaseUrl(fetch))`
- `HttpClient.layerMergedContext` → Nothing to write: `wire({ fetch: ({ auth }: { auth: Auth }) => withAuth(fetch, auth.token) })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `HttpClient.withCookiesRef` → `const withJar = (f: typeof fetch, jar: CookieJar): typeof fetch => async (input, init) => { const url = String(input instanceof Request ? input.url : input); const h = new Headers(init?.headers); h.set('cookie', await jar.getCookieString(url)); const res = await f(input, { ...init, headers: h }); for (const c of res.headers.getSetCookie()) await jar.setCookie(c, url); return res }` with `tough-cookie`

**Provided or proposed by better-effect, or still open** (19)

- `HttpClient.catch` → `orElse(send(url), () => send(mirrorUrl))` (`core`)
- `HttpClient.catchTag` → `recover(send(url), { NetworkError: () => undefined })`: `Op<Response | undefined, HttpStatusError, …>` (`core`)
- `HttpClient.catchTags` → `recover(send(url), { NetworkError: () => cached, HttpStatusError: (e) => fallbackFor(e.status) })` (`core`)
- `HttpClient.filterOrElse` → `const res = await use(send(url)); if (!isFresh(res)) return use(send(originUrl))` (`core`)
- `HttpClient.filterOrFail` → `if (res.headers.get('content-type') !== 'application/json') return fail(new BadBody({ url, reason: 'content-type' }))` (`core`)
- `HttpClient.filterStatus` → `if (res.status !== 200 && res.status !== 404) return fail(new HttpStatusError({ status: res.status, url }))` (`core`)
- `HttpClient.Retry` → The options object of `retry` from `@better-effect/schedule`: `{ times, delay | policy, retryIf, retryOnError }` (`package`)
- `HttpClient.retry` → `retry(send(url), { times: 3, policy: exponential({ base: 100 }) })` (`package`)
- `HttpClient.retryTransient` → `retry(send(url), { policy: ({ attempt, error }) => attempt > 3 || !isTransient(error) ? undefined : (error.name === 'HttpStatusError' ? error.retryAfterMs : undefined) ?? 200 * 2 ** (attempt - 1) })` (`package`)
- `HttpClient.timeout` → `timeout(send(url), 5_000)`; the abort reaches the socket because `send` forwards `signal` (`core`)
- `HttpClient.WithRateLimiter` → Q-C22-03. Today: `{ limit: number; interval: number }` options of `p-throttle` (`open`)
- `HttpClient.withRateLimiter` → Q-C22-03. Today: `const limited = pThrottle({ limit: 10, interval: 1000 })((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init))`, used as the `fetch` dep; for a concurrency cap, `@better-effect/sync` `semaphore` (`open`)
- `HttpClient.WithCircuitBreaker` → Q-C22-02. Today: the options of `cockatiel`'s `circuitBreaker(handleAll, { halfOpenAfter, breaker })` (`open`)
- `HttpClient.withCircuitBreaker` → Q-C22-02. Today: `const breaker = circuitBreaker(handleWhen(isTransient), { halfOpenAfter: 10_000, breaker: new ConsecutiveBreaker(5) }); const res = await breaker.execute(({ signal }) => fetch(url, { signal }), signal)` with `cockatiel` (`open`)
- `HttpClient.circuitBreakerClassifier` → Q-C22-02. Today: `const isTransient = (e: unknown) => e instanceof NetworkError || (e instanceof HttpStatusError && [408, 429, 500, 502, 503, 504].includes(e.status))` passed to `handleWhen` (`open`)
- `HttpClient.tap` → `tap(send(url), (res) => { requests.add(1, { status: res.status }) })` (`core`)
- `HttpClient.tapError` → Q-C08-02. Today: `const out = await use(settle(send(url))); if (out.kind === 'failure') { log(out.error); return fail(out.error) }` (`open`)
- `HttpClient.withScope` → `scope(async (group) => { const res = await use(send(url)); … }, { onExit: 'abort' })`: leaving the scope aborts `signal`, which aborts the request and an unread body (`core`)
- `HttpClient.SpanNameGenerator` → `withSpan('GET /users/:id', send(url))` (`package`)

## Use these instead

<!-- voice3 30 Nov -->
**Circuit breaker (DL-73, 30 Nov):** `withCircuitBreaker` maps to the breaker in `@better-effect/schedule` around the `fetch` airlock, not to a library: the `cockatiel` lines in the rows above are the earlier assumption, kept until the breaker API exists (Q-API-schedule-11). Library breakers stay recipes for shared stores (Q-CB-01).


`effect/http/HttpClient`: a client for people who found `fetch` insufficiently parameterised.

- Nothing to install: `fetch` with `AbortSignal`; `retry` from `@better-effect/schedule`, `timeout` from `@better-effect/core`, `withSpan` from `@better-effect/opentelemetry`
- [ky](https://www.npmjs.com/package/ky): `fetch` wrapper with hooks, retries honouring `Retry-After`, timeouts, base URL. Fits because: promise-based and `signal`-aware, so `airlock({ classify: toFailure })((signal) => ky.get(url, { signal }).json())` is the whole integration.
- [undici](https://www.npmjs.com/package/undici): pools, proxies, interceptors and `MockAgent` for Node. Fits because: configures the global dispatcher; call sites stay `fetch`.
- [cockatiel](https://www.npmjs.com/package/cockatiel): circuit breaker, bulkhead and timeout policies. Fits because: policies take and forward an `AbortSignal`; interim answer for Q-C22-02.
- [p-throttle](https://www.npmjs.com/package/p-throttle): rate-limit a promise-returning function. Fits because: wraps `fetch` without changing its signature; interim answer for Q-C22-03.
- [@opentelemetry/instrumentation-undici](https://www.npmjs.com/package/@opentelemetry/instrumentation-undici): client spans and trace-context injection for `fetch` on Node. Fits because: standard OpenTelemetry instrumentation instead of per-client tracer switches.

## Notes and gaps

- **The recipe** (app-owned today, own words, erasable TypeScript): `class NetworkError extends NamedError('NetworkError')<{ url: string; cause: unknown }> {}`; `class HttpStatusError extends NamedError('HttpStatusError')<{ status: number; url: string; retryAfterMs?: number }> {}`; `const send = (input: string | URL | Request, init?: RequestInit) => op<{ errors: NetworkError | HttpStatusError; deps: { fetch: typeof fetch } }>('loadUser')(async ({ deps, signal, fail, now }) => { const url = String(input instanceof Request ? input.url : input); const res = await deps.fetch(input, { ...init, signal }).catch((cause) => { if (signal.aborted) throw cause; return fail(new NetworkError({ url, cause })); }); if (!res.ok) return fail(new HttpStatusError({ status: res.status, url, retryAfterMs: parseRetryAfter(res.headers.get('retry-after'), now()) })); return res; })`. `parseRetryAfter` is in `http/Headers`. An abort is rethrown so `settle` reports `aborted`, not a network failure.
- **Open, Q-C22-01** (asked in `http/index`): ship this lifter and its two failure classes, or document the recipe only.
- **Open, Q-C22-02:** circuit breaker for ops: a `breaker` in `@better-effect/schedule` (PT-23 is cited by CC-02) or a library pick (`cockatiel`, `opossum`)? Must agree with the fate of `persistence/CircuitBreaker` (C25).
- **Open, Q-C22-03:** rate limiter for ops: a primitive in `@better-effect/sync`/`@better-effect/schedule` or a library pick (`p-throttle`)? Must agree with the fate of `persistence/RateLimiter` (C25).
- Existing questions referenced, not re-asked: Q-C08-01 (bare timeout error), Q-C08-02 (observe a failure without handling it), Q-C12-02 (`withSpan` span options).
- A response is only headers until the body is read. Upstream ties the unread body to a scope; with `fetch`, forwarding `signal` does the same, and `await res.body?.cancel()` releases a body you decide not to read.
- CC-06 applies with force here: a timed-out `POST` may already have been processed. `retryTransient`-style policies belong on idempotent requests or on requests with an idempotency key.

---
<!-- file: api/packages/effect/http/HttpClientError.md -->

# packages/effect/http/HttpClientError → better-effect

Upstream purpose: The client's error model: one wrapper error holding the request, an optional response and a `reason`, where the reason is one of transport failure, body-encode failure, invalid URL, rejected status code, decode failure or unexpectedly empty body; plus a serializable schema for it and internal helpers that mark header names to hide when the error is printed.

Module disposition: core → a flat union of `NamedError` failures declared by the op: `NetworkError | HttpStatusError | BadBody | EmptyBodyError | ParseError`

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (14)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `isHttpClientError` | const | `platform` | `e.name === 'NetworkError' \|\| e.name === 'HttpStatusError'`; usually `recover(op, { NetworkError: …, HttpStatusError: … })` | `name` narrows a flat union |
| `HttpClientError` | class | `not-needed` | `type HttpFailure = NetworkError \| HttpStatusError \| BadBody \| EmptyBodyError \| ParseError` | Failures are flat `NamedError` unions (CONVENTIONS); no wrapper with a `reason` inside |
| `addResponseRedactedNames` | const | `not-needed` | Nothing to write: `HttpStatusError` stores `status` and `url`, not the response headers | An error that never holds secrets has nothing to redact. Upstream export is internal |
| `addFailureRedactedNames` | const | `not-needed` | Nothing to write: do not put `init.headers` on a failure | Same; and there is no fiber whose names need copying (DL-01). Upstream export is internal |
| `TransportError` | class | `core` | `class NetworkError extends NamedError('NetworkError')<{ url: string; cause: unknown }> {}` | DNS, TLS, reset, offline: whatever makes `fetch` reject with a `TypeError`. App-defined with `NamedError` (Q-C22-01) |
| `EncodeError` | class | `not-needed` | Nothing to declare: `JSON.stringify` throwing is a defect; a schema mismatch on your own input is `ParseError` from `@better-effect/schema` | Misuse is a native throw (DL-27) |
| `InvalidUrlError` | class | `platform` | `if (!URL.canParse(input, base)) return fail(new BadUrl({ input }))`; for URLs written in source, let `new URL()` throw | `URL.canParse` is the non-throwing check; typed only when the URL is untrusted input (C17 convention) |
| `StatusCodeError` | class | `core` | `class HttpStatusError extends NamedError('HttpStatusError')<{ status: number; url: string; retryAfterMs?: number }> {}` | Carries what handlers and retry policies need; read the error body before failing if you need it: `body: await res.text()` |
| `DecodeError` | class | `package` | `const json = await res.json().catch((cause) => fail(new BadBody({ url, cause }))); return use(decode(User)(json))` | Two distinct failures: not JSON (`BadBody`, app-defined) and wrong shape (`ParseError` from `@better-effect/schema`) |
| `EmptyBodyError` | class | `core` | `if (res.status === 204 \|\| res.body === null) return fail(new EmptyBodyError({ url }))` | Or return `undefined` and say so in the op's value type |
| `RequestError` | type | `platform` | `type RequestFailure = NetworkError \| BadUrl` | A union type you only write if a signature needs it |
| `ResponseError` | type | `platform` | `type ResponseFailure = HttpStatusError \| BadBody \| EmptyBodyError \| ParseError` | Same |
| `HttpClientErrorReason` | type | `platform` | `type HttpFailure = NetworkError \| BadUrl \| HttpStatusError \| BadBody \| EmptyBodyError \| ParseError` | The union is the op's declared `errors` (DL-02) |
| `HttpClientErrorSchema` | class | `open` | Q-C11-09. Today: `z.discriminatedUnion('name', [z.object({ name: z.literal('HttpStatusError'), status: z.number(), url: z.string() }), z.object({ name: z.literal('NetworkError'), url: z.string() })])` and rebuild the class after `decode` | Sending typed failures across a process boundary is the recorded question Q-C11-09 (schema-backed `NamedError`); not re-asked here |

## You already have this

An error that contains a reason that contains the error. better-effect skips the envelope.

**Already in the language or runtime** (`platform`, 5)

- `HttpClientError.isHttpClientError` → `e.name === 'NetworkError' || e.name === 'HttpStatusError'`; usually `recover(op, { NetworkError: …, HttpStatusError: … })`
- `HttpClientError.InvalidUrlError` → `if (!URL.canParse(input, base)) return fail(new BadUrl({ input }))`; for URLs written in source, let `new URL()` throw
- `HttpClientError.RequestError` (type) → `type RequestFailure = NetworkError | BadUrl`
- `HttpClientError.ResponseError` (type) → `type ResponseFailure = HttpStatusError | BadBody | EmptyBodyError | ParseError`
- `HttpClientError.HttpClientErrorReason` (type) → `type HttpFailure = NetworkError | BadUrl | HttpStatusError | BadBody | EmptyBodyError | ParseError`

**The concept is gone; write this instead** (`not-needed`, 4)

- `HttpClientError.HttpClientError` → `type HttpFailure = NetworkError | HttpStatusError | BadBody | EmptyBodyError | ParseError`
- `HttpClientError.addResponseRedactedNames` → Nothing to write: `HttpStatusError` stores `status` and `url`, not the response headers
- `HttpClientError.addFailureRedactedNames` → Nothing to write: do not put `init.headers` on a failure
- `HttpClientError.EncodeError` → Nothing to declare: `JSON.stringify` throwing is a defect; a schema mismatch on your own input is `ParseError` from `@better-effect/schema`

**Provided or proposed by better-effect, or still open** (5)

- `HttpClientError.TransportError` → `class NetworkError extends NamedError('NetworkError')<{ url: string; cause: unknown }> {}` (`core`)
- `HttpClientError.StatusCodeError` → `class HttpStatusError extends NamedError('HttpStatusError')<{ status: number; url: string; retryAfterMs?: number }> {}` (`core`)
- `HttpClientError.DecodeError` → `const json = await res.json().catch((cause) => fail(new BadBody({ url, cause }))); return use(decode(User)(json))` (`package`)
- `HttpClientError.EmptyBodyError` → `if (res.status === 204 || res.body === null) return fail(new EmptyBodyError({ url }))` (`core`)
- `HttpClientError.HttpClientErrorSchema` → Q-C11-09. Today: `z.discriminatedUnion('name', [z.object({ name: z.literal('HttpStatusError'), status: z.number(), url: z.string() }), z.object({ name: z.literal('NetworkError'), url: z.string() })])` and rebuild the class after `decode` (`open`)

## Use these instead

`HttpClientError`: fourteen exports describing the three things that can go wrong with a request.

- Nothing to install: `NamedError` from `@better-effect/core`, `ParseError` from `@better-effect/schema`, `URL.canParse`
- [ky](https://www.npmjs.com/package/ky): ready-made `HTTPError` / `TimeoutError` classes if you prefer a library's. Fits because: map them to tags in one `airlock` mapper.
- [valibot](https://www.npmjs.com/package/valibot): validate response bodies. Fits because: Standard Schema, feeds `decode(schema)(input)`.

## Notes and gaps

- The class names `NetworkError`, `HttpStatusError`, `BadBody`, `EmptyBodyError`, `BadUrl` belong to the recipe (see `http/HttpClient` notes). If Q-C22-01 is answered with 'ship it', these become exports and the names need a decision.
- Aborts are not failures: a request cancelled by `signal` surfaces as `aborted` through `settle`, never as `NetworkError`.

---
<!-- file: api/packages/effect/http/HttpClientRequest.md -->

# packages/effect/http/HttpClientRequest → better-effect

Upstream purpose: An immutable description of an outgoing request (method, URL, query parameters, fragment, headers, body) with one constructor per method and a long list of copy-and-modify helpers for headers, auth, URL parts and each body kind, plus conversion to and from the Web `Request`.

Module disposition: platform → `new Request(url, init)`, or simply the `(url, init)` arguments of `fetch`; `URL` and `URLSearchParams` for the address

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (56)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `isHttpClientRequest` | const | `platform` | `x instanceof Request` | Brand checks exist because upstream values are opaque; a platform class needs none |
| `HttpClientRequest` | interface | `platform` | `Request` (Fetch Standard), or the pair `[url: URL, init: RequestInit]` | Immutable already: `new Request(req, overrides)` copies |
| `Options` | interface | `platform` | `RequestInit` | DOM lib type |
| `Options` | namespace | `platform` | `Omit<RequestInit, 'body'>` or `Omit<RequestInit, 'method'>` | The namespace holds with/without-body option variants; `Omit` spells them |
| `makeWith` | function | `platform` | `new Request(url, { method, headers, body })` | Constructor |
| `empty` | const | `platform` | `const init: RequestInit = {}` | An empty object: `GET`, no headers, no body |
| `make` | const | `platform` | `const post = (url: string \| URL, init?: RequestInit) => new Request(url, { ...init, method: 'POST' })` | A one-line function if you want method shortcuts |
| `get` | const | `platform` | `new Request(url)`; or `send(url)` | `GET` is the default |
| `query` | const | `platform` | `new Request(url, { method: 'QUERY', body })` | Non-standard method, passed through as written |
| `post` | const | `platform` | `new Request(url, { method: 'POST', body })` | `RequestInit` is a plain object; spread it |
| `patch` | const | `platform` | `new Request(url, { method: 'PATCH', body })` | Upper case matters for `PATCH` |
| `put` | const | `platform` | `new Request(url, { method: 'PUT', body })` | `RequestInit` is a plain object; spread it |
| `delete` | re-export | `platform` | `new Request(url, { method: 'DELETE' })` | A string, so no keyword clash |
| `head` | const | `platform` | `new Request(url, { method: 'HEAD' })` | `RequestInit` is a plain object; spread it |
| `options` | const | `platform` | `new Request(url, { method: 'OPTIONS' })` | `RequestInit` is a plain object; spread it |
| `trace` | const | `platform` | `http.request(url, { method: 'TRACE' })` from `node:http` | `fetch` forbids `TRACE` by specification; you need the runtime's low-level client, and probably a second opinion |
| `modify` | const | `platform` | `new Request(req, { headers, method })`, or `{ ...init, ...overrides }` | Copy with overrides |
| `setMethod` | const | `platform` | `{ ...init, method: 'PUT' }` | `RequestInit` is a plain object; spread it |
| `setHeader` | const | `platform` | `const h = new Headers(init.headers); h.set('x-id', id); const next = { ...init, headers: h }` | See `http/Headers` |
| `appendHeader` | const | `platform` | `h.append('accept', 'text/csv')` | `Headers.append` |
| `setHeaders` | const | `platform` | `{ ...init, headers: { ...Object.fromEntries(new Headers(init.headers)), ...more } }` | Spread; lower-case the keys of `more` if they may collide |
| `updateHeaders` | const | `platform` | `{ ...init, headers: f(new Headers(init.headers)) }` | Function application |
| `removeHeader` | const | `platform` | `h.delete('authorization')` | `Headers.delete` |
| `basicAuth` | const | `platform` | `headers: { authorization: 'Basic ' + btoa(user + ':' + pass) }` | For non-Latin-1 credentials: `Buffer.from(user + ':' + pass).toString('base64')`. Keep secrets as `redacted` and `reveal` them here (`@better-effect/config` proposal) |
| `bearerToken` | const | `platform` | `headers: { authorization: 'Bearer ' + reveal(token) }` | `reveal` from the accepted `redacted`/`reveal` proposal |
| `accept` | const | `platform` | `headers: { accept: 'text/csv' }` | A header |
| `acceptJson` | const | `platform` | `headers: { accept: 'application/json' }` | A header, with a shorter name than its helper |
| `upgrade` | const | `platform` | `new WebSocket(url)` for WebSocket; other protocols: `http.request(url, { headers: { connection: 'Upgrade', upgrade: 'proto' } }).on('upgrade', (res, socket) => …)` | `fetch` cannot upgrade a connection; `WebSocket` is global on Node ≥ 24, Bun, Deno, Workers and browsers |
| `setUrl` | const | `platform` | `new Request(new URL('/v2/users', base), req)` | `URL` holds path, query and fragment |
| `prependUrl` | const | `platform` | `new URL(path.replace(/^\//, ''), base.endsWith('/') ? base : base + '/')` | `new URL(relative, base)` does the slash handling once the base ends in `/` |
| `appendUrl` | const | `platform` | `new URL('users/' + encodeURIComponent(id), base)` | Encode path segments yourself |
| `updateUrl` | const | `platform` | `new Request(f(req.url), req)` | Function application |
| `setUrlParam` | const | `platform` | `url.searchParams.set('page', '2')` | `URLSearchParams` |
| `setUrlParams` | const | `platform` | `for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v))` | Loop; skip `undefined` values |
| `appendUrlParam` | const | `platform` | `url.searchParams.append('tag', 'a')` | `URLSearchParams.append` |
| `appendUrlParams` | const | `platform` | `for (const t of tags) url.searchParams.append('tag', t)` | Loop |
| `setHash` | const | `platform` | `url.hash = 'section'` | Fragments are never sent to the server; this only matters for links |
| `removeHash` | const | `platform` | `url.hash = ''` | Assignment |
| `setBody` | const | `platform` | `{ ...init, body }` | `fetch` derives `Content-Type` for strings, `URLSearchParams`, `FormData` and typed `Blob`s, and `Content-Length` for sized bodies |
| `CompressionAlgorithm` | type | `platform` | `CompressionFormat`: `'gzip' \| 'deflate' \| 'deflate-raw'` | DOM lib type for `CompressionStream` |
| `CompressionOptions` | interface | `platform` | `{ format: CompressionFormat }` | One field |
| `compressBody` | const | `standard` | `fetch(url, { method: 'POST', body: new Blob([text]).stream().pipeThrough(new CompressionStream('gzip')), headers: { 'content-encoding': 'gzip' }, duplex: 'half', signal })` | Compression Streams standard; the server must accept compressed requests |
| `bodyUint8Array` | const | `platform` | `{ method: 'POST', body: bytes, headers: { 'content-type': 'application/octet-stream' } }` | `RequestInit` is a plain object; spread it |
| `bodyText` | const | `platform` | `{ method: 'POST', body: text }` | Defaults to `text/plain;charset=UTF-8` |
| `bodyJson` | const | `platform` | `{ method: 'POST', body: JSON.stringify(value), headers: { 'content-type': 'application/json' } }` | A `JSON.stringify` throw is a defect |
| `bodyJsonUnsafe` | const | `platform` | `{ method: 'POST', body: JSON.stringify(value), headers: { 'content-type': 'application/json' } }` | Same expression |
| `schemaBodyJson` | const | `open` | Q-C08-11. Today: `body: JSON.stringify(value satisfies z.input<typeof CreateUser>)` | Needs a schema encode direction (Q-C08-11, already recorded) |
| `bodyUrlParams` | const | `platform` | `{ method: 'POST', body: new URLSearchParams({ a: '1' }) }` | Content type set by `fetch` |
| `bodyFormData` | const | `platform` | `{ method: 'POST', body: form }` | Boundary set by `fetch` |
| `bodyFormDataRecord` | const | `platform` | `const form = new FormData(); for (const [k, val] of Object.entries(rec)) form.append(k, val instanceof Blob ? val : String(val))` | See `http/HttpBody#formDataRecord` |
| `bodyStream` | const | `standard` | `{ method: 'POST', body: readable, duplex: 'half' }` | Web Streams; `duplex: 'half'` is required for stream bodies |
| `bodyFile` | const | `platform` | `{ method: 'PUT', body: await openAsBlob(path) }` (`node:fs`) | See `http/HttpBody#file` for Bun and Deno |
| `toUrl` | function | `platform` | `const url = URL.canParse(s, base) ? new URL(s, base) : undefined` | `undefined` instead of `Option` |
| `fromWeb` | const | `not-needed` | Nothing to convert: it is a `Request` | The Web type is the model |
| `toWebResult` | const | `not-needed` | Nothing to convert; validate the address with `URL.canParse` first if it is untrusted | Same |
| `toWeb` | const | `not-needed` | Nothing to convert: `new Request(url, init)` | Same |

## You already have this

Fifty-six ways to build an object literal with a `method` and a `url` in it.

**Already in the language or runtime** (`platform`, 50)

- `HttpClientRequest.isHttpClientRequest` → `x instanceof Request`
- `HttpClientRequest.HttpClientRequest` (interface) → `Request` (Fetch Standard), or the pair `[url: URL, init: RequestInit]`
- `HttpClientRequest.Options` (interface) → `RequestInit`
- `HttpClientRequest.Options` (namespace) → `Omit<RequestInit, 'body'>` or `Omit<RequestInit, 'method'>`
- `HttpClientRequest.makeWith` → `new Request(url, { method, headers, body })`
- `HttpClientRequest.empty` → `const init: RequestInit = {}`
- `HttpClientRequest.make` → `const post = (url: string | URL, init?: RequestInit) => new Request(url, { ...init, method: 'POST' })`
- `HttpClientRequest.get` → `new Request(url)`; or `send(url)`
- `HttpClientRequest.query` → `new Request(url, { method: 'QUERY', body })`
- `HttpClientRequest.post` → `new Request(url, { method: 'POST', body })`
- `HttpClientRequest.patch` → `new Request(url, { method: 'PATCH', body })`
- `HttpClientRequest.put` → `new Request(url, { method: 'PUT', body })`
- `HttpClientRequest.delete` → `new Request(url, { method: 'DELETE' })`
- `HttpClientRequest.head` → `new Request(url, { method: 'HEAD' })`
- `HttpClientRequest.options` → `new Request(url, { method: 'OPTIONS' })`
- `HttpClientRequest.trace` → `http.request(url, { method: 'TRACE' })` from `node:http`
- `HttpClientRequest.modify` → `new Request(req, { headers, method })`, or `{ ...init, ...overrides }`
- `HttpClientRequest.setMethod` → `{ ...init, method: 'PUT' }`
- `HttpClientRequest.setHeader` → `const h = new Headers(init.headers); h.set('x-id', id); const next = { ...init, headers: h }`
- `HttpClientRequest.appendHeader` → `h.append('accept', 'text/csv')`
- `HttpClientRequest.setHeaders` → `{ ...init, headers: { ...Object.fromEntries(new Headers(init.headers)), ...more } }`
- `HttpClientRequest.updateHeaders` → `{ ...init, headers: f(new Headers(init.headers)) }`
- `HttpClientRequest.removeHeader` → `h.delete('authorization')`
- `HttpClientRequest.basicAuth` → `headers: { authorization: 'Basic ' + btoa(user + ':' + pass) }`
- `HttpClientRequest.bearerToken` → `headers: { authorization: 'Bearer ' + reveal(token) }`
- `HttpClientRequest.accept` → `headers: { accept: 'text/csv' }`
- `HttpClientRequest.acceptJson` → `headers: { accept: 'application/json' }`
- `HttpClientRequest.upgrade` → `new WebSocket(url)` for WebSocket; other protocols: `http.request(url, { headers: { connection: 'Upgrade', upgrade: 'proto' } }).on('upgrade', (res, socket) => …)`
- `HttpClientRequest.setUrl` → `new Request(new URL('/v2/users', base), req)`
- `HttpClientRequest.prependUrl` → `new URL(path.replace(/^\//, ''), base.endsWith('/') ? base : base + '/')`
- `HttpClientRequest.appendUrl` → `new URL('users/' + encodeURIComponent(id), base)`
- `HttpClientRequest.updateUrl` → `new Request(f(req.url), req)`
- `HttpClientRequest.setUrlParam` → `url.searchParams.set('page', '2')`
- `HttpClientRequest.setUrlParams` → `for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v))`
- `HttpClientRequest.appendUrlParam` → `url.searchParams.append('tag', 'a')`
- `HttpClientRequest.appendUrlParams` → `for (const t of tags) url.searchParams.append('tag', t)`
- `HttpClientRequest.setHash` → `url.hash = 'section'`
- `HttpClientRequest.removeHash` → `url.hash = ''`
- `HttpClientRequest.setBody` → `{ ...init, body }`
- `HttpClientRequest.CompressionAlgorithm` (type) → `CompressionFormat`: `'gzip' | 'deflate' | 'deflate-raw'`
- `HttpClientRequest.CompressionOptions` (interface) → `{ format: CompressionFormat }`
- `HttpClientRequest.bodyUint8Array` → `{ method: 'POST', body: bytes, headers: { 'content-type': 'application/octet-stream' } }`
- `HttpClientRequest.bodyText` → `{ method: 'POST', body: text }`
- `HttpClientRequest.bodyJson` → `{ method: 'POST', body: JSON.stringify(value), headers: { 'content-type': 'application/json' } }`
- `HttpClientRequest.bodyJsonUnsafe` → `{ method: 'POST', body: JSON.stringify(value), headers: { 'content-type': 'application/json' } }`
- `HttpClientRequest.bodyUrlParams` → `{ method: 'POST', body: new URLSearchParams({ a: '1' }) }`
- `HttpClientRequest.bodyFormData` → `{ method: 'POST', body: form }`
- `HttpClientRequest.bodyFormDataRecord` → `const form = new FormData(); for (const [k, val] of Object.entries(rec)) form.append(k, val instanceof Blob ? val : String(val))`
- `HttpClientRequest.bodyFile` → `{ method: 'PUT', body: await openAsBlob(path) }` (`node:fs`)
- `HttpClientRequest.toUrl` → `const url = URL.canParse(s, base) ? new URL(s, base) : undefined`

**Covered by an open standard** (`standard`, 2)

- `HttpClientRequest.compressBody` → `fetch(url, { method: 'POST', body: new Blob([text]).stream().pipeThrough(new CompressionStream('gzip')), headers: { 'content-encoding': 'gzip' }, duplex: 'half', signal })`
- `HttpClientRequest.bodyStream` → `{ method: 'POST', body: readable, duplex: 'half' }`

**The concept is gone; write this instead** (`not-needed`, 3)

- `HttpClientRequest.fromWeb` → Nothing to convert: it is a `Request`
- `HttpClientRequest.toWebResult` → Nothing to convert; validate the address with `URL.canParse` first if it is untrusted
- `HttpClientRequest.toWeb` → Nothing to convert: `new Request(url, init)`

**Provided or proposed by better-effect, or still open** (1)

- `HttpClientRequest.schemaBodyJson` → Q-C08-11. Today: `body: JSON.stringify(value satisfies z.input<typeof CreateUser>)` (`open`)

## Use these instead

`HttpClientRequest`: `Request`, but you can pipe it.

- Nothing to install: `Request`, `RequestInit`, `URL`, `URLSearchParams`, `Headers`, `CompressionStream`
- [ky](https://www.npmjs.com/package/ky): base URL (`prefixUrl`), `searchParams`, `json` and auth hooks as options. Fits because: option-object style, no builder chain to learn.
- [ofetch](https://www.npmjs.com/package/ofetch): `$fetch.create({ baseURL, headers })` with `query` and `body` auto-serialization. Fits because: works on Node, Workers and browsers; promise API.

## Notes and gaps

- Upstream keeps URL, query parameters and fragment as separate fields so helpers can edit them; `URL` does the same job with `pathname`, `searchParams` and `hash`.
- `schemaBodyJson` is the only row without a settled answer, and it is the existing Q-C08-11.
- `UrlParams` (the upstream query-parameter collection) is its own module in batch C23 (`http/UrlParams`); the rows here already assume `URLSearchParams`.

---
<!-- file: api/packages/effect/http/HttpClientResponse.md -->

# packages/effect/http/HttpClientResponse → better-effect

Upstream purpose: The client's view of a response: status, headers, cookies and lazy body accessors, with schema-driven decoders for the body alone or for status + headers + body together, status matching and filtering, body streaming, and `Link` header resolution.

Module disposition: platform → `Response` (Fetch Standard), with `decode(schema)(await res.json())` from `@better-effect/schema` for typed bodies

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (15)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `schemaBodyJson` | re-export | `package` | `const user = await use(decode(User)(await res.json()))` | Curried `decode` from `@better-effect/schema`, failing with `ParseError`; `User` is any Standard Schema validator (valibot in these snippets) |
| `schemaBodyUrlParams` | re-export | `package` | `await use(decode(Token)(Object.fromEntries(new URLSearchParams(await res.text()))))` | Form-encoded response bodies (OAuth token endpoints) |
| `schemaHeaders` | re-export | `package` | `await use(decode(RateHeaders)(Object.fromEntries(res.headers)))` | Header names arrive in lower case |
| `TypeId` | const | `not-needed` | Nothing to write: `res instanceof Response` | Brand checks exist because upstream values are opaque; a platform class needs none |
| `HttpClientResponse` | interface | `platform` | `Response`: `status`, `ok`, `headers`, `url`, `json()`, `text()`, `bytes()`, `arrayBuffer()`, `formData()`, `body` | A body can be read once; `res.clone()` if two readers need it |
| `fromWeb` | const | `not-needed` | Nothing to convert: it is a `Response` | The Web type is the model |
| `toWeb` | const | `not-needed` | Nothing to convert | Same |
| `schemaJson` | const | `package` | `await use(decode(Envelope)({ status: res.status, headers: Object.fromEntries(res.headers), body: await res.json() }))` | Build the object, validate it once |
| `schemaNoBody` | const | `package` | `await use(decode(Head)({ status: res.status, headers: Object.fromEntries(res.headers) }))` | Same without reading the body |
| `stream` | const | `standard` | `for await (const chunk of res.body!) { … }`; text lines: `splitLines(res.body!.pipeThrough(new TextDecoderStream()))` from `@better-effect/stream` | `Response.body` is a `ReadableStream<Uint8Array>` and async-iterable (Web Streams). `splitLines` is N-C08-05 / N-C18-01 |
| `matchStatus` | const | `platform` | `switch (res.status) { case 200: return use(decode(User)(await res.json())); case 404: return undefined; default: return fail(new HttpStatusError({ status: res.status, url: res.url })) }` | `switch`; for classes of status use `Math.trunc(res.status / 100)` |
| `filterStatus` | const | `core` | `if (!(res.status === 200 \|\| res.status === 304)) return fail(new HttpStatusError({ status: res.status, url: res.url }))` | An `if` plus `fail` |
| `filterStatusOk` | const | `platform` | `if (!res.ok) return fail(new HttpStatusError({ status: res.status, url: res.url }))` | `Response.ok` |
| `links` | const | `standard` | `LinkHeader.parse(res.headers.get('link') ?? '').refs.map((l) => ({ ...l, uri: new URL(l.uri, res.url).href }))` | RFC 8288; `new URL(relative, res.url)` makes targets absolute |
| `link` | const | `standard` | `const m = /<([^>]+)>;\s*rel="?next"?/.exec(res.headers.get('link') ?? ''); const next = m ? new URL(m[1]!, res.url) : undefined` | The paging case; feed it to the loop every API client writes (see `Stream#paginate` in the core ledger) |

## You already have this

The response type, except its `json()` returns something you still have to run.

**Already in the language or runtime** (`platform`, 3)

- `HttpClientResponse.HttpClientResponse` (interface) → `Response`: `status`, `ok`, `headers`, `url`, `json()`, `text()`, `bytes()`, `arrayBuffer()`, `formData()`, `body`
- `HttpClientResponse.matchStatus` → `switch (res.status) { case 200: return use(decode(User)(await res.json())); case 404: return undefined; default: return fail(new HttpStatusError({ status: res.status, url: res.url })) }`
- `HttpClientResponse.filterStatusOk` → `if (!res.ok) return fail(new HttpStatusError({ status: res.status, url: res.url }))`

**Covered by an open standard** (`standard`, 3)

- `HttpClientResponse.stream` → `for await (const chunk of res.body!) { … }`; text lines: `splitLines(res.body!.pipeThrough(new TextDecoderStream()))` from `@better-effect/stream`
- `HttpClientResponse.links` → `LinkHeader.parse(res.headers.get('link') ?? '').refs.map((l) => ({ ...l, uri: new URL(l.uri, res.url).href }))`
- `HttpClientResponse.link` → `const m = /<([^>]+)>;\s*rel="?next"?/.exec(res.headers.get('link') ?? ''); const next = m ? new URL(m[1]!, res.url) : undefined`

**The concept is gone; write this instead** (`not-needed`, 3)

- `HttpClientResponse.TypeId` → Nothing to write: `res instanceof Response`
- `HttpClientResponse.fromWeb` → Nothing to convert: it is a `Response`
- `HttpClientResponse.toWeb` → Nothing to convert

**Provided or proposed by better-effect, or still open** (6)

- `HttpClientResponse.schemaBodyJson` → `const user = await use(decode(User)(await res.json()))` (`package`)
- `HttpClientResponse.schemaBodyUrlParams` → `await use(decode(Token)(Object.fromEntries(new URLSearchParams(await res.text()))))` (`package`)
- `HttpClientResponse.schemaHeaders` → `await use(decode(RateHeaders)(Object.fromEntries(res.headers)))` (`package`)
- `HttpClientResponse.schemaJson` → `await use(decode(Envelope)({ status: res.status, headers: Object.fromEntries(res.headers), body: await res.json() }))` (`package`)
- `HttpClientResponse.schemaNoBody` → `await use(decode(Head)({ status: res.status, headers: Object.fromEntries(res.headers) }))` (`package`)
- `HttpClientResponse.filterStatus` → `if (!(res.status === 200 || res.status === 304)) return fail(new HttpStatusError({ status: res.status, url: res.url }))` (`core`)

## Use these instead

`HttpClientResponse`: `Response` with a schema parameter on every method name.

- Nothing to install: `Response`; `decode` from `@better-effect/schema`
- [valibot](https://www.npmjs.com/package/valibot): response validators. Fits because: Standard Schema; any compliant validator works with `decode(schema)(input)`.
- [http-link-header](https://www.npmjs.com/package/http-link-header): parse `Link` headers for pagination. Fits because: plain function, no dependencies.
- [ky](https://www.npmjs.com/package/ky): `.json(schema)`-style shortcuts if you want them. Fits because: promise API; still one `airlock` away.

## Notes and gaps

- Typed JSON in one line is the common case: `const user = await use(decode(User)(await res.json()))`. A body that is not JSON at all rejects in `res.json()`; map it with `z.catch(S, (cause) => fail(new BadBody({ url: res.url, cause })))` (see `http/HttpClientError#DecodeError`).
- Upstream exposes response cookies as a collection; with `fetch`, `res.headers.getSetCookie()` returns the raw values and `parseSetCookie` from `cookie` decodes them.

---
<!-- file: api/packages/effect/http/HttpEffect.md -->

# packages/effect/http/HttpEffect → better-effect

Upstream purpose: The glue between a request-handling effect and the outside world: run a handler and turn its outcome (success, failure, defect, interruption) into a sent response; hooks that run just before a response is sent; control over when the per-request scope closes for streaming bodies; and conversion of a handler to and from a Web `(Request) => Promise<Response>` function, optionally built from a layer.

Module disposition: out-of-scope (recipe: airlocks/hono.ts; Q-P3-18 open: disposition word) → a framework handler that calls `run(op, deps, { signal: request.signal })` and maps the `Result` to a `Response` (the Hono recipe (`airlocks/hono.ts`), the Fastify recipe (`airlocks/fastify.ts`), the Workers recipe (`airlocks/workers.ts`), the Lambda recipe (`airlocks/lambda.ts`))

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (12)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `toHandled` | const | `out-of-scope` | `app.get('/users/:id', async (c) => { const r = await run(loadUser(c.req.param('id')), deps, { signal: c.req.raw.signal }); return r.kind === 'ok' ? c.json(r.value) : toResponse(r.error) })` | Framework handler → `run(op, deps, { signal })` → `Response`; the per-platform packages wrap these lines. A defect comes back as `kind: 'defect'` and the edge rethrows it so it reaches the framework's error handler (`app.onError`), which answers 500 (DL-27). Exact helper names of the recipes are not fixed in G2: Q-C22-04; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `scopeDisableClose` | const | `platform` | `const stack = new AsyncDisposableStack(); stack.use(conn); const body = new ReadableStream({ pull, cancel: () => stack.disposeAsync() })`: the stream owns the resources, not the handler | Move ownership explicitly instead of disabling a scope. `AsyncDisposableStack` needs Node ≥ 24 or a polyfill; on Node 24 call the dispose function by hand (runtime floor note in CONVENTIONS) |
| `scopeTransferToStream` | const | `platform` | `return new Response(src.pipeThrough(new TransformStream({ flush: () => stack.disposeAsync() })), { headers })` plus `cancel` on the source for client disconnects | Cleanup runs when the body finishes or is cancelled (CC-05), which is what transferring the request scope to the stream achieves |
| `PreResponseHandler` | type | `out-of-scope` | `type After = MiddlewareHandler` in Hono (`hono`), i.e. `async (c, next) => { await next(); /* c.res is the response */ }` | Framework middleware type; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `appendPreResponseHandler` | const | `out-of-scope` | `app.use(async (c, next) => { await next(); c.res.headers.set('server-timing', timing()) })`; Fastify: `app.addHook('onSend', async (req, reply, payload) => { reply.header('server-timing', timing()); return payload })` | The framework owns this (DL-05); the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) only connect a handler to `run`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `appendPreResponseHandlerUnsafe` | const | `out-of-scope` | `c.set('afterResponse', fn)` read by one middleware after `await next()` | No fiber-owned request to mutate (DL-01); request-scoped state is the framework context; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `withPreResponseHandler` | const | `out-of-scope` | `app.use('/api/*', async (c, next) => { await next(); c.header('cache-control', 'no-store') })` | Scope it with the path pattern; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `toWebHandlerWith` | const | `out-of-scope` | `const handler = (req: Request) => app.fetch(req, env)`; without a framework: `const handler = async (req: Request) => { const r = await run(handle(req), deps, { signal: req.signal }); return r.kind === 'ok' ? r.value : toResponse(r.error) }` | Hono's `app.fetch` is already a Web handler; base context is the `deps` you pass to `run`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `toWebHandler` | const | `out-of-scope` | `export default { fetch: app.fetch }` (Workers, Bun, Deno); `serve({ fetch: app.fetch })` on Node | Web-standard handler; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `toWebHandlerLayerWith` | const | `package` | `const getDeps = lazy(() => wire({ db: () => openDb(url), users: ({ db }: { db: Db }) => usersRepo(db) }, { onBuildFailure: 'keep' })); const handler = async (req: Request) => { const deps = await getDeps(); return app.fetch(req, { deps }) }` | `lazy(wire(...))` from `@better-effect/wire`: built once per warm container, not retried after a failed build (the migrated `wire` sets `{ onBuildFailure: 'keep' }`, RT-04). A lease hands back the resource itself (`lease.adopt(…)`, DL-110); here the deps live as long as the container, so no lease is needed; exact `lazy` handle shape is N-C09-05 |
| `toWebHandlerLayer` | const | `package` | `const app = wire({ … }, { onBuildFailure: 'keep' })` as above; dispose on shutdown with the handle's dispose (`await using` in a long-lived process) | Same; the returned `dispose` upstream is the `wire()` result's async dispose |
| `fromWebHandler` | const | `platform` | `app.mount('/legacy', legacyHandler)` in Hono; inside an op: `await use(airlock({ classify: (cause) => new UpstreamFailed({ cause }) })((signal) => legacyHandler(new Request(req, { signal }))))` | A Web handler is a function; call it |

## You already have this

A module for turning a function that returns a response into a function that returns a response.

**Already in the language or runtime** (`platform`, 3)

- `HttpEffect.scopeDisableClose` → `const stack = new AsyncDisposableStack(); stack.use(conn); const body = new ReadableStream({ pull, cancel: () => stack.disposeAsync() })`: the stream owns the resources, not the handler
- `HttpEffect.scopeTransferToStream` → `return new Response(src.pipeThrough(new TransformStream({ flush: () => stack.disposeAsync() })), { headers })` plus `cancel` on the source for client disconnects
- `HttpEffect.fromWebHandler` → `app.mount('/legacy', legacyHandler)` in Hono; inside an op: `await use(airlock({ classify: (cause) => new UpstreamFailed({ cause }) })((signal) => legacyHandler(new Request(req, { signal }))))`

**Done by a recipe over the framework you already picked** (`out-of-scope`, recipe (Q-P3-18), 7)

- `HttpEffect.toHandled` → `app.get('/users/:id', async (c) => { const r = await run(loadUser(c.req.param('id')), deps, { signal: c.req.raw.signal }); return r.kind === 'ok' ? c.json(r.value) : toResponse(r.error) })`
- `HttpEffect.PreResponseHandler` (type) → `type After = MiddlewareHandler` in Hono (`hono`), i.e. `async (c, next) => { await next(); /* c.res is the response */ }`
- `HttpEffect.appendPreResponseHandler` → `app.use(async (c, next) => { await next(); c.res.headers.set('server-timing', timing()) })`; Fastify: `app.addHook('onSend', async (req, reply, payload) => { reply.header('server-timing', timing()); return payload })`
- `HttpEffect.appendPreResponseHandlerUnsafe` → `c.set('afterResponse', fn)` read by one middleware after `await next()`
- `HttpEffect.withPreResponseHandler` → `app.use('/api/*', async (c, next) => { await next(); c.header('cache-control', 'no-store') })`
- `HttpEffect.toWebHandlerWith` → `const handler = (req: Request) => app.fetch(req, env)`; without a framework: `const handler = async (req: Request) => { const r = await run(handle(req), deps, { signal: req.signal }); return r.kind === 'ok' ? r.value : toResponse(r.error) }`
- `HttpEffect.toWebHandler` → `export default { fetch: app.fetch }` (Workers, Bun, Deno); `serve({ fetch: app.fetch })` on Node

**Provided or proposed by better-effect, or still open** (2)

- `HttpEffect.toWebHandlerLayerWith` → `const wired = wire({ db: () => openDb(url), users: ({ db }: { db: Db }) => usersRepo(db) }, { onBuildFailure: 'keep' }); const handler = async (req: Request) => { const deps = unwrap(await run(wired)); return app.fetch(req, { deps }) }` (`package`)
- `HttpEffect.toWebHandlerLayer` → `const app = wire({ … }, { onBuildFailure: 'keep' })` as above; dispose on shutdown with the handle's dispose (`await using` in a long-lived process) (`package`)

## Use these instead

`HttpEffect`: everything needed to reach the point where `app.fetch` already was.

- Nothing to install: `(req: Request) => Promise<Response>` is the contract of Workers, Bun, Deno and (through `@hono/node-server`) Node
- [hono](https://www.npmjs.com/package/hono): web framework on Web `Request`/`Response`. Fits because: handlers are plain async functions; the framework behind the Hono recipe (`airlocks/hono.ts`).
- [fastify](https://www.npmjs.com/package/fastify): Node web framework with hooks and schema validation. Fits because: promise-based handlers and `request.signal`; the framework behind the Fastify recipe (`airlocks/fastify.ts`).
- [@hono/node-server](https://www.npmjs.com/package/@hono/node-server): serve a Web handler on Node's `http`. Fits because: keeps the handler runtime-neutral (C-02).

## Notes and gaps

- `toResponse` in the snippets is an app-owned function with an exhaustive `switch (e.name)`; because the op declares its `errors`, the compiler checks the switch (DL-02). See `http/HttpServerRespondable`.
- **Open, Q-C22-04** (asked in `http/index`): what the Hono recipe (`airlocks/hono.ts`) and the Fastify recipe (`airlocks/fastify.ts`) export. G2 names the packages but not their surface. The snippets here use only `run`, so they stay valid whatever the answer.
- Client disconnects: `c.req.raw.signal` (Hono) or `request.signal` (Fastify 5) aborts, the op's `signal` follows (CC-02), and no response needs to be produced.

---
<!-- file: api/packages/effect/http/HttpIncomingMessage.md -->

# packages/effect/http/HttpIncomingMessage → better-effect

Upstream purpose: The shared shape of anything that arrives over HTTP (a server's request or a client's response): headers, remote address and body readers (text, JSON, URL-encoded, bytes, stream), plus schema-driven decoders for body and headers, a body-size limit setting and a log-safe inspection helper.

Module disposition: platform → the Fetch Standard `Body` mixin shared by `Request` and `Response`: `text()`, `json()`, `formData()`, `bytes()`, `arrayBuffer()`, `body`

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (9)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | const | `not-needed` | Nothing to write | Brand checks exist because upstream values are opaque; a platform class needs none |
| `isHttpIncomingMessage` | const | `platform` | `x instanceof Request \|\| x instanceof Response` | Platform class checks |
| `JsonOptions` | interface | `platform` | `JSON.parse(await msg.text(), reviver)` | The only option is a reviver; `JSON.parse` takes it as its second argument |
| `HttpIncomingMessage` | interface | `platform` | `type Incoming = Request \| Response`; both have `headers`, `text()`, `json()`, `formData()`, `bytes()`, `body` | Remote address is not part of the Web types: Hono `getConnInfo(c).remote.address`, Fastify `request.ip` |
| `schemaBodyJson` | const | `package` | `const input = await use(decode(CreateUser)(await req.json()))` | Curried `decode` from `@better-effect/schema` → `ParseError`. Map a non-JSON body: `await req.json().catch(() => fail(new BadRequest({ reason: 'json' })))` |
| `schemaBodyUrlParams` | const | `package` | `await use(decode(Login)(Object.fromEntries(new URLSearchParams(await req.text()))))` | Repeated keys: `params.getAll('tag')` |
| `schemaHeaders` | const | `package` | `await use(decode(z.object({ 'x-api-key': z.string() }))(Object.fromEntries(req.headers)))` | Valibot spelling; any Standard Schema validator works |
| `MaxBodySize` | const | `out-of-scope` | `app.use(bodyLimit({ maxSize: 1024 * 1024 }))` from `hono/body-limit`; Fastify: `fastify({ bodyLimit: 1_048_576 })` | The framework owns this (DL-05); the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) only connect a handler to `run`. Not an ambient reference Streaming request-body limits (`maxBytes`, `maxElementBytes`) are the recipe "Streaming request bodies: bring limits" and the NDJSON line limit is `splitLines(src, { maxLength })` with `LineTooLong` (Q-B-http02-13); recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `inspect` | const | `platform` | `log.info({ method: req.method, url: req.url, headers: Object.fromEntries([...req.headers].filter(([k]) => !SENSITIVE.has(k))) })` | Or logger redaction paths; see `http/Headers#redact` |

## You already have this

`Request` and `Response` already share their body methods. The specification calls it `Body`; upstream calls it a new interface.

**Already in the language or runtime** (`platform`, 4)

- `HttpIncomingMessage.isHttpIncomingMessage` → `x instanceof Request || x instanceof Response`
- `HttpIncomingMessage.JsonOptions` (interface) → `JSON.parse(await msg.text(), reviver)`
- `HttpIncomingMessage.HttpIncomingMessage` (interface) → `type Incoming = Request | Response`; both have `headers`, `text()`, `json()`, `formData()`, `bytes()`, `body`
- `HttpIncomingMessage.inspect` → `log.info({ method: req.method, url: req.url, headers: Object.fromEntries([...req.headers].filter(([k]) => !SENSITIVE.has(k))) })`

**The concept is gone; write this instead** (`not-needed`, 1)

- `HttpIncomingMessage.TypeId` → Nothing to write

**Done by a recipe over the framework you already picked** (`out-of-scope`, recipe (Q-P3-18), 1)

- `HttpIncomingMessage.MaxBodySize` → `app.use(bodyLimit({ maxSize: 1024 * 1024 }))` from `hono/body-limit`; Fastify: `fastify({ bodyLimit: 1_048_576 })`

**Provided or proposed by better-effect, or still open** (3)

- `HttpIncomingMessage.schemaBodyJson` → `const input = await use(decode(CreateUser)(await req.json()))` (`package`)
- `HttpIncomingMessage.schemaBodyUrlParams` → `await use(decode(Login)(Object.fromEntries(new URLSearchParams(await req.text()))))` (`package`)
- `HttpIncomingMessage.schemaHeaders` → `await use(decode(z.object({ 'x-api-key': z.string() }))(Object.fromEntries(req.headers)))` (`package`)

## Use these instead

`HttpIncomingMessage`: an interface extracted so two types could share what the platform already made them share.

- Nothing to install: `Request`, `Response`, `JSON.parse`, `URLSearchParams`
- [@hono/standard-validator](https://www.npmjs.com/package/@hono/standard-validator): validate `json`, `query`, `param`, `header`, `form` in Hono with any Standard Schema validator. Fits because: same validators as `decode(schema)(input)`, checked before the handler runs.
- [valibot](https://www.npmjs.com/package/valibot): the validator used in these snippets. Fits because: Standard Schema, tree-shakeable.

## Notes and gaps

- Where to validate is a choice: at the framework edge (`sValidator('json', CreateUser)`) so the op receives typed input, or inside the op with `decode`. The first keeps HTTP out of the op; prefer it.

---
<!-- file: api/packages/effect/http/HttpMethod.md -->

# packages/effect/http/HttpMethod → better-effect

Upstream purpose: A union of upper-case HTTP method names with sub-unions for methods with and without a body, a guard, a set of all methods and a table pairing each method with its lower-case short name.

Module disposition: platform → a string literal union

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `HttpMethod` | type | `platform` | `type HttpMethod = 'GET' \| 'POST' \| 'PUT' \| 'DELETE' \| 'PATCH' \| 'HEAD' \| 'OPTIONS' \| 'TRACE' \| 'QUERY'` | Literal union; add or drop members to taste |
| `HttpMethod` | namespace | `platform` | `type WithBody = Exclude<HttpMethod, 'GET' \| 'HEAD' \| 'OPTIONS' \| 'TRACE'>`; `type NoBody = Exclude<HttpMethod, WithBody>` | `Exclude` |
| `hasBody` | function | `platform` | `const hasBody = (m: string): m is WithBody => !['GET', 'HEAD', 'OPTIONS', 'TRACE'].includes(m)` | A type predicate |
| `all` | const | `platform` | `const methods = new Set(['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS', 'TRACE', 'QUERY'] as const)` | `Set` |
| `allShort` | const | `platform` | `const short = [...methods].map((m) => [m, m.toLowerCase()] as const)`; `DELETE` → `del` if you need an identifier | `toLowerCase` |
| `isHttpMethod` | const | `platform` | `const isHttpMethod = (u: unknown): u is HttpMethod => typeof u === 'string' && (methods as Set<string>).has(u)` | `Set.has` |

## You already have this

Nine strings and a `Set`.

**Already in the language or runtime** (`platform`, 6)

- `HttpMethod.HttpMethod` (type) → `type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH' | 'HEAD' | 'OPTIONS' | 'TRACE' | 'QUERY'`
- `HttpMethod.HttpMethod` (namespace) → `type WithBody = Exclude<HttpMethod, 'GET' | 'HEAD' | 'OPTIONS' | 'TRACE'>`; `type NoBody = Exclude<HttpMethod, WithBody>`
- `HttpMethod.hasBody` → `const hasBody = (m: string): m is WithBody => !['GET', 'HEAD', 'OPTIONS', 'TRACE'].includes(m)`
- `HttpMethod.all` → `const methods = new Set(['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS', 'TRACE', 'QUERY'] as const)`
- `HttpMethod.allShort` → `const short = [...methods].map((m) => [m, m.toLowerCase()] as const)`; `DELETE` → `del` if you need an identifier
- `HttpMethod.isHttpMethod` → `const isHttpMethod = (u: unknown): u is HttpMethod => typeof u === 'string' && (methods as Set<string>).has(u)`

## Use these instead

`HttpMethod`: nothing to install, and not much to import either.

- Nothing to install: string literal unions; `http.METHODS` in `node:http` if you want the full registry
- [hono](https://www.npmjs.com/package/hono): `app.get` / `app.post` / `app.on('QUERY', path, handler)` if what you wanted was routing by method. Fits because: method names are plain strings there too.

## Notes and gaps

- `QUERY` is still an IETF draft (safe method with a body). `fetch` sends it; intermediaries may not understand it.

---
<!-- file: api/packages/effect/http/HttpMiddleware.md -->

# packages/effect/http/HttpMiddleware → better-effect

Upstream purpose: Server middleware as a function from handler to handler, with a built-in set: response logging, server spans with W3C/B3 extraction and tracing switches, trusted-proxy `X-Forwarded-*` handling, search-parameter parsing, CORS, response compression and request decompression.

Module disposition: out-of-scope (recipe: airlocks/hono.ts; Q-P3-18 open: disposition word) → the framework's own middleware (`hono/cors`, `hono/compress`, `hono/logger`, `@hono/otel`; `@fastify/cors`, `@fastify/compress`, `@fastify/otel`), with ops called from handlers

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (17)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `HttpMiddleware` | interface | `out-of-scope` | `MiddlewareHandler` from `hono`: `async (c, next) => { …; await next(); … }`; Fastify: hooks (`onRequest`, `preHandler`, `onSend`) | The framework owns this (DL-05); the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) only connect a handler to `run`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `HttpMiddleware` | namespace | `out-of-scope` | `MiddlewareHandler<Env>` type parameter for what the middleware puts on the context | Hono types the context variables a middleware sets; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `make` | const | `out-of-scope` | `const timing = createMiddleware(async (c, next) => { const t = performance.now(); await next(); c.header('server-timing', 'app;dur=' + (performance.now() - t)) })` from `hono/factory` | Keeps the precise type, like upstream's helper; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `withLoggerDisabled` | const | `out-of-scope` | `app.use('*', except('/health', logger()))` from `hono/combine`; Fastify: route option `{ logLevel: 'silent' }` | Decided by route in the framework, not by a flag inside the handler; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `TracerDisabledWhen` | const | `standard` | `new HttpInstrumentation({ ignoreIncomingRequestHook: (req) => req.url === '/health' })` | OpenTelemetry instrumentation option (CC-07) |
| `layerTracerDisabledForUrls` | const | `standard` | `ignoreIncomingRequestHook: (req) => ['/health', '/ready'].includes(req.url ?? '')` | Same option. No layers (CC-08); the composition root is `wire()` |
| `SpanNameGenerator` | const | `standard` | The instrumentation names server spans `METHOD route` per the HTTP semantic conventions; override with `requestHook: (span, req) => span.updateName(name(req))` | Low-cardinality names are a convention worth not customising |
| `TracerHeaderFilter` | const | `standard` | `new HttpInstrumentation({ headersToSpanAttributes: { server: { requestHeaders: ['x-request-id'], responseHeaders: ['content-type'] } } })` | Allow-list, so credentials are never recorded by default |
| `logger` | const | `out-of-scope` | `app.use(logger())` from `hono/logger`; Fastify: `fastify({ logger: true })` (pino) | No bespoke logger in better-effect (CC-07); recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `isTracerDisabledUnsafe` | const | `not-needed` | Nothing to write; `trace.getActiveSpan()?.isRecording() ?? false` if code must know | No fiber state to peek at (DL-01) |
| `tracer` | const | `out-of-scope` | `app.use(httpInstrumentationMiddleware())` from `@hono/otel`; Fastify: `await app.register(new FastifyOtelInstrumentation().plugin())`; ops inside add spans with `withSpan('loadUser', op)` | Server span, context extraction and HTTP attributes come from the instrumentation (ST-16, ST-17); `withSpan` is `@better-effect/opentelemetry`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `TrustedProxyOptions` | interface | `out-of-scope` | Fastify: `fastify({ trustProxy: ['10.0.0.0/8', '127.0.0.1'] })`; standalone: `proxyaddr.compile(['10.0.0.0/8'])` from `proxy-addr` | A list of trusted networks or a predicate, same idea; recipe: airlocks/fastify.ts (Q-P3-18 open: disposition word) |
| `xForwardedHeaders` | const | `out-of-scope` | Fastify `trustProxy` then `request.ip`, `request.host`, `request.protocol`; Hono on Node: `proxyaddr(c.env.incoming, trust)` | Only trust `X-Forwarded-*` from proxies you run; both spellings enforce that; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `searchParamsParser` | const | `platform` | `const q = new URL(req.url).searchParams`; Hono `c.req.query('page')`, `c.req.queries('tag')` | `URLSearchParams` |
| `cors` | const | `out-of-scope` | `app.use('/api/*', cors({ origin: ['https://app.example.com'], credentials: true }))` from `hono/cors`; Fastify: `await app.register(cors, { origin: […] })` from `@fastify/cors` | The framework owns this (DL-05); the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) only connect a handler to `run`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `compression` | const | `out-of-scope` | `app.use(compress())` from `hono/compress`; Fastify: `await app.register(compress)` from `@fastify/compress` | Often better done by the proxy or CDN in front; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `decompression` | const | `standard` | `const body = req.headers.get('content-encoding') === 'gzip' ? req.body!.pipeThrough(new DecompressionStream('gzip')) : req.body` | Compression Streams standard. Cap the decompressed size (`bodyLimit`) or accept decompression bombs |

## You already have this

CORS, compression and request logging: three problems no framework had solved before, apart from all of them.

**Already in the language or runtime** (`platform`, 1)

- `HttpMiddleware.searchParamsParser` → `const q = new URL(req.url).searchParams`; Hono `c.req.query('page')`, `c.req.queries('tag')`

**Covered by an open standard** (`standard`, 5)

- `HttpMiddleware.TracerDisabledWhen` → `new HttpInstrumentation({ ignoreIncomingRequestHook: (req) => req.url === '/health' })`
- `HttpMiddleware.layerTracerDisabledForUrls` → `ignoreIncomingRequestHook: (req) => ['/health', '/ready'].includes(req.url ?? '')`
- `HttpMiddleware.SpanNameGenerator` → The instrumentation names server spans `METHOD route` per the HTTP semantic conventions; override with `requestHook: (span, req) => span.updateName(name(req))`
- `HttpMiddleware.TracerHeaderFilter` → `new HttpInstrumentation({ headersToSpanAttributes: { server: { requestHeaders: ['x-request-id'], responseHeaders: ['content-type'] } } })`
- `HttpMiddleware.decompression` → `const body = req.headers.get('content-encoding') === 'gzip' ? req.body!.pipeThrough(new DecompressionStream('gzip')) : req.body`

**The concept is gone; write this instead** (`not-needed`, 1)

- `HttpMiddleware.isTracerDisabledUnsafe` → Nothing to write; `trace.getActiveSpan()?.isRecording() ?? false` if code must know

**Done by a recipe over the framework you already picked** (`out-of-scope`, recipe (Q-P3-18), 10)

- `HttpMiddleware.HttpMiddleware` (interface) → `MiddlewareHandler` from `hono`: `async (c, next) => { …; await next(); … }`; Fastify: hooks (`onRequest`, `preHandler`, `onSend`)
- `HttpMiddleware.HttpMiddleware` (namespace) → `MiddlewareHandler<Env>` type parameter for what the middleware puts on the context
- `HttpMiddleware.make` → `const timing = createMiddleware(async (c, next) => { const t = performance.now(); await next(); c.header('server-timing', 'app;dur=' + (performance.now() - t)) })` from `hono/factory`
- `HttpMiddleware.withLoggerDisabled` → `app.use('*', except('/health', logger()))` from `hono/combine`; Fastify: route option `{ logLevel: 'silent' }`
- `HttpMiddleware.logger` → `app.use(logger())` from `hono/logger`; Fastify: `fastify({ logger: true })` (pino)
- `HttpMiddleware.tracer` → `app.use(httpInstrumentationMiddleware())` from `@hono/otel`; Fastify: `await app.register(new FastifyOtelInstrumentation().plugin())`; ops inside add spans with `withSpan('loadUser', op)`
- `HttpMiddleware.TrustedProxyOptions` (interface) → Fastify: `fastify({ trustProxy: ['10.0.0.0/8', '127.0.0.1'] })`; standalone: `proxyaddr.compile(['10.0.0.0/8'])` from `proxy-addr`
- `HttpMiddleware.xForwardedHeaders` → Fastify `trustProxy` then `request.ip`, `request.host`, `request.protocol`; Hono on Node: `proxyaddr(c.env.incoming, trust)`
- `HttpMiddleware.cors` → `app.use('/api/*', cors({ origin: ['https://app.example.com'], credentials: true }))` from `hono/cors`; Fastify: `await app.register(cors, { origin: […] })` from `@fastify/cors`
- `HttpMiddleware.compression` → `app.use(compress())` from `hono/compress`; Fastify: `await app.register(compress)` from `@fastify/compress`

## Use these instead

`HttpMiddleware`: the standard middleware shelf, restocked under new names.

- [hono](https://www.npmjs.com/package/hono): `hono/cors`, `hono/compress`, `hono/logger`, `hono/body-limit`, `hono/etag`, `hono/secure-headers` built in. Fits because: Web-standard, runs on every C-02 target; behind the Hono recipe (`airlocks/hono.ts`).
- [@fastify/cors](https://www.npmjs.com/package/@fastify/cors): CORS for Fastify. Fits because: official plugin; behind the Fastify recipe (`airlocks/fastify.ts`).
- [@fastify/compress](https://www.npmjs.com/package/@fastify/compress): response compression and request decompression for Fastify. Fits because: official plugin, includes brotli and zstd.
- [@hono/otel](https://www.npmjs.com/package/@hono/otel): OpenTelemetry server spans for Hono. Fits because: standard instrumentation; `withSpan` spans from `@better-effect/opentelemetry` nest under it.
- [proxy-addr](https://www.npmjs.com/package/proxy-addr): resolve the client address behind trusted proxies. Fits because: one function over `IncomingMessage`, used by Express and Fastify.

## Notes and gaps

- Middleware that needs to run an op (authentication against a database, for example) does exactly what a handler does: `const r = await run(authenticate(token), deps, { signal: c.req.raw.signal }); if (r.kind !== 'ok') return c.json({ error: r.error.name }, 401); c.set('user', r.value); await next()`.
- Upstream's tracing switches are ambient references; OpenTelemetry's equivalents are constructor options of the instrumentation, set once where the SDK is configured.
- `@opentelemetry/instrumentation-http` covers both Hono-on-Node and Fastify at the `node:http` level when you would rather not add framework middleware.

---
<!-- file: api/packages/effect/http/HttpPlatform.md -->

# packages/effect/http/HttpPlatform → better-effect

Upstream purpose: A service that hides per-runtime details of server responses: building a streamed response for a file path or a Web `File` (with ETag and range support), and a compression primitive with a Web `CompressionStream` implementation.

Module disposition: platform → `new Response(blobOrStream)` and `CompressionStream`; static-file middleware for conditional and range requests

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `HttpPlatform` | class | `not-needed` | Nothing to inject: `new Response(await openAsBlob(path))` (Node), `new Response(Bun.file(path))`, `new Response((await Deno.open(path)).readable)` | Three spellings, chosen where the process starts. No service tags or class-expression services (CC-03, C-07) |
| `make` | const | `not-needed` | Nothing to construct | No service to implement |
| `layer` | const | `not-needed` | Nothing to wire | No layers (CC-08); the composition root is `wire()` |
| `CompressionAlgorithm` | type | `platform` | `CompressionFormat` (`'gzip' \| 'deflate' \| 'deflate-raw'`); brotli and zstd: `zlib.createBrotliCompress()`, `zlib.createZstdCompress()` from `node:zlib` | `CompressionStream` does not cover `br`/`zstd` everywhere; Node's `zlib` does (zstd from Node 22.15) |
| `CompressionOptions` | interface | `platform` | `{ format: CompressionFormat }`; `zlib` options for level | The Web API takes no level |
| `Compression` | interface | `out-of-scope` | `app.use(compress())` (`hono/compress`) or `@fastify/compress` | Negotiation (`Accept-Encoding`, `Vary`, thresholds) is the middleware's job; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `compressionTransformWeb` | const | `standard` | `readable.pipeThrough(new CompressionStream('gzip'))` | Compression Streams standard |
| `makeCompressionWeb` | const | `standard` | `new Response(res.body!.pipeThrough(new CompressionStream('gzip')), { status: res.status, headers: { ...Object.fromEntries(res.headers), 'content-encoding': 'gzip', vary: 'accept-encoding' } })` | Remember to drop `content-length` |

## You already have this

A platform abstraction over the platform.

**Already in the language or runtime** (`platform`, 2)

- `HttpPlatform.CompressionAlgorithm` (type) → `CompressionFormat` (`'gzip' | 'deflate' | 'deflate-raw'`); brotli and zstd: `zlib.createBrotliCompress()`, `zlib.createZstdCompress()` from `node:zlib`
- `HttpPlatform.CompressionOptions` (interface) → `{ format: CompressionFormat }`; `zlib` options for level

**Covered by an open standard** (`standard`, 2)

- `HttpPlatform.compressionTransformWeb` → `readable.pipeThrough(new CompressionStream('gzip'))`
- `HttpPlatform.makeCompressionWeb` → `new Response(res.body!.pipeThrough(new CompressionStream('gzip')), { status: res.status, headers: { ...Object.fromEntries(res.headers), 'content-encoding': 'gzip', vary: 'accept-encoding' } })`

**The concept is gone; write this instead** (`not-needed`, 3)

- `HttpPlatform.HttpPlatform` → Nothing to inject: `new Response(await openAsBlob(path))` (Node), `new Response(Bun.file(path))`, `new Response((await Deno.open(path)).readable)`
- `HttpPlatform.make` → Nothing to construct
- `HttpPlatform.layer` → Nothing to wire

**Done by a recipe over the framework you already picked** (`out-of-scope`, recipe (Q-P3-18), 1)

- `HttpPlatform.Compression` (interface) → `app.use(compress())` (`hono/compress`) or `@fastify/compress`

## Use these instead

`HttpPlatform`: a service so that `new Response(file)` can be dependency-injected.

- Nothing to install: `Response`, `Blob`, `fs.openAsBlob`, `CompressionStream`, `node:zlib`
- [@fastify/static](https://www.npmjs.com/package/@fastify/static): static files for Fastify with ETag, ranges and precompressed variants. Fits because: official plugin; nothing to reimplement.
- [@hono/node-server](https://www.npmjs.com/package/@hono/node-server): `serveStatic` from `@hono/node-server/serve-static`. Fits because: the Node counterpart of Hono's built-in static recipes for Bun, Deno and Workers.
- [@fastify/compress](https://www.npmjs.com/package/@fastify/compress): response compression with brotli and zstd. Fits because: covers the encodings `CompressionStream` lacks.

## Notes and gaps

- Range requests and `If-None-Match` handling live in the static middleware picks, not in app code.

---
<!-- file: api/packages/effect/http/HttpRouter.md -->

# packages/effect/http/HttpRouter → better-effect

Upstream purpose: Upstream's server router as a service: register routes and middleware through layers, read the matched route and path parameters, decode request parts with schemas, declare request-level dependencies that middleware must provide, add prefixes, apply CORS, and finally serve the result or turn it into a Web handler.

Module disposition: out-of-scope (recipe: airlocks/hono.ts; Q-P3-18 open: disposition word) → the framework router (`new Hono()` behind the Hono recipe (`airlocks/hono.ts`), `fastify()` behind the Fastify recipe (`airlocks/fastify.ts`)); each route handler calls `run(op, deps, { signal })`

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (33)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `HttpRouter` | interface | `out-of-scope` | `Hono` (`app.get`, `app.post`, `app.use`, `app.route`); Fastify: `FastifyInstance` | The framework owns this (DL-05); the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) only connect a handler to `run`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `HttpRouter` | const | `not-needed` | Nothing to inject: `const app = new Hono()` is a value you import or pass | No service tags or class-expression services (CC-03, C-07) |
| `make` | const | `out-of-scope` | `const app = new Hono()`; `const app = fastify()` | Constructor; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `RouterConfig` | const | `out-of-scope` | `new Hono({ strict: false })`; `fastify({ routerOptions: { ignoreTrailingSlash: true, caseSensitive: false } })` | See `http/FindMyWay`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `RouteContext` | class | `out-of-scope` | `c.req.param()`, `routePath(c)` from `hono/route` in Hono; `request.params`, `request.routeOptions.url` in Fastify | The matched route is on the framework's request object; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `params` | const | `out-of-scope` | `const id = c.req.param('id')`; Fastify `request.params.id` | Pass it to the op as an argument: `loadUser(id)`; recipe: airlocks/fastify.ts (Q-P3-18 open: disposition word) |
| `schemaJson` | const | `out-of-scope` | `app.post('/users', sValidator('json', CreateUser), sValidator('query', Paging), async (c) => { const r = await run(createUser(c.req.valid('json')), deps, { signal: c.req.raw.signal }); … })` | `sValidator` from `@hono/standard-validator` takes any Standard Schema validator; or `decode(schema)(await c.req.json())` inside the op; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `schemaNoBody` | const | `out-of-scope` | `sValidator('param', z.object({ id: z.string() }))`, `sValidator('header', H)` | One validator per request part; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `schemaParams` | const | `out-of-scope` | `sValidator('param', P)` and `sValidator('query', Q)` | Path and query are validated separately, then both typed on `c.req.valid`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `schemaPathParams` | const | `out-of-scope` | `sValidator('param', z.object({ id: z.uuid() }))` | Valibot spelling; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `use` | const | `not-needed` | `const register = (app: Hono) => { app.get('/health', (c) => c.text('ok')) }` | A function that takes the router. No layers (CC-08); the composition root is `wire()` |
| `add` | const | `out-of-scope` | `app.get('/users/:id', handler)` | Method call; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `addAll` | const | `out-of-scope` | `app.route('/users', usersRoutes)` where `usersRoutes` is another `Hono` instance; Fastify: `app.register(usersPlugin, { prefix: '/users' })` | Group routes in a sub-router; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `layer` | const | `not-needed` | `const app = new Hono()` | No layers (CC-08); the composition root is `wire()` |
| `toHttpEffect` | const | `out-of-scope` | `app.fetch` | The router is already a request handler; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `Route` | interface | `out-of-scope` | `{ method: 'GET', path: '/users/:id', handler }`; Hono exposes them as `app.routes` | Plain data owned by the framework; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `Route` | namespace | `core` | `ErrorOf<typeof op>` (N-C08-03) and `Deps<typeof op>` on the op the handler runs | Error and dependency types belong to the op, not to the route |
| `route` | const | `out-of-scope` | `app.on('GET', '/users/:id', handler)` | Generic method + path form; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `PathInput` | type | `platform` | `` type Path = '/' \| `/${string}` `` | Template literal type; Hono also infers `:param` names from the string |
| `prefixPath` | const | `platform` | `const p = prefix + (path === '/' ? '' : path)` | String concatenation |
| `prefixRoute` | const | `out-of-scope` | `app.route('/v1', api)`; `new Hono().basePath('/v1')` | Prefix a whole sub-router; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `Request` | interface | `not-needed` | `provide(op, { user })` or `run(op, { ...deps, user }, { signal })`: a per-request dep is a value merged into `deps` for that call | No marker type: deps are declared on the op and the compiler reports a missing one (DL-02, CC-03) |
| `Request` | namespace | `not-needed` | `Deps<typeof op>` shows what the handler must supply | Type helpers for the marker disappear with it |
| `Provided` | type | `not-needed` | Nothing to subtract: the handler has `c` (request, params) in scope and passes values as arguments | No ambient request services |
| `GlobalProvided` | type | `not-needed` | Nothing to write | Same |
| `Middleware` | interface | `out-of-scope` | `MiddlewareHandler<{ Variables: { user: User } }>` in Hono | The type says what the middleware adds to the context; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `middleware` | const | `out-of-scope` | `const auth = createMiddleware<{ Variables: { user: User } }>(async (c, next) => { const r = await run(authenticate(c.req.header('authorization')), deps, { signal: c.req.raw.signal }); if (r.kind !== 'ok') return c.json({ error: r.error.name }, 401); c.set('user', r.value); await next() })` | A middleware that runs an op and puts the result on the context; later handlers pass `c.get('user')` into `deps` or arguments; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `middleware` | namespace | `out-of-scope` | `Env` type parameter of `createMiddleware` | Hono's typing for provided variables; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `cors` | const | `out-of-scope` | `app.use(cors({ origin }))` from `hono/cors`; `@fastify/cors` | See `http/HttpMiddleware#cors`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `disableLogger` | const | `out-of-scope` | `app.use('*', except('/health', logger()))` (`hono/combine`); Fastify `{ logLevel: 'silent' }` per route | By route; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `provideRequest` | const | `core` | `app.get('/me', auth, async (c) => { const r = await run(provide(loadProfile(), { user: c.get('user') }), deps, { signal: c.req.raw.signal }); … })` | `provide(op, partial)` from `@better-effect/core` narrows `R` with the request-level value |
| `serve` | const | `out-of-scope` | `serve({ fetch: app.fetch, port: 3000 })` from `@hono/node-server`; `Bun.serve({ fetch: app.fetch })`; `Deno.serve(app.fetch)`; Workers `export default app`; Fastify `await app.listen({ port: 3000 })` | Process lifetime and signals: `runMain` from the process-main recipe (`airlocks/main.ts`) (accepted proposal); recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `toWebHandler` | const | `out-of-scope` | `const handler = app.fetch`; with lazily built deps see `http/HttpEffect#toWebHandlerLayerWith` | Dispose with the `wire()` result's async dispose; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |

## You already have this

Routes registered by building layers that register routes. A method call on a router object also works.

**Already in the language or runtime** (`platform`, 2)

- `HttpRouter.PathInput` (type) → `` type Path = '/' | `/${string}` ``
- `HttpRouter.prefixPath` → `const p = prefix + (path === '/' ? '' : path)`

**The concept is gone; write this instead** (`not-needed`, 7)

- `HttpRouter.HttpRouter` → Nothing to inject: `const app = new Hono()` is a value you import or pass
- `HttpRouter.use` → `const register = (app: Hono) => { app.get('/health', (c) => c.text('ok')) }`
- `HttpRouter.layer` → `const app = new Hono()`
- `HttpRouter.Request` (interface) → `provide(op, { user })` or `run(op, { ...deps, user }, { signal })`: a per-request dep is a value merged into `deps` for that call
- `HttpRouter.Request` (namespace) → `Deps<typeof op>` shows what the handler must supply
- `HttpRouter.Provided` (type) → Nothing to subtract: the handler has `c` (request, params) in scope and passes values as arguments
- `HttpRouter.GlobalProvided` (type) → Nothing to write

**Done by a recipe over the framework you already picked** (`out-of-scope`, recipe (Q-P3-18), 22)

- `HttpRouter.HttpRouter` (interface) → `Hono` (`app.get`, `app.post`, `app.use`, `app.route`); Fastify: `FastifyInstance`
- `HttpRouter.make` → `const app = new Hono()`; `const app = fastify()`
- `HttpRouter.RouterConfig` → `new Hono({ strict: false })`; `fastify({ routerOptions: { ignoreTrailingSlash: true, caseSensitive: false } })`
- `HttpRouter.RouteContext` → `c.req.param()`, `routePath(c)` from `hono/route` in Hono; `request.params`, `request.routeOptions.url` in Fastify
- `HttpRouter.params` → `const id = c.req.param('id')`; Fastify `request.params.id`
- `HttpRouter.schemaJson` → `app.post('/users', sValidator('json', CreateUser), sValidator('query', Paging), async (c) => { const r = await run(createUser(c.req.valid('json')), deps, { signal: c.req.raw.signal }); … })`
- `HttpRouter.schemaNoBody` → `sValidator('param', z.object({ id: z.string() }))`, `sValidator('header', H)`
- `HttpRouter.schemaParams` → `sValidator('param', P)` and `sValidator('query', Q)`
- `HttpRouter.schemaPathParams` → `sValidator('param', z.object({ id: z.uuid() }))`
- `HttpRouter.add` → `app.get('/users/:id', handler)`
- `HttpRouter.addAll` → `app.route('/users', usersRoutes)` where `usersRoutes` is another `Hono` instance; Fastify: `app.register(usersPlugin, { prefix: '/users' })`
- `HttpRouter.toHttpEffect` → `app.fetch`
- `HttpRouter.Route` (interface) → `{ method: 'GET', path: '/users/:id', handler }`; Hono exposes them as `app.routes`
- `HttpRouter.route` → `app.on('GET', '/users/:id', handler)`
- `HttpRouter.prefixRoute` → `app.route('/v1', api)`; `new Hono().basePath('/v1')`
- `HttpRouter.Middleware` (interface) → `MiddlewareHandler<{ Variables: { user: User } }>` in Hono
- `HttpRouter.middleware` → `const auth = createMiddleware<{ Variables: { user: User } }>(async (c, next) => { const r = await run(authenticate(c.req.header('authorization')), deps, { signal: c.req.raw.signal }); if (r.kind !== 'ok') return c.json({ error: r.error.name }, 401); c.set('user', r.value); await next() })`
- `HttpRouter.middleware` (namespace) → `Env` type parameter of `createMiddleware`
- `HttpRouter.cors` → `app.use(cors({ origin }))` from `hono/cors`; `@fastify/cors`
- `HttpRouter.disableLogger` → `app.use('*', except('/health', logger()))` (`hono/combine`); Fastify `{ logLevel: 'silent' }` per route
- `HttpRouter.serve` → `serve({ fetch: app.fetch, port: 3000 })` from `@hono/node-server`; `Bun.serve({ fetch: app.fetch })`; `Deno.serve(app.fetch)`; Workers `export default app`; Fastify `await app.listen({ port: 3000 })`
- `HttpRouter.toWebHandler` → `const handler = app.fetch`; with lazily built deps see `http/HttpEffect#toWebHandlerLayerWith`

**Provided or proposed by better-effect, or still open** (2)

- `HttpRouter.Route` → `ErrorOf<typeof op>` (N-C08-03) and `Deps<typeof op>` on the op the handler runs (`core`)
- `HttpRouter.provideRequest` → `app.get('/me', auth, async (c) => { const r = await run(provide(loadProfile(), { user: c.get('user') }), deps, { signal: c.req.raw.signal }); … })` (`core`)

## Use these instead

`HttpRouter`: a router expressed as a dependency graph, for when `app.get(path, handler)` read too clearly.

- [hono](https://www.npmjs.com/package/hono): router, middleware and context typing on Web standards. Fits because: framework behind the Hono recipe (`airlocks/hono.ts`); runs on Node, Bun, Deno, Workers, Lambda.
- [fastify](https://www.npmjs.com/package/fastify): router (find-my-way), hooks, plugins with encapsulation. Fits because: framework behind the Fastify recipe (`airlocks/fastify.ts`).
- [@hono/standard-validator](https://www.npmjs.com/package/@hono/standard-validator): request validation with any Standard Schema validator. Fits because: one validator vocabulary for edge and ops.

## Notes and gaps

- Request-level dependencies are the interesting part of the upstream design: a route can require something (`CurrentUser`) that only middleware can supply, and the type system tracks it. In better-effect the same check is the ordinary one: the op declares `deps: { user: User }`, and `run`/`provide` will not compile until the handler supplies it.
- **Open, Q-C22-04** (asked in `http/index`): the recipe surface. If the recipes grow a helper that maps `Result` to a response, the handler bodies above shrink to one call; nothing else in this table changes.
- The declarative API layer on top of this router (`effect/http-api`) is batch C21.

---
<!-- file: api/packages/effect/http/HttpServer.md -->

# packages/effect/http/HttpServer → better-effect

Upstream purpose: The server runtime as a service: an implementation-provided `serve` function and listening address, layers and effects that start serving a handler, address formatting and logging helpers, and a test client wired to the running test server.

Module disposition: out-of-scope (recipe: airlocks/hono.ts; Q-P3-18 open: disposition word) → the framework's or runtime's listener: `serve({ fetch: app.fetch })`, `Bun.serve`, `Deno.serve`, `app.listen()`; tests call `app.request()` / `app.inject()` without a socket

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (11)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `HttpServer` | class | `not-needed` | Nothing to inject: `const server = serve({ fetch: app.fetch, port })` | No service tags or class-expression services (CC-03, C-07) |
| `make` | const | `out-of-scope` | `createAdaptorServer({ fetch: app.fetch })` from `@hono/node-server` if you need the `http.Server` before listening | Implementing a server runtime is the framework's job; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `serve` | const | `out-of-scope` | `const server = serve({ fetch: app.fetch, port: 3000 })`; Fastify `await app.listen({ port: 3000, host: '0.0.0.0' })` | Called from the entry point. No layers (CC-08); the composition root is `wire()`; recipe: airlocks/fastify.ts (Q-P3-18 open: disposition word) |
| `serveEffect` | const | `new-in-be` | `await runMain(op<{}>('main')(async ({ signal }) => { const server = serve({ fetch: app.fetch, port }); await new Promise((r) => signal.addEventListener('abort', r, { once: true })); await new Promise((r) => server.close(r)) }), deps)` | Reuses the accepted `runMain` proposal (the process-main recipe (`airlocks/main.ts`)): SIGINT/SIGTERM abort the signal, the server closes, deps dispose. Nothing new proposed |
| `formatAddress` | const | `platform` | `const a = server.address(); const where = typeof a === 'string' ? 'unix://' + a : 'http://' + (a?.family === 'IPv6' ? '[' + a.address + ']' : a?.address) + ':' + a?.port` | `net.Server.address()` |
| `addressFormattedWith` | const | `platform` | `serve({ fetch: app.fetch, port }, (info) => onListening(info))` | The listen callback receives the address |
| `logAddress` | const | `platform` | `serve({ fetch: app.fetch, port }, (info) => console.log('listening on http://localhost:' + info.port))` | One `console.log`, or your logger |
| `withLogAddress` | const | `platform` | `serve({ fetch: app.fetch, port }, (info) => console.log('listening on http://localhost:' + info.port))` (the same listen callback as `logAddress`) | No layer to decorate R-B: concrete replacement added (thin target). |
| `makeTestClient` | const | `out-of-scope` | `const res = await app.request('/users/1', { headers: { authorization: 'Bearer t' } })` (Hono, no socket); Fastify `await app.inject({ method: 'GET', url: '/users/1' })` | Both return a response object without binding a port; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `layerTestClient` | const | `out-of-scope` | `const client = testClient(app)` from `hono/testing` for a typed client | No layers (CC-08); the composition root is `wire()`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `layerServices` | const | `not-needed` | Nothing to provide | The bundle supplies path, filesystem, ETag and platform services to upstream handlers; none exist here |

## You already have this

Starting a server, abstracted so thoroughly that it needs a service to tell you its own port.

**Already in the language or runtime** (`platform`, 4)

- `HttpServer.formatAddress` → `const a = server.address(); const where = typeof a === 'string' ? 'unix://' + a : 'http://' + (a?.family === 'IPv6' ? '[' + a.address + ']' : a?.address) + ':' + a?.port`
- `HttpServer.addressFormattedWith` → `serve({ fetch: app.fetch, port }, (info) => onListening(info))`
- `HttpServer.logAddress` → `serve({ fetch: app.fetch, port }, (info) => console.log('listening on http://localhost:' + info.port))`
- `HttpServer.withLogAddress` → `serve({ fetch: app.fetch, port }, (info) => console.log('listening on http://localhost:' + info.port))` (the same listen callback as `logAddress`)

**The concept is gone; write this instead** (`not-needed`, 2)

- `HttpServer.HttpServer` → Nothing to inject: `const server = serve({ fetch: app.fetch, port })`
- `HttpServer.layerServices` → Nothing to provide

**Done by a recipe over the framework you already picked** (`out-of-scope`, recipe (Q-P3-18), 4)

- `HttpServer.make` → `createAdaptorServer({ fetch: app.fetch })` from `@hono/node-server` if you need the `http.Server` before listening
- `HttpServer.serve` → `const server = serve({ fetch: app.fetch, port: 3000 })`; Fastify `await app.listen({ port: 3000, host: '0.0.0.0' })`
- `HttpServer.makeTestClient` → `const res = await app.request('/users/1', { headers: { authorization: 'Bearer t' } })` (Hono, no socket); Fastify `await app.inject({ method: 'GET', url: '/users/1' })`
- `HttpServer.layerTestClient` → `const client = testClient(app)` from `hono/testing` for a typed client

**Provided or proposed by better-effect, or still open** (1)

- `HttpServer.serveEffect` → `await runMain(op<{}>('main')(async ({ signal }) => { const server = serve({ fetch: app.fetch, port }); await new Promise((r) => signal.addEventListener('abort', r, { once: true })); await new Promise((r) => server.close(r)) }), deps)` (`new-in-be`)

## Use these instead

`HttpServer`: `listen(3000)`, with a type parameter.

- Nothing to install: `Bun.serve`, `Deno.serve`, Workers' `export default { fetch }`; on Node, `http.createServer` plus a Web recipe
- [@hono/node-server](https://www.npmjs.com/package/@hono/node-server): serve a Web handler on Node. Fits because: the missing `Deno.serve` for Node; graceful `server.close()`.
- [fastify](https://www.npmjs.com/package/fastify): server with `listen`, `close`, `inject`. Fits because: promise API and built-in test injection.
- [light-my-request](https://www.npmjs.com/package/light-my-request): fake HTTP injection for any `(req, res)` Node handler. Fits because: what `fastify.inject` uses; tests without sockets.
- [msw](https://www.npmjs.com/package/msw): intercept outgoing `fetch` in tests. Fits because: the other half of testing: fake the servers your ops call when a fake `fetch` dep is not enough.

## Notes and gaps

- Graceful shutdown is where ops and servers meet: `runMain` aborts the root signal on SIGTERM, in-flight handlers see their linked signals abort (CC-02), `server.close()` waits for them, then `wire()` disposes resources LIFO (CC-05).
- The `serveEffect` row is `new-in-be` only because `runMain` is a proposal rather than a G2 export; it is the accepted one, not a new request.

---
<!-- file: api/packages/effect/http/HttpServerError.md -->

# packages/effect/http/HttpServerError → better-effect

Upstream purpose: The server's error model: a wrapper error whose reason is a request parse failure, route not found, internal error or response error; an error for listener failures; a marker for client-initiated aborts; and functions that turn a failed handler outcome into the response to send.

Module disposition: out-of-scope (recipe: airlocks/hono.ts; Q-P3-18 open: disposition word) → an app-owned `toResponse(failure)` with an exhaustive `switch (e.name)` at the framework edge; defects go to the framework's error handler; aborts need no response

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (13)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `HttpServerError` | class | `not-needed` | `type ApiFailure = NotFound \| Forbidden \| BadRequest \| ParseError`: the op's declared `errors` | Flat `NamedError` union (CONVENTIONS); no wrapper with a reason |
| `RequestParseError` | class | `package` | `ParseError` from `@better-effect/schema` → 400/422: `case 'ParseError': return Response.json({ error: 'invalid', issues: e.issues }, { status: 422 })` | Malformed JSON: `class BadRequest extends NamedError('BadRequest')<{ reason: string }> {}`. `issues` is the Standard Schema issue list |
| `RouteNotFound` | class | `out-of-scope` | `app.notFound((c) => c.json({ error: 'not_found' }, 404))`; Fastify `app.setNotFoundHandler(…)` | The framework owns this (DL-05); the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) only connect a handler to `run`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `InternalError` | class | `out-of-scope` | `app.onError((err, c) => { log.error(err); return c.json({ error: 'internal' }, 500) })`; Fastify `app.setErrorHandler(…)` | A defect is a thrown value that `run` reports as `kind: 'defect'` (DL-27); the edge rethrows it so it reaches the framework's error handler with its stack intact; recipe: airlocks/fastify.ts (Q-P3-18 open: disposition word) |
| `isHttpServerError` | const | `platform` | `e.name === 'NotFound'` | `name` narrows |
| `ResponseError` | class | `not-needed` | Nothing to declare: failing to build or send a response is a defect | Handled by `app.onError` |
| `RequestError` | type | `platform` | `type RequestFailure = BadRequest \| ParseError` | A union you only name if a signature needs it |
| `HttpServerErrorReason` | type | `platform` | `type ApiFailure = …` as above | Same union |
| `ServeError` | class | `platform` | `server.on('error', (e) => { if ((e as NodeJS.ErrnoException).code === 'EADDRINUSE') … })`; Fastify: `await app.listen()` rejects | Start-up failures end the process: let `runMain` report them (error → exit metadata: Q-C11-04) |
| `ClientAbort` | class | `core` | `const out = await run(settle(op), deps, { signal: c.req.raw.signal }); if (out.kind === 'ok' && out.value.kind === 'aborted') return new Response(null, { status: 499 })` | `settle` distinguishes `aborted` from failure and defect (CC-01); nobody is listening for the response anyway |
| `causeResponse` | const | `out-of-scope` | `const toResponse = (e: ApiFailure): Response => { switch (e.name) { case 'NotFound': return Response.json({ error: e.name }, { status: 404 }); case 'Forbidden': return new Response(null, { status: 403 }); case 'BadRequest': case 'ParseError': return Response.json({ error: e.name }, { status: 400 }) } }` | Exhaustive because the op declares its errors (DL-02). Exact helper names of the recipes are not fixed in G2: Q-C22-04; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `causeResponseStripped` | const | `out-of-scope` | `toResponse(r.error)`: already synchronous, and there is no cause tree to strip (DL-27) | Concurrent failures surface as `AggregateError` (CC-01); recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `exitResponse` | const | `out-of-scope` | `const r = await run(op, deps, { signal }); return r.kind === 'ok' ? Response.json(r.value) : toResponse(r.error)` | Framework handler → `run(op, deps, { signal })` → `Response`; the per-platform packages wrap these lines; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |

## You already have this

A cause, containing an error, containing a reason, to produce a status code.

**Already in the language or runtime** (`platform`, 4)

- `HttpServerError.isHttpServerError` → `e.name === 'NotFound'`
- `HttpServerError.RequestError` (type) → `type RequestFailure = BadRequest | ParseError`
- `HttpServerError.HttpServerErrorReason` (type) → `type ApiFailure = …` as above
- `HttpServerError.ServeError` → `server.on('error', (e) => { if ((e as NodeJS.ErrnoException).code === 'EADDRINUSE') … })`; Fastify: `await app.listen()` rejects

**The concept is gone; write this instead** (`not-needed`, 2)

- `HttpServerError.HttpServerError` → `type ApiFailure = NotFound | Forbidden | BadRequest | ParseError`: the op's declared `errors`
- `HttpServerError.ResponseError` → Nothing to declare: failing to build or send a response is a defect

**Done by a recipe over the framework you already picked** (`out-of-scope`, recipe (Q-P3-18), 5)

- `HttpServerError.RouteNotFound` → `app.notFound((c) => c.json({ error: 'not_found' }, 404))`; Fastify `app.setNotFoundHandler(…)`
- `HttpServerError.InternalError` → `app.onError((err, c) => { log.error(err); return c.json({ error: 'internal' }, 500) })`; Fastify `app.setErrorHandler(…)`
- `HttpServerError.causeResponse` → `const toResponse = (e: ApiFailure): Response => { switch (e.name) { case 'NotFound': return Response.json({ error: e.name }, { status: 404 }); case 'Forbidden': return new Response(null, { status: 403 }); case 'BadRequest': case 'ParseError': return Response.json({ error: e.name }, { status: 400 }) } }`
- `HttpServerError.causeResponseStripped` → `toResponse(r.error)`: already synchronous, and there is no cause tree to strip (DL-27)
- `HttpServerError.exitResponse` → `const r = await run(op, deps, { signal }); return r.kind === 'ok' ? Response.json(r.value) : toResponse(r.error)`

**Provided or proposed by better-effect, or still open** (2)

- `HttpServerError.RequestParseError` → `ParseError` from `@better-effect/schema` → 400/422: `case 'ParseError': return Response.json({ error: 'invalid', issues: e.issues }, { status: 422 })` (`package`)
- `HttpServerError.ClientAbort` → `const out = await run(settle(op), deps, { signal: c.req.raw.signal }); if (out.kind === 'ok' && out.value.kind === 'aborted') return new Response(null, { status: 499 })` (`core`)

## Use these instead

`HttpServerError`: thirteen exports to say 400, 404 or 500.

- Nothing to install: `NamedError` from `@better-effect/core`, `ParseError` from `@better-effect/schema`, `Response.json`
- [hono](https://www.npmjs.com/package/hono): `app.onError`, `app.notFound`, `HTTPException`. Fits because: framework-level handling for defects and unknown routes.
- [@fastify/sensible](https://www.npmjs.com/package/@fastify/sensible): `reply.notFound()`, `httpErrors` and friends for Fastify. Fits because: standard HTTP error helpers without inventing an error hierarchy.
- [statuses](https://www.npmjs.com/package/statuses): status code ↔ message lookup. Fits because: for building problem responses without a constants module.

## Notes and gaps

- The `ClientAbort` snippet assumes `settle(op)` yields an op whose value is the `{ kind }` outcome (CONVENTIONS: `settle(op)` returns `{ kind }`); if `settle` instead returns the outcome through `run` directly, the `.ok && .value` step disappears. Reconcile with the core ledger.
- RFC 9457 problem responses are `http/ProblemDetails`, batch C23.
- **Open, Q-C22-04** (asked in `http/index`): whether the recipes ship the failure → response step (for example a tag → status table) or leave `toResponse` to the app.

---
<!-- file: api/packages/effect/http/HttpServerRequest.md -->

# packages/effect/http/HttpServerRequest → better-effect

Upstream purpose: The server's view of a request: method, URL, headers, cookies, remote address, body readers, multipart access and WebSocket upgrade, available as a service inside handlers, with schema decoders for cookies, headers, search parameters and each body kind, and conversions to and from the Web `Request` and the client request model.

Module disposition: platform → the Web `Request` (in Hono `c.req.raw`, with `c.req` helpers), read at the edge; ops receive validated values as arguments

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (21)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `MaxBodySize` | re-export | `out-of-scope` | `bodyLimit({ maxSize })` from `hono/body-limit`; `fastify({ bodyLimit })` | See `http/HttpIncomingMessage#MaxBodySize`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `TypeId` | const | `not-needed` | Nothing to write: `req instanceof Request` | Brand checks exist because upstream values are opaque; a platform class needs none |
| `HttpServerRequest` | interface | `platform` | `Request`: `method`, `url`, `headers`, `json()`, `text()`, `formData()`, `body`, `signal` | Remote address comes from the framework (`getConnInfo(c)`, `request.ip`) |
| `HttpServerRequest` | const | `not-needed` | `app.post('/users', (c) => run(createUser(c.req.valid('json')), deps, { signal: c.req.raw.signal }))`: the handler has the request; the op gets its input as an argument | Ops that do not know about HTTP are testable without it. No service tags or class-expression services (CC-03, C-07) |
| `ParsedSearchParams` | class | `platform` | `new URL(req.url).searchParams`; Hono `c.req.query()` | `URLSearchParams`, no service |
| `searchParamsFromURL` | const | `platform` | `const sp = new URL(req.url).searchParams; const q = Object.fromEntries([...new Set(sp.keys())].map((k) => [k, sp.getAll(k).length > 1 ? sp.getAll(k) : sp.get(k)!]))` | Single values as strings, repeated keys as arrays, as upstream does; `Object.fromEntries(sp)` if you never repeat keys |
| `upgradeChannel` | const | `out-of-scope` | `app.get('/ws', upgradeWebSocket(() => ({ onMessage: (ev, ws) => ws.send(String(ev.data)) })))` (`@hono/node-ws`, or `hono/cloudflare-workers`, `hono/bun`, `hono/deno`); Fastify: `@fastify/websocket` | WebSocket upgrade is runtime-specific; the framework recipes cover each one; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `schemaCookies` | const | `package` | `await use(decode(z.object({ sid: z.string() }))(parseCookie(req.headers.get('cookie') ?? '')))`; edge: `sValidator('cookie', S)` | `parseCookie` from `cookie`; `decode` from `@better-effect/schema` |
| `schemaHeaders` | const | `package` | `await use(decode(H)(Object.fromEntries(req.headers)))`; edge: `sValidator('header', H)` | Lower-case names |
| `schemaSearchParams` | const | `package` | `await use(decode(Paging)(Object.fromEntries(new URL(req.url).searchParams)))`; edge: `sValidator('query', Paging)` | Values are strings; coerce in the validator (`z.pipe(z.string(), z.transform(Number))`) |
| `schemaBodyJson` | const | `package` | `await use(decode(CreateUser)(await req.json()))`; edge: `sValidator('json', CreateUser)` | Curried `decode` → `ParseError` |
| `schemaBodyForm` | const | `package` | `await use(decode(Signup)(Object.fromEntries(await req.formData())))`; edge: `sValidator('form', Signup)` | `formData()` handles both URL-encoded and multipart bodies |
| `schemaBodyUrlParams` | const | `package` | `await use(decode(Login)(Object.fromEntries(new URLSearchParams(await req.text()))))` | Same as the client-side row |
| `schemaBodyMultipart` | const | `platform` | `const form = await req.formData(); const file = form.get('avatar'); if (!(file instanceof File)) return fail(new BadRequest({ reason: 'avatar' }))` | `File` is a `Blob`: `file.stream()`, `file.size`, `file.type`. For uploads too large to buffer, a streaming parser: see `http/Multipart` |
| `schemaBodyFormJson` | const | `package` | `await use(decode(Meta)(JSON.parse(String(form.get('meta')))))` | A JSON string in a form field; wrap `JSON.parse` in `try` and `fail(new BadRequest(…))` for untrusted input |
| `fromClientRequest` | const | `not-needed` | Nothing to convert: client and server both use `Request` | The Web type is the model on both sides, so there is nothing to convert |
| `fromWeb` | const | `not-needed` | Nothing to convert | The Web type is the model on both sides, so there is nothing to convert |
| `toClientRequest` | const | `platform` | `await fetch(new Request(new URL(new URL(req.url).pathname, upstream), req), { signal })` | Proxying: copy method, headers and body onto a new URL. Strip hop-by-hop headers |
| `toURL` | const | `platform` | `new URL(req.url)` | A Web `Request` URL is always absolute; behind a proxy apply `X-Forwarded-*` first (see `http/HttpMiddleware#xForwardedHeaders`) |
| `toWebResult` | const | `not-needed` | Nothing to convert | The Web type is the model on both sides, so there is nothing to convert |
| `toWeb` | const | `not-needed` | `c.req.raw` in Hono; on raw Node `new Request(url, { method, headers, body: Readable.toWeb(req), duplex: 'half' })`, which `@hono/node-server` does for you | The Web type is the model on both sides, so there is nothing to convert |

## You already have this

The request, available anywhere in your program through the environment, so that no function signature ever has to admit it handles HTTP.

**Already in the language or runtime** (`platform`, 6)

- `HttpServerRequest.HttpServerRequest` (interface) → `Request`: `method`, `url`, `headers`, `json()`, `text()`, `formData()`, `body`, `signal`
- `HttpServerRequest.ParsedSearchParams` → `new URL(req.url).searchParams`; Hono `c.req.query()`
- `HttpServerRequest.searchParamsFromURL` → `const sp = new URL(req.url).searchParams; const q = Object.fromEntries([...new Set(sp.keys())].map((k) => [k, sp.getAll(k).length > 1 ? sp.getAll(k) : sp.get(k)!]))`
- `HttpServerRequest.schemaBodyMultipart` → `const form = await req.formData(); const file = form.get('avatar'); if (!(file instanceof File)) return fail(new BadRequest({ reason: 'avatar' }))`
- `HttpServerRequest.toClientRequest` → `await fetch(new Request(new URL(new URL(req.url).pathname, upstream), req), { signal })`
- `HttpServerRequest.toURL` → `new URL(req.url)`

**The concept is gone; write this instead** (`not-needed`, 6)

- `HttpServerRequest.TypeId` → Nothing to write: `req instanceof Request`
- `HttpServerRequest.HttpServerRequest` → `app.post('/users', (c) => run(createUser(c.req.valid('json')), deps, { signal: c.req.raw.signal }))`: the handler has the request; the op gets its input as an argument
- `HttpServerRequest.fromClientRequest` → Nothing to convert: client and server both use `Request`
- `HttpServerRequest.fromWeb` → Nothing to convert
- `HttpServerRequest.toWebResult` → Nothing to convert
- `HttpServerRequest.toWeb` → `c.req.raw` in Hono; on raw Node `new Request(url, { method, headers, body: Readable.toWeb(req), duplex: 'half' })`, which `@hono/node-server` does for you

**Done by a recipe over the framework you already picked** (`out-of-scope`, recipe (Q-P3-18), 2)

- `HttpServerRequest.MaxBodySize` → `bodyLimit({ maxSize })` from `hono/body-limit`; `fastify({ bodyLimit })`
- `HttpServerRequest.upgradeChannel` → `app.get('/ws', upgradeWebSocket(() => ({ onMessage: (ev, ws) => ws.send(String(ev.data)) })))` (`@hono/node-ws`, or `hono/cloudflare-workers`, `hono/bun`, `hono/deno`); Fastify: `@fastify/websocket`

**Provided or proposed by better-effect, or still open** (7)

- `HttpServerRequest.schemaCookies` → `await use(decode(z.object({ sid: z.string() }))(parseCookie(req.headers.get('cookie') ?? '')))`; edge: `sValidator('cookie', S)` (`package`)
- `HttpServerRequest.schemaHeaders` → `await use(decode(H)(Object.fromEntries(req.headers)))`; edge: `sValidator('header', H)` (`package`)
- `HttpServerRequest.schemaSearchParams` → `await use(decode(Paging)(Object.fromEntries(new URL(req.url).searchParams)))`; edge: `sValidator('query', Paging)` (`package`)
- `HttpServerRequest.schemaBodyJson` → `await use(decode(CreateUser)(await req.json()))`; edge: `sValidator('json', CreateUser)` (`package`)
- `HttpServerRequest.schemaBodyForm` → `await use(decode(Signup)(Object.fromEntries(await req.formData())))`; edge: `sValidator('form', Signup)` (`package`)
- `HttpServerRequest.schemaBodyUrlParams` → `await use(decode(Login)(Object.fromEntries(new URLSearchParams(await req.text()))))` (`package`)
- `HttpServerRequest.schemaBodyFormJson` → `await use(decode(Meta)(JSON.parse(String(form.get('meta')))))` (`package`)

## Use these instead

`HttpServerRequest`: `Request`, reached through a service lookup instead of a parameter.

- Nothing to install: `Request`, `URL`, `FormData`, `File`
- [hono](https://www.npmjs.com/package/hono): `c.req.param/query/header/json/formData/valid` helpers over the raw `Request`. Fits because: keeps the Web object available as `c.req.raw`.
- [@hono/standard-validator](https://www.npmjs.com/package/@hono/standard-validator): validate every request part with a Standard Schema validator. Fits because: typed input before the op runs.
- [@hono/node-ws](https://www.npmjs.com/package/@hono/node-ws): WebSocket upgrade for Hono on Node. Fits because: the Node piece of Hono's per-runtime `upgradeWebSocket`.

## Notes and gaps

- Design rule this module makes visible: in better-effect the request is not a dependency. Handlers extract and validate, ops take plain arguments. That is what makes ops reusable from a queue consumer or a CLI (QG-03).
- Socket-level APIs (`effect/socket`) are a separate upstream area and a later batch.

---
<!-- file: api/packages/effect/http/HttpServerRespondable.md -->

# packages/effect/http/HttpServerRespondable → better-effect

Upstream purpose: A protocol that lets any value, typically an error class, describe the HTTP response it should become, with helpers that convert such values and fall back to a given response for anything else, including defects.

Module disposition: not-needed → one `toResponse(failure)` function at the framework edge with an exhaustive `switch (e.name)`

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `symbol` | const | `not-needed` | Nothing to write | No protocol key; mapping lives in one function |
| `Respondable` | interface | `not-needed` | `const toResponse = (e: ApiFailure): Response => { switch (e.name) { case 'NotFound': return Response.json({ error: 'not_found', id: e.id }, { status: 404 }); case 'Forbidden': return new Response(null, { status: 403 }) } }` | Failures stay transport-neutral (`NamedError` classes carry data, not responses); the compiler checks the switch is exhaustive |
| `isRespondable` | const | `not-needed` | Nothing to write: `r.error` has a declared type | No `unknown` to probe (DL-02) |
| `toResponse` | const | `not-needed` | `toResponse(r.error)` | A function call |
| `toResponseOrElse` | const | `not-needed` | `r.kind === 'ok' ? Response.json(r.value) : toResponse(r.error)` | The fallback case cannot occur for declared failures |
| `toResponseOrElseDefect` | const | `out-of-scope` | `app.onError((err, c) => c.json({ error: 'internal' }, 500))` | `run` reports a defect as the `defect` kind with the original error; the edge rethrows it so it reaches the framework's error handler (DL-27); recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |

## You already have this

Domain errors that know their own status code: convenient until the same error is raised from a queue consumer.

**The concept is gone; write this instead** (`not-needed`, 5)

- `HttpServerRespondable.symbol` → Nothing to write
- `HttpServerRespondable.Respondable` (interface) → `const toResponse = (e: ApiFailure): Response => { switch (e.name) { case 'NotFound': return Response.json({ error: 'not_found', id: e.id }, { status: 404 }); case 'Forbidden': return new Response(null, { status: 403 }) } }`
- `HttpServerRespondable.isRespondable` → Nothing to write: `r.error` has a declared type
- `HttpServerRespondable.toResponse` → `toResponse(r.error)`
- `HttpServerRespondable.toResponseOrElse` → `r.kind === 'ok' ? Response.json(r.value) : toResponse(r.error)`

**Done by a recipe over the framework you already picked** (`out-of-scope`, recipe (Q-P3-18), 1)

- `HttpServerRespondable.toResponseOrElseDefect` → `app.onError((err, c) => c.json({ error: 'internal' }, 500))`

## Use these instead

`HttpServerRespondable`: a symbol so errors can moonlight as responses.

- Nothing to install: `switch` on `name`, `Response.json`
- [hono](https://www.npmjs.com/package/hono): `HTTPException` and `app.onError` for the cases you do want to throw at the HTTP layer. Fits because: kept at the edge, outside ops.
- [@fastify/sensible](https://www.npmjs.com/package/@fastify/sensible): `reply.notFound()`, `reply.forbidden()` helpers for Fastify. Fits because: status helpers without coupling domain errors to HTTP.

## Notes and gaps

- This is a deliberate difference, not a gap: CC-01 says failures are tagged data. Whether the recipes offer a tag → status table as a convenience is part of Q-C22-04; either way the mapping is outside the failure class.

---
<!-- file: api/packages/effect/http/HttpServerResponse.md -->

# packages/effect/http/HttpServerResponse → better-effect

Upstream purpose: An immutable server response model (status, headers, cookies, body) with constructors for empty, redirect, text, HTML, JSON, schema-encoded JSON, URL-encoded, form data, streams and files, copy-and-modify helpers for headers, cookies, body and status, and conversions to and from the Web `Response` and the client response model.

Module disposition: platform → the Web `Response`: `new Response(body, init)`, `Response.json(data, init)`, `Response.redirect(url, status)`; or the framework's shortcuts (`c.json`, `c.text`, `c.html`, `c.redirect`)

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (41)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `HttpServerResponse` | interface | `platform` | `Response` | Fetch Standard |
| `Options` | interface | `platform` | `ResponseInit`: `{ status?, statusText?, headers? }` | DOM lib type |
| `Options` | namespace | `platform` | `ResponseInit`, plus `'content-type'` / `'content-length'` in `headers` where upstream has option variants | Content metadata is headers |
| `isHttpServerResponse` | const | `platform` | `x instanceof Response` | Brand checks exist because upstream values are opaque; a platform class needs none |
| `empty` | const | `platform` | `new Response(null, { status: 204 })` | Constructor |
| `redirect` | const | `platform` | `Response.redirect(new URL('/login', req.url), 302)`; Hono `c.redirect('/login')` | The static method needs an absolute URL; with a relative one: `new Response(null, { status: 302, headers: { location: '/login' } })` |
| `uint8Array` | const | `platform` | `new Response(bytes, { headers: { 'content-type': 'application/octet-stream' } })` | Constructor |
| `text` | const | `platform` | `new Response('ok')`; Hono `c.text('ok')` | String bodies default to `text/plain;charset=UTF-8` |
| `html` | const | `platform` | `new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } })`; Hono `c.html(html)` | Escaping is the template's job: `hono/html`, or the `http/Template` replacement in batch C23 |
| `htmlStream` | const | `standard` | `new Response(ReadableStream.from(chunks()).pipeThrough(new TextEncoderStream()), { headers: { 'content-type': 'text/html; charset=utf-8' } })` with `async function* chunks() { yield head; yield await body() }` | Web Streams; an async generator is the streaming template. Hono: `streamText` / JSX streaming |
| `json` | const | `platform` | `Response.json(data, { status: 201 })`; Hono `c.json(data, 201)` | Static method |
| `schemaJson` | const | `open` | Q-C08-11. Today: `Response.json(toWire(user))` with a hand-written `toWire`, or `Response.json(data satisfies z.input<typeof UserOut>)` | Needs a schema encode direction (Q-C08-11, already recorded) |
| `jsonUnsafe` | const | `platform` | `Response.json(data)` | Same call; a `JSON.stringify` throw is a defect |
| `urlParams` | const | `platform` | `new Response(new URLSearchParams({ access_token, token_type: 'bearer' }))` | Content type set by the platform |
| `raw` | const | `platform` | `new Response(body as BodyInit, init)`; Fastify `reply.send(nodeStream)` | Runtime-specific bodies go through the framework |
| `formData` | const | `platform` | `new Response(form)` | Multipart boundary set by the platform |
| `stream` | const | `standard` | `new Response(readable, { headers: { 'content-type': 'application/x-ndjson' } })`; from an async iterable `ReadableStream.from(iter)` | Web Streams; cancel propagates to the source when the client disconnects |
| `file` | const | `platform` | `new Response(await openAsBlob(path, { type: 'application/pdf' }))` (`node:fs`); `new Response(Bun.file(path))`; ranges and ETags: `serveStatic` / `@fastify/static` | See `http/HttpPlatform` |
| `fileWeb` | const | `platform` | `new Response(file, { headers: { 'content-disposition': 'attachment; filename="' + file.name + '"' } })` | `File` is a `Blob`; type and size become headers |
| `setHeader` | const | `platform` | `res.headers.set('cache-control', 'no-store')` | Headers of a `Response` you constructed are mutable; for one returned by `fetch`, copy first: `new Response(res.body, res)` |
| `appendHeader` | const | `platform` | `res.headers.append('vary', 'accept-encoding')` | `Headers.append` |
| `removeHeader` | const | `platform` | `res.headers.delete('server')` | `Headers.delete` |
| `setHeaders` | const | `platform` | `for (const [k, v] of Object.entries(more)) res.headers.set(k, v)` | Loop |
| `removeCookie` | const | `platform` | `const kept = res.headers.getSetCookie().filter((s) => parseSetCookie(s).name !== 'sid'); res.headers.delete('set-cookie'); for (const s of kept) res.headers.append('set-cookie', s)` | Removes a pending `Set-Cookie`; to make the browser forget a cookie see `expireCookie` |
| `replaceCookies` | const | `platform` | `res.headers.delete('set-cookie'); for (const c of cookies) res.headers.append('set-cookie', stringifySetCookie(c))` | `stringifySetCookie` from `cookie` |
| `setCookie` | const | `standard` | `res.headers.append('set-cookie', stringifySetCookie({ name: 'sid', value: id, httpOnly: true, secure: true, sameSite: 'lax', path: '/' }))`; Hono `setCookie(c, 'sid', id, opts)` | RFC 6265 via `cookie` |
| `expireCookie` | const | `standard` | `res.headers.append('set-cookie', stringifySetCookie({ name: 'sid', value: '', maxAge: 0, expires: new Date(0), path: '/' }))`; Hono `deleteCookie(c, 'sid')` | Path and domain must match the original |
| `setCookieUnsafe` | const | `standard` | Same call; `stringifySetCookie` throws on an invalid name | One function; the throw is a defect for literal names |
| `expireCookieUnsafe` | const | `standard` | Same call as `expireCookie` | Same |
| `updateCookies` | const | `platform` | `const next = f(res.headers.getSetCookie().map((s) => parseSetCookie(s)))` then `replaceCookies` | Parse, transform, write back |
| `mergeCookies` | const | `platform` | `for (const c of more) res.headers.append('set-cookie', stringifySetCookie(c))` | Append; dedupe by name/domain/path if both may set the same cookie (see `http/Cookies#merge`) |
| `setCookies` | const | `platform` | `for (const [name, value, opts] of list) res.headers.append('set-cookie', stringifySetCookie({ name, value, ...opts }))` | Loop |
| `setCookiesUnsafe` | const | `platform` | `for (const [name, value, opts] of list) res.headers.append('set-cookie', stringifySetCookie({ name, value, ...opts }))` (same loop as `setCookies`; invalid input throws) | Same R-B: concrete replacement added (thin target). |
| `setBody` | const | `platform` | `new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers })` | Bodies are read-once; build a new response. Drop stale `content-length`/`content-type` if the kind changes |
| `setBodyKeepHeaders` | const | `platform` | `new Response(body, res)` | Second argument copies status and headers unchanged |
| `setStatus` | const | `platform` | `new Response(res.body, { status: 202, headers: res.headers })`; Hono `c.status(202)` | Status is read-only on an existing `Response` |
| `omitsBody` | const | `platform` | `const nullBody = (s: number) => s === 101 \|\| s === 103 \|\| s === 204 \|\| s === 205 \|\| s === 304` | The platform enforces it: `new Response('x', { status: 204 })` throws a `TypeError` |
| `toWeb` | const | `not-needed` | Nothing to convert: it is a `Response` | The Web type is the model on both sides, so there is nothing to convert |
| `toClientResponse` | const | `not-needed` | Nothing to convert | The Web type is the model on both sides, so there is nothing to convert |
| `fromClientResponse` | const | `platform` | `const upstream = await fetch(url, { signal }); return new Response(upstream.body, upstream)` | Proxying a response; copying makes the headers mutable |
| `fromWeb` | const | `not-needed` | Nothing to convert | The Web type is the model on both sides, so there is nothing to convert |

## You already have this

`Response.json()` is one call. So is each of these forty-one.

**Already in the language or runtime** (`platform`, 31)

- `HttpServerResponse.HttpServerResponse` (interface) → `Response`
- `HttpServerResponse.Options` (interface) → `ResponseInit`: `{ status?, statusText?, headers? }`
- `HttpServerResponse.Options` (namespace) → `ResponseInit`, plus `'content-type'` / `'content-length'` in `headers` where upstream has option variants
- `HttpServerResponse.isHttpServerResponse` → `x instanceof Response`
- `HttpServerResponse.empty` → `new Response(null, { status: 204 })`
- `HttpServerResponse.redirect` → `Response.redirect(new URL('/login', req.url), 302)`; Hono `c.redirect('/login')`
- `HttpServerResponse.uint8Array` → `new Response(bytes, { headers: { 'content-type': 'application/octet-stream' } })`
- `HttpServerResponse.text` → `new Response('ok')`; Hono `c.text('ok')`
- `HttpServerResponse.html` → `new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } })`; Hono `c.html(html)`
- `HttpServerResponse.json` → `Response.json(data, { status: 201 })`; Hono `c.json(data, 201)`
- `HttpServerResponse.jsonUnsafe` → `Response.json(data)`
- `HttpServerResponse.urlParams` → `new Response(new URLSearchParams({ access_token, token_type: 'bearer' }))`
- `HttpServerResponse.raw` → `new Response(body as BodyInit, init)`; Fastify `reply.send(nodeStream)`
- `HttpServerResponse.formData` → `new Response(form)`
- `HttpServerResponse.file` → `new Response(await openAsBlob(path, { type: 'application/pdf' }))` (`node:fs`); `new Response(Bun.file(path))`; ranges and ETags: `serveStatic` / `@fastify/static`
- `HttpServerResponse.fileWeb` → `new Response(file, { headers: { 'content-disposition': 'attachment; filename="' + file.name + '"' } })`
- `HttpServerResponse.setHeader` → `res.headers.set('cache-control', 'no-store')`
- `HttpServerResponse.appendHeader` → `res.headers.append('vary', 'accept-encoding')`
- `HttpServerResponse.removeHeader` → `res.headers.delete('server')`
- `HttpServerResponse.setHeaders` → `for (const [k, v] of Object.entries(more)) res.headers.set(k, v)`
- `HttpServerResponse.removeCookie` → `const kept = res.headers.getSetCookie().filter((s) => parseSetCookie(s).name !== 'sid'); res.headers.delete('set-cookie'); for (const s of kept) res.headers.append('set-cookie', s)`
- `HttpServerResponse.replaceCookies` → `res.headers.delete('set-cookie'); for (const c of cookies) res.headers.append('set-cookie', stringifySetCookie(c))`
- `HttpServerResponse.updateCookies` → `const next = f(res.headers.getSetCookie().map((s) => parseSetCookie(s)))` then `replaceCookies`
- `HttpServerResponse.mergeCookies` → `for (const c of more) res.headers.append('set-cookie', stringifySetCookie(c))`
- `HttpServerResponse.setCookies` → `for (const [name, value, opts] of list) res.headers.append('set-cookie', stringifySetCookie({ name, value, ...opts }))`
- `HttpServerResponse.setCookiesUnsafe` → `for (const [name, value, opts] of list) res.headers.append('set-cookie', stringifySetCookie({ name, value, ...opts }))` (same loop as `setCookies`; invalid input throws)
- `HttpServerResponse.setBody` → `new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers })`
- `HttpServerResponse.setBodyKeepHeaders` → `new Response(body, res)`
- `HttpServerResponse.setStatus` → `new Response(res.body, { status: 202, headers: res.headers })`; Hono `c.status(202)`
- `HttpServerResponse.omitsBody` → `const nullBody = (s: number) => s === 101 || s === 103 || s === 204 || s === 205 || s === 304`
- `HttpServerResponse.fromClientResponse` → `const upstream = await fetch(url, { signal }); return new Response(upstream.body, upstream)`

**Covered by an open standard** (`standard`, 6)

- `HttpServerResponse.htmlStream` → `new Response(ReadableStream.from(chunks()).pipeThrough(new TextEncoderStream()), { headers: { 'content-type': 'text/html; charset=utf-8' } })` with `async function* chunks() { yield head; yield await body() }`
- `HttpServerResponse.stream` → `new Response(readable, { headers: { 'content-type': 'application/x-ndjson' } })`; from an async iterable `ReadableStream.from(iter)`
- `HttpServerResponse.setCookie` → `res.headers.append('set-cookie', stringifySetCookie({ name: 'sid', value: id, httpOnly: true, secure: true, sameSite: 'lax', path: '/' }))`; Hono `setCookie(c, 'sid', id, opts)`
- `HttpServerResponse.expireCookie` → `res.headers.append('set-cookie', stringifySetCookie({ name: 'sid', value: '', maxAge: 0, expires: new Date(0), path: '/' }))`; Hono `deleteCookie(c, 'sid')`
- `HttpServerResponse.setCookieUnsafe` → Same call; `stringifySetCookie` throws on an invalid name
- `HttpServerResponse.expireCookieUnsafe` → Same call as `expireCookie`

**The concept is gone; write this instead** (`not-needed`, 3)

- `HttpServerResponse.toWeb` → Nothing to convert: it is a `Response`
- `HttpServerResponse.toClientResponse` → Nothing to convert
- `HttpServerResponse.fromWeb` → Nothing to convert

**Provided or proposed by better-effect, or still open** (1)

- `HttpServerResponse.schemaJson` → Q-C08-11. Today: `Response.json(toWire(user))` with a hand-written `toWire`, or `Response.json(data satisfies z.input<typeof UserOut>)` (`open`)

## Use these instead

`HttpServerResponse`: an immutable copy of `Response`, with helpers to un-immutable it one header at a time.

- Nothing to install: `Response`, `Response.json`, `Response.redirect`, `Headers`, `ReadableStream`
- [hono](https://www.npmjs.com/package/hono): `c.json`, `c.text`, `c.html`, `c.redirect`, `c.header`, `hono/cookie`, `hono/streaming`. Fits because: shortcuts that still produce a Web `Response`.
- [cookie](https://www.npmjs.com/package/cookie): serialize `Set-Cookie` values. Fits because: plain function; works with any `Headers`.
- [fastify](https://www.npmjs.com/package/fastify): `reply.code(201).header(k, v).send(data)` if you are on Fastify. Fits because: its own reply object, serialization by schema.

## Notes and gaps

- Ops should return data, not responses. The handler turns `r.value` into `Response.json(r.value)`; this keeps ops callable from non-HTTP entry points.
- `schemaJson` is the existing Q-C08-11 (encode direction).

---
<!-- file: api/packages/effect/http/HttpStaticServer.md -->

# packages/effect/http/HttpStaticServer → better-effect

Upstream purpose: A ready-made handler that serves files from a directory, with an index file, single-page-app fallback, cache-control, MIME lookup, ETag and range handling, and a layer that mounts it on the router.

Module disposition: out-of-scope (recipe: airlocks/hono.ts; Q-P3-18 open: disposition word) → the framework's static middleware: `serveStatic` (Hono, per runtime) or `@fastify/static`

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `make` | const | `out-of-scope` | `app.use('/assets/*', serveStatic({ root: './public' }))` from `@hono/node-server/serve-static` (or `hono/bun`, `hono/deno`, `hono/cloudflare-workers`); SPA fallback: `app.get('*', serveStatic({ path: './public/index.html' }))` | The framework owns this (DL-05). Path traversal protection, ranges and MIME types are the middleware's; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `layer` | const | `out-of-scope` | `await app.register(fastifyStatic, { root: join(import.meta.dirname, 'public'), prefix: '/assets/', cacheControl: true, maxAge: '1h' })` from `@fastify/static` | No layers (CC-08); the composition root is `wire()`; recipe: airlocks/fastify.ts (Q-P3-18 open: disposition word) |

## You already have this

A static file server, in the HTTP module of an effect system, for completeness.

**Done by a recipe over the framework you already picked** (`out-of-scope`, recipe (Q-P3-18), 2)

- `HttpStaticServer.make` → `app.use('/assets/*', serveStatic({ root: './public' }))` from `@hono/node-server/serve-static` (or `hono/bun`, `hono/deno`, `hono/cloudflare-workers`); SPA fallback: `app.get('*', serveStatic({ path: './public/index.html' }))`
- `HttpStaticServer.layer` → `await app.register(fastifyStatic, { root: join(import.meta.dirname, 'public'), prefix: '/assets/', cacheControl: true, maxAge: '1h' })` from `@fastify/static`

## Use these instead

`HttpStaticServer`: nginx was busy.

- [@hono/node-server](https://www.npmjs.com/package/@hono/node-server): `serveStatic` for Hono on Node. Fits because: one middleware; Bun, Deno and Workers variants ship inside `hono`.
- [@fastify/static](https://www.npmjs.com/package/@fastify/static): static files for Fastify: ETag, ranges, precompressed files, `reply.sendFile`. Fits because: official plugin behind the Fastify recipe (`airlocks/fastify.ts`).
- [sirv](https://www.npmjs.com/package/sirv): standalone static middleware for `(req, res)` servers. Fits because: small, fast, framework-free.

## Notes and gaps

- In production this is usually a CDN or object storage in front of the app; the picks cover development and small deployments.

---
<!-- file: api/packages/effect/http/HttpStatus.md -->

# packages/effect/http/HttpStatus → better-effect

Upstream purpose: A union of names for the registered HTTP status codes and a function that turns a name into its number.

Module disposition: platform → the number: `404`

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Literal` | type | `platform` | `const Status = { ok: 200, created: 201, noContent: 204, badRequest: 400, unauthorized: 401, forbidden: 403, notFound: 404, conflict: 409, unprocessable: 422, tooManyRequests: 429 } as const; type StatusName = keyof typeof Status` | A `const` object of the dozen codes your API uses; erasable syntax, no enum (C-09) |
| `fromLiteral` | const | `platform` | `Status.notFound`, or just `404` | Property access |

## You already have this

`fromLiteral('NotFound')`. For when `404` felt too recognisable.

**Already in the language or runtime** (`platform`, 2)

- `HttpStatus.Literal` (type) → `const Status = { ok: 200, created: 201, noContent: 204, badRequest: 400, unauthorized: 401, forbidden: 403, notFound: 404, conflict: 409, unprocessable: 422, tooManyRequests: 429 } as const; type StatusName = keyof typeof Status`
- `HttpStatus.fromLiteral` → `Status.notFound`, or just `404`

## Use these instead

`HttpStatus`: a lookup table for numbers every reader already knows.

- Nothing to install: numeric literals; `http.STATUS_CODES` in `node:http` for code → reason phrase
- [statuses](https://www.npmjs.com/package/statuses): status code ↔ message, plus `redirect`/`empty`/`retry` sets. Fits because: one small function, used by Koa and Express.
- [hono](https://www.npmjs.com/package/hono): `StatusCode`, `ContentfulStatusCode` types from `hono/utils/http-status`. Fits because: typed codes if you want the compiler to reject `c.json(x, 204)`.

## Notes and gaps

- Upstream's table has both `OK` and `Ok` for 200, which says something about naming things.

---
<!-- file: api/packages/effect/http/HttpTraceContext.md -->

# packages/effect/http/HttpTraceContext → better-effect

Upstream purpose: Encode the current span into outgoing trace headers and decode an incoming parent span from headers, supporting W3C `traceparent`, single-header B3 and multi-header B3, trying each in turn.

Module disposition: standard → `propagation.inject` / `propagation.extract` from `@opentelemetry/api`, with the W3C propagator (default) and `@opentelemetry/propagator-b3` when B3 is needed

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `FromHeaders` | interface | `standard` | `TextMapPropagator['extract']` from `@opentelemetry/api` | The standard propagator interface |
| `toHeaders` | const | `standard` | `const headers = new Headers(); propagation.inject(context.active(), headers, { set: (h, k, v) => h.set(k, v) })` | Writes `traceparent`/`tracestate` (and `b3` if that propagator is registered). ST-17 Trace propagation |
| `fromHeaders` | const | `standard` | `const parent = propagation.extract(context.active(), req.headers, { get: (h, k) => h.get(k) ?? undefined, keys: (h) => [...h.keys()] })` | Tries every registered propagator: `new CompositePropagator({ propagators: [new W3CTraceContextPropagator(), new B3Propagator()] })` |
| `b3` | const | `standard` | `new B3Propagator()` from `@opentelemetry/propagator-b3` (single-header is its default) | Zipkin B3 single header |
| `xb3` | const | `standard` | `new B3Propagator({ injectEncoding: B3InjectEncoding.MULTI_HEADER })`; extraction accepts both encodings | `X-B3-TraceId` / `X-B3-SpanId` / `X-B3-Sampled` |
| `w3c` | const | `standard` | `new W3CTraceContextPropagator()` from `@opentelemetry/core` (registered by default by the Node SDK) | W3C Trace Context |

## You already have this

Three trace header formats, parsed by hand, next to an ecosystem whose whole job is parsing them.

**Covered by an open standard** (`standard`, 6)

- `HttpTraceContext.FromHeaders` (interface) → `TextMapPropagator['extract']` from `@opentelemetry/api`
- `HttpTraceContext.toHeaders` → `const headers = new Headers(); propagation.inject(context.active(), headers, { set: (h, k, v) => h.set(k, v) })`
- `HttpTraceContext.fromHeaders` → `const parent = propagation.extract(context.active(), req.headers, { get: (h, k) => h.get(k) ?? undefined, keys: (h) => [...h.keys()] })`
- `HttpTraceContext.b3` → `new B3Propagator()` from `@opentelemetry/propagator-b3` (single-header is its default)
- `HttpTraceContext.xb3` → `new B3Propagator({ injectEncoding: B3InjectEncoding.MULTI_HEADER })`; extraction accepts both encodings
- `HttpTraceContext.w3c` → `new W3CTraceContextPropagator()` from `@opentelemetry/core` (registered by default by the Node SDK)

## Use these instead

`HttpTraceContext`: a private implementation of a public standard.

- [@opentelemetry/api](https://www.npmjs.com/package/@opentelemetry/api): `propagation`, `context`, `trace`. Fits because: the API better-effect's `@better-effect/opentelemetry` is built on (CC-07); optional peer.
- [@opentelemetry/core](https://www.npmjs.com/package/@opentelemetry/core): `W3CTraceContextPropagator`, `CompositePropagator`. Fits because: reference implementation of the W3C format.
- [@opentelemetry/propagator-b3](https://www.npmjs.com/package/@opentelemetry/propagator-b3): B3 single- and multi-header propagation. Fits because: for meshes that still speak Zipkin.

## Notes and gaps

- With HTTP instrumentation registered (`@opentelemetry/instrumentation-undici` for outgoing `fetch`, `@hono/otel` / `@fastify/otel` / `@opentelemetry/instrumentation-http` for incoming), neither call is written by hand; `withSpan('fetchProfile', op)` spans nest under the extracted parent.
- Same answer as the core ledger's `Tracer#externalSpan` row (C-batch for `effect/Tracer`).

---
<!-- file: api/packages/effect/http/Mime.md -->

# packages/effect/http/Mime → better-effect

Upstream purpose: Look up the MIME type for a file name or extension, and the default or all extensions for a MIME type, from a bundled table.

Module disposition: out-of-scope → the `mime` package (or `mrmime` when size matters); `Blob.type` / `File.type` when the platform already knows

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `getType` | const | `out-of-scope` | `mime.getType('report.pdf') ?? 'application/octet-stream'` with `import mime from 'mime'` | Returns `null` for unknown extensions; pick your own default |
| `getExtension` | const | `out-of-scope` | `mime.getExtension('text/html')` → `'html'` | Same package |
| `getAllExtensions` | const | `out-of-scope` | `mime.getAllExtensions('image/jpeg')` → `Set { 'jpeg', 'jpg', 'jpe' }` | Returns a `Set` (mime ≥ 4) |

## You already have this

A table of file extensions, shipped inside an effect system.

**Not ours to ship; write or use this instead** (`out-of-scope`, 3)

- `Mime.getType` → `mime.getType('report.pdf') ?? 'application/octet-stream'` with `import mime from 'mime'`
- `Mime.getExtension` → `mime.getExtension('text/html')` → `'html'`
- `Mime.getAllExtensions` → `mime.getAllExtensions('image/jpeg')` → `Set { 'jpeg', 'jpg', 'jpe' }`

## Use these instead

`effect/http/Mime`: the IANA registry, vendored.

- Nothing to install: `file.type` on a `File`/`Blob`; Bun: `Bun.file(path).type`
- [mime](https://www.npmjs.com/package/mime): extension ↔ MIME type, full and lite tables. Fits because: zero dependencies, ESM, typed; data tracks the IANA registry.
- [mrmime](https://www.npmjs.com/package/mrmime): tiny extension → MIME lookup. Fits because: under 3 kB for edge bundles (QG-08 mindset).

## Notes and gaps

- Out of scope as a data table (same reasoning as the C18 data-format modules). Static file middleware brings its own lookup.

---
<!-- file: api/packages/effect/http/Multipart.md -->

# packages/effect/http/Multipart → better-effect

Upstream purpose: Multipart form-data handling on top of the low-level parser: a part model (text field, streamed file, file saved to a temp directory), a streaming parse channel, persisting a whole form to disk as a record, schemas for saved files, schema decoders for the persisted record, a typed error, and limits (part count, field size, file size, total size, which MIME types count as fields) held in ambient references.

Module disposition: platform → `await request.formData()` (entries are `string | File`); for uploads too large to buffer, a streaming parser such as `@remix-run/multipart-parser` or `@fastify/multipart`

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (31)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | const | `not-needed` | Nothing to write | Brand checks exist because upstream values are opaque; a platform class needs none |
| `Part` | type | `platform` | `FormDataEntryValue` (`string \| File`); streaming: `MultipartPart` from `@remix-run/multipart-parser` | DOM lib type |
| `Part` | namespace | `platform` | `File` and `string` | No shared prototype types to name |
| `Field` | interface | `platform` | `const title = form.get('title')` with `typeof title === 'string'` | A text field is a string entry |
| `isPart` | const | `not-needed` | Nothing to write: entries are typed `FormDataEntryValue` | Brand checks exist because upstream values are opaque; a platform class needs none |
| `isStreamPart` | const | `not-needed` | Nothing to write; in a streaming loop every `part` is one | Same |
| `isField` | const | `platform` | `typeof v === 'string'`; streaming: `part.isText` | `typeof` |
| `File` | interface | `platform` | `File`: `name`, `type`, `size`, `stream()`, `bytes()`, `text()` | The platform class (global on Node ≥ 20) |
| `isFile` | const | `platform` | `v instanceof File`; streaming: `part.isFile` | `instanceof` |
| `PersistedFile` | interface | `platform` | `type SavedFile = { field: string; name: string; type: string; path: string }` | A plain object you build after writing the file |
| `isPersistedFile` | const | `not-needed` | Nothing to write | You created the object; you know its type |
| `Persisted` | interface | `platform` | `Record<string, string \| SavedFile[]>` | Type alias |
| `MultipartErrorReason` | class | `not-needed` | `class MultipartError extends NamedError('MultipartError')<{ kind: 'too-large' \| 'too-many-parts' \| 'malformed'; cause?: unknown }> {}` | The category is the field `kind` on a flat `NamedError` failure |
| `MultipartError` | class | `core` | `const form = await use(airlock({ classify: (cause) => new MultipartError({ kind: 'malformed', cause }) })(() => req.formData()))`; streaming: map `MaxFileSizeExceededError` → `'too-large'`, `MaxPartsExceededError` → `'too-many-parts'` | Uploads are untrusted input, so the failure is typed (C17 convention) |
| `isMultipartError` | const | `platform` | `e.name === 'MultipartError'` | `name` narrows |
| `PersistedFileSchema` | interface | `standard` | `z.output<typeof Upload>` where `const Upload = z.file().check(z.mime(['image/png', 'image/jpeg']), z.maxSize(5 * 1024 * 1024))` | Valibot spelling; any Standard Schema validator with a file check works |
| `PersistedFileSchema` | const | `standard` | `z.file()` | Validates a `File`/`Blob` entry |
| `FilesSchema` | const | `standard` | `z.array(z.file())` over `form.getAll('photos')` | Repeated field name |
| `SingleFileSchema` | const | `standard` | `z.file()` over `form.get('avatar')` | `get` returns the first entry |
| `schemaPersisted` | const | `package` | `const input = await use(decode(z.object({ title: z.string(), avatar: z.file() }))(Object.fromEntries(form)))` | Curried `decode` from `@better-effect/schema`; use `form.getAll(name)` for repeated fields before decoding |
| `schemaJson` | const | `package` | `await use(decode(Meta)(JSON.parse(String(form.get('meta')))))` | JSON carried in a form field |
| `makeConfig` | const | `out-of-scope` | `const opts = { maxFileSize: 10 * 1024 * 1024, maxParts: 20, maxTotalSize: 50 * 1024 * 1024 }`; boundary: `getMultipartBoundary(req.headers.get('content-type') ?? '')` | Owned by the parser library; better-effect ships no multipart parser (DL-05). Options object for `parseMultipartRequest` |
| `makeChannel` | const | `out-of-scope` | `for await (const part of parseMultipartRequest(req, opts)) { if (part.isFile) await save(part.filename, part.bytes); else fields[part.name!] = part.text }` | An async generator of parts with backpressure; forward `signal` by constructing the request with it |
| `collectUint8Array` | const | `standard` | `await new Response(readable).bytes()`; for a part, `part.bytes` | Fetch Standard body mixin (same answer as `Stream#mkUint8Array` in the core ledger). `Response.bytes()` needs Node ≥ 22.3; otherwise `new Uint8Array(await res.arrayBuffer())` |
| `toPersisted` | const | `out-of-scope` | `const dir = await mkdtemp(join(tmpdir(), 'upload-')); await using _ = { [Symbol.asyncDispose]: () => rm(dir, { recursive: true, force: true }) }; for await (const part of parseMultipartRequest(req, opts)) if (part.isFile) await writeFile(join(dir, randomUUID()), part.bytes)` | Temp directory removed when the block exits (CC-05). Never use the client's file name as a path. Fastify: `await request.saveRequestFiles()` does all of this |
| `limitsServices` | const | `out-of-scope` | `{ maxFileSize, maxParts, maxTotalSize, maxHeaderSize }` passed to `parseMultipartRequest`; Fastify: `register(multipart, { limits: { fileSize, files, fieldSize, parts } })` | A parser option passed at the call site, not an ambient reference |
| `withLimits` | namespace | `out-of-scope` | `MultipartParserOptions` from `@remix-run/multipart-parser` | The options type |
| `MaxParts` | const | `out-of-scope` | `{ maxParts: 20 }` | A parser option passed at the call site, not an ambient reference |
| `MaxFieldSize` | const | `out-of-scope` | Fastify: `limits: { fieldSize: 1024 * 1024 }`; streaming loop: `if (part.isText && part.size > 1024 * 1024) return fail(new MultipartError({ kind: 'too-large' }))` | A parser option passed at the call site, not an ambient reference |
| `MaxFileSize` | const | `out-of-scope` | `{ maxFileSize: 10 * 1024 * 1024 }` | A parser option passed at the call site, not an ambient reference |
| `FieldMimeTypes` | const | `out-of-scope` | `const asField = part.isText \|\| part.mediaType === 'application/json'` | A condition in your loop, not configuration |

## You already have this

`request.formData()` returns a `FormData`. The rest is thirty-one exports about doing that incrementally.

**Already in the language or runtime** (`platform`, 9)

- `Multipart.Part` (type) → `FormDataEntryValue` (`string | File`); streaming: `MultipartPart` from `@remix-run/multipart-parser`
- `Multipart.Part` (namespace) → `File` and `string`
- `Multipart.Field` (interface) → `const title = form.get('title')` with `typeof title === 'string'`
- `Multipart.isField` → `typeof v === 'string'`; streaming: `part.isText`
- `Multipart.File` (interface) → `File`: `name`, `type`, `size`, `stream()`, `bytes()`, `text()`
- `Multipart.isFile` → `v instanceof File`; streaming: `part.isFile`
- `Multipart.PersistedFile` (interface) → `type SavedFile = { field: string; name: string; type: string; path: string }`
- `Multipart.Persisted` (interface) → `Record<string, string | SavedFile[]>`
- `Multipart.isMultipartError` → `e.name === 'MultipartError'`

**Covered by an open standard** (`standard`, 5)

- `Multipart.PersistedFileSchema` (interface) → `z.output<typeof Upload>` where `const Upload = z.file().check(z.mime(['image/png', 'image/jpeg']), z.maxSize(5 * 1024 * 1024))`
- `Multipart.PersistedFileSchema` → `z.file()`
- `Multipart.FilesSchema` → `z.array(z.file())` over `form.getAll('photos')`
- `Multipart.SingleFileSchema` → `z.file()` over `form.get('avatar')`
- `Multipart.collectUint8Array` → `await new Response(readable).bytes()`; for a part, `part.bytes`

**The concept is gone; write this instead** (`not-needed`, 5)

- `Multipart.TypeId` → Nothing to write
- `Multipart.isPart` → Nothing to write: entries are typed `FormDataEntryValue`
- `Multipart.isStreamPart` → Nothing to write; in a streaming loop every `part` is one
- `Multipart.isPersistedFile` → Nothing to write
- `Multipart.MultipartErrorReason` → `class MultipartError extends NamedError('MultipartError')<{ kind: 'too-large' | 'too-many-parts' | 'malformed'; cause?: unknown }> {}`

**Not ours to ship; write or use this instead** (`out-of-scope`, 9)

- `Multipart.makeConfig` → `const opts = { maxFileSize: 10 * 1024 * 1024, maxParts: 20, maxTotalSize: 50 * 1024 * 1024 }`; boundary: `getMultipartBoundary(req.headers.get('content-type') ?? '')`
- `Multipart.makeChannel` → `for await (const part of parseMultipartRequest(req, opts)) { if (part.isFile) await save(part.filename, part.bytes); else fields[part.name!] = part.text }`
- `Multipart.toPersisted` → `const dir = await mkdtemp(join(tmpdir(), 'upload-')); await using _ = { [Symbol.asyncDispose]: () => rm(dir, { recursive: true, force: true }) }; for await (const part of parseMultipartRequest(req, opts)) if (part.isFile) await writeFile(join(dir, randomUUID()), part.bytes)`
- `Multipart.limitsServices` → `{ maxFileSize, maxParts, maxTotalSize, maxHeaderSize }` passed to `parseMultipartRequest`; Fastify: `register(multipart, { limits: { fileSize, files, fieldSize, parts } })`
- `Multipart.withLimits` (namespace) → `MultipartParserOptions` from `@remix-run/multipart-parser`
- `Multipart.MaxParts` → `{ maxParts: 20 }`
- `Multipart.MaxFieldSize` → Fastify: `limits: { fieldSize: 1024 * 1024 }`; streaming loop: `if (part.isText && part.size > 1024 * 1024) return fail(new MultipartError({ kind: 'too-large' }))`
- `Multipart.MaxFileSize` → `{ maxFileSize: 10 * 1024 * 1024 }`
- `Multipart.FieldMimeTypes` → `const asField = part.isText || part.mediaType === 'application/json'`

**Provided or proposed by better-effect, or still open** (3)

- `Multipart.MultipartError` → `const form = await use(airlock({ classify: (cause) => new MultipartError({ kind: 'malformed', cause }) })(() => req.formData()))`; streaming: map `MaxFileSizeExceededError` → `'too-large'`, `MaxPartsExceededError` → `'too-many-parts'` (`core`)
- `Multipart.schemaPersisted` → `const input = await use(decode(z.object({ title: z.string(), avatar: z.file() }))(Object.fromEntries(form)))` (`package`)
- `Multipart.schemaJson` → `await use(decode(Meta)(JSON.parse(String(form.get('meta')))))` (`package`)

## Use these instead

`effect/http/Multipart`: `formData()`, unrolled.

- Nothing to install: `Request.formData()`, `FormData`, `File` (buffers the whole body in memory; fine up to a few megabytes with a `bodyLimit` in front)
- [@remix-run/multipart-parser](https://www.npmjs.com/package/@remix-run/multipart-parser): streaming multipart parser for any runtime with Web Streams. Fits because: async generator of parts, size limits as options, no Node built-ins.
- [@fastify/multipart](https://www.npmjs.com/package/@fastify/multipart): multipart for Fastify: streams, temp files with cleanup, limits. Fits because: official plugin behind the Fastify recipe (`airlocks/fastify.ts`); `saveRequestFiles()` replaces `toPersisted`.
- [valibot](https://www.npmjs.com/package/valibot): `z.file()`, `z.mime()`, `z.maxSize()` validators. Fits because: Standard Schema, used through `decode(schema)(input)`.

## Notes and gaps

- Two honest paths: buffer with `formData()` behind a body-size limit, or stream with a parser library. Upstream's 'persist everything to a temp directory, then decode' is the second path with a schema on top; the `toPersisted` row shows it in six lines.
- Always set limits. The platform `formData()` has none of its own; put `bodyLimit` (Hono) or `bodyLimit` (Fastify option) in front.

---
<!-- file: api/packages/effect/http/MultipartParser.md -->

# packages/effect/http/MultipartParser → better-effect

Upstream purpose: The low-level, callback-driven streaming multipart parser: feed it byte chunks, get callbacks for fields, file chunks, errors and completion, with limits on part count and sizes, a rule for deciding whether a part is a file, and charset-aware field decoding.

Module disposition: out-of-scope → a multipart parser library: `parseMultipartStream` / `parseMultipartRequest` from `@remix-run/multipart-parser`, or the framework plugin

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `PartInfo` | interface | `out-of-scope` | `MultipartPart` getters: `part.name`, `part.filename`, `part.mediaType`, `part.headers` | Owned by the parser library; better-effect ships no multipart parser (DL-05) |
| `MultipartError` | type | `out-of-scope` | `MultipartParseError` and its subclasses `MaxFileSizeExceededError`, `MaxPartsExceededError`, `MaxTotalSizeExceededError`, `MaxHeaderSizeExceededError`; map to a `NamedError` failure in `airlock` | Library errors become typed failures at the op boundary (see `http/Multipart#MultipartError`) |
| `BaseConfig` | type | `out-of-scope` | `ParseMultipartOptions`: `{ boundary, maxHeaderSize?, maxFileSize?, maxParts?, maxTotalSize? }` | Owned by the parser library; better-effect ships no multipart parser (DL-05) |
| `Config` | type | `out-of-scope` | No callbacks: `for await (const part of parseMultipartStream(stream, { boundary })) { … }` | An async generator replaces `onField` / `onFile` / `onError` / `onDone`; errors are thrown, completion is the loop ending |
| `Parser` | interface | `out-of-scope` | `AsyncGenerator<MultipartPart>` returned by `parseMultipartStream` | Pull-based, so backpressure is the `for await` |
| `make` | const | `out-of-scope` | `parseMultipartStream(req.body!, { boundary: getMultipartBoundary(req.headers.get('content-type')!)!, maxFileSize })` | Or `parseMultipartRequest(req, opts)`, which reads the boundary itself |
| `defaultIsFile` | const | `out-of-scope` | `part.isFile` | True when the part has a file name or a non-text media type |
| `decodeField` | const | `platform` | `part.text`; for a declared charset `new TextDecoder(charset).decode(part.bytes)` | `TextDecoder` knows the legacy encodings |

## You already have this

A hand-written multipart state machine. Somebody had to, and somebody already had.

**Already in the language or runtime** (`platform`, 1)

- `MultipartParser.decodeField` → `part.text`; for a declared charset `new TextDecoder(charset).decode(part.bytes)`

**Not ours to ship; write or use this instead** (`out-of-scope`, 7)

- `MultipartParser.PartInfo` (interface) → `MultipartPart` getters: `part.name`, `part.filename`, `part.mediaType`, `part.headers`
- `MultipartParser.MultipartError` (type) → `MultipartParseError` and its subclasses `MaxFileSizeExceededError`, `MaxPartsExceededError`, `MaxTotalSizeExceededError`, `MaxHeaderSizeExceededError`; map to a `NamedError` failure in `airlock`
- `MultipartParser.BaseConfig` (type) → `ParseMultipartOptions`: `{ boundary, maxHeaderSize?, maxFileSize?, maxParts?, maxTotalSize? }`
- `MultipartParser.Config` (type) → No callbacks: `for await (const part of parseMultipartStream(stream, { boundary })) { … }`
- `MultipartParser.Parser` (interface) → `AsyncGenerator<MultipartPart>` returned by `parseMultipartStream`
- `MultipartParser.make` → `parseMultipartStream(req.body!, { boundary: getMultipartBoundary(req.headers.get('content-type')!)!, maxFileSize })`
- `MultipartParser.defaultIsFile` → `part.isFile`

## Use these instead

`MultipartParser`: RFC 7578, again.

- [@remix-run/multipart-parser](https://www.npmjs.com/package/@remix-run/multipart-parser): streaming multipart parser on Web Streams. Fits because: async-iterable output, limits as options, runs on Node, Bun, Deno and Workers.
- [@fastify/multipart](https://www.npmjs.com/package/@fastify/multipart): multipart handling for Fastify. Fits because: official plugin with file streams and limits.

## Notes and gaps

- `busboy`, the classic Node parser, was checked and not listed: its registry metadata declares no licence field, so it fails the 'permissive licence, verified' rule even though the project is widely used.

---
<!-- file: api/packages/effect/http/MultipartParser/HeadersParser.md -->

# packages/effect/http/MultipartParser/HeadersParser → better-effect

Upstream purpose: An incremental parser for the header block of one multipart part: feed it chunks and it answers 'need more input', 'failed' with a reason, or the parsed headers and where the body starts.

Module disposition: not-needed → nothing to write: the parser library exposes the result as `part.headers`

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `FailureReason` | type | `not-needed` | Nothing to write; the library throws `MultipartParseError` or `MaxHeaderSizeExceededError` | Internal state of a parser you no longer maintain |
| `Continue` | interface | `not-needed` | Nothing to write: `for await` already waits for more bytes | Internal state of a parser you no longer maintain |
| `Failure` | interface | `not-needed` | `catch (e) { if (e instanceof MultipartParseError) … }`, or map it in `airlock` | Internal state of a parser you no longer maintain |
| `Headers` | interface | `not-needed` | `part.headers['content-type']`, `part.name`, `part.filename` | The parsed header block of a part |
| `ReturnValue` | type | `not-needed` | Nothing to write | Internal state of a parser you no longer maintain |
| `make` | const | `not-needed` | Nothing to construct; if you truly need to parse a raw header block: `new Headers(raw.split('\r\n').filter(Boolean).map((l) => { const i = l.indexOf(':'); return [l.slice(0, i), l.slice(i + 1).trim()] as [string, string] }))` | One `split` for the rare standalone case |

## You already have this

The parser inside the parser.

**The concept is gone; write this instead** (`not-needed`, 6)

- `HeadersParser.FailureReason` (type) → Nothing to write; the library throws `MultipartParseError` or `MaxHeaderSizeExceededError`
- `HeadersParser.Continue` (interface) → Nothing to write: `for await` already waits for more bytes
- `HeadersParser.Failure` (interface) → `catch (e) { if (e instanceof MultipartParseError) … }`, or map it in `airlock`
- `HeadersParser.Headers` (interface) → `part.headers['content-type']`, `part.name`, `part.filename`
- `HeadersParser.ReturnValue` (type) → Nothing to write
- `HeadersParser.make` → Nothing to construct; if you truly need to parse a raw header block: `new Headers(raw.split('\r\n').filter(Boolean).map((l) => { const i = l.indexOf(':'); return [l.slice(0, i), l.slice(i + 1).trim()] as [string, string] }))`

## Use these instead

`HeadersParser`: exported, presumably, because it was there.

- [@remix-run/multipart-parser](https://www.npmjs.com/package/@remix-run/multipart-parser): multipart parser that does this internally. Fits because: you get `part.headers` and never see the state machine.
- [@remix-run/headers](https://www.npmjs.com/package/@remix-run/headers): typed `Content-Disposition` / `Content-Type` parsing. Fits because: for reading `filename*` and parameters correctly.

## Notes and gaps

- Listed in full so the upstream names remain searchable in the docs; none of them needs a counterpart.

---
<!-- file: api/packages/effect/http/MultipartParser/Search.md -->

# packages/effect/http/MultipartParser/Search → better-effect

Upstream purpose: An incremental byte-sequence search used to find the multipart boundary across chunk borders, reporting the bytes between matches through a callback.

Module disposition: not-needed → nothing to write: boundary search is internal to the parser library; `Buffer.prototype.indexOf` for a one-off

Package fate: see package summary (`http/index`): no `@better-effect/http`. Client side is `fetch` plus `@better-effect/core`/`@better-effect/schedule`; server side is the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (DL-05)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `make` | const | `not-needed` | Nothing to construct. One-off search in a chunk: `Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength).indexOf('\r\n--' + boundary)` | Matches that straddle two chunks are exactly why you use a parser library instead |

## You already have this

A substring search, promoted to a public module.

**The concept is gone; write this instead** (`not-needed`, 1)

- `Search.make` → Nothing to construct. One-off search in a chunk: `Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength).indexOf('\r\n--' + boundary)`

## Use these instead

`MultipartParser/Search`: `indexOf`, with state.

- Nothing to install: `Buffer.prototype.indexOf` on Node, Bun and Deno
- [@remix-run/multipart-parser](https://www.npmjs.com/package/@remix-run/multipart-parser): does the cross-chunk boundary search for you. Fits because: the only place this algorithm needs to live.

## Notes and gaps

- On runtimes without `Buffer` (browsers, some edge runtimes) there is no built-in sequence search on `Uint8Array`; that is one more reason the answer is the library.

---
<!-- file: api/packages/effect/http/index.md -->

# packages/effect/http/index → better-effect

Upstream purpose: Barrel of upstream's HTTP toolkit (`effect/unstable/http`): a full HTTP client, a server with router, middleware and static files, the request/response/body/header/cookie models both share, multipart parsing, MIME and status tables, trace-header propagation, and (in batch C23) URL, URL-parameter, HTML-template and problem-details helpers.

Module disposition: platform → no `@better-effect/http`. Client side: `fetch` + `@better-effect/core` (`airlock`, `timeout`, `recover`) + `@better-effect/schedule` `retry` + `@better-effect/opentelemetry` `withSpan`. Server side: the framework behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (or the Workers recipe (`airlocks/workers.ts`), the Lambda recipe (`airlocks/lambda.ts`)), whose handlers call `run`

Package fate: not needed as a package: there is no `@better-effect/http` (DL-05, G1 parity row 'HTTP … out of core'). The client half is the platform (`fetch`, `Request`, `Response`, `Headers`, `URL`) plus existing `@better-effect/*` combinators; the server half is a recipe concern (the Hono recipe (`airlocks/hono.ts`), the Fastify recipe (`airlocks/fastify.ts`), the Workers recipe (`airlocks/workers.ts`), the Lambda recipe (`airlocks/lambda.ts`) in G2); cookies, MIME, multipart and trace headers go to verified npm packages. Two things are open: whether to ship a small `fetch` lifter (Q-C22-01) and what the server recipes export (Q-C22-04)

## Exports (31)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Cookies` | namespace-re-export | `platform` | `parseCookie(req.headers.get('cookie') ?? '')` / `stringifySetCookie({ name, value, httpOnly: true })` from `cookie` | See `http/Cookies` |
| `Etag` | namespace-re-export | `platform` | `'"' + size.toString(16) + '-' + Math.trunc(mtimeMs).toString(16) + '"'` | See `http/Etag` |
| `FetchHttpClient` | namespace-re-export | `platform` | `deps: { fetch: typeof fetch }` | See `http/FetchHttpClient` |
| `FindMyWay` | namespace-re-export | `out-of-scope` | `new Hono()` / `fastify()`; standalone `findMyWay()` | See `http/FindMyWay`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `Headers` | namespace-re-export | `platform` | `new Headers(init)` | See `http/Headers` |
| `HttpBody` | namespace-re-export | `platform` | `body: JSON.stringify(value)` and the other `BodyInit` kinds | See `http/HttpBody` |
| `HttpClient` | namespace-re-export | `open` | Q-C22-01. Today: `const user = await use(decode(User)(await (await use(send(url))).json()))` with the 15-line app-owned `send` lifter over `deps.fetch` (recipe in `http/HttpClient`), wrapped as needed: `withSpan('getUser', retry(timeout(getUser(id), 5_000), { times: 3 }))` | Should better-effect ship the lifter (`send`, `NetworkError`, `HttpStatusError`, a `Retry-After`-aware policy), and if so where: a new the HTTP client recipe (`airlocks/http.ts`), or `@better-effect/core` (it has zero dependencies but HTTP is 'out of core' in G1)? Or recipe only, as these files assume? For: every team writes the same lines and the failure classes will differ per repo. Against: G2's recipe list has no fetch entry and `airlock` already does the lifting |
| `HttpClientError` | namespace-re-export | `core` | `type HttpFailure = NetworkError \| HttpStatusError \| BadBody \| EmptyBodyError \| ParseError` (`NamedError` classes) | See `http/HttpClientError` |
| `HttpClientRequest` | namespace-re-export | `platform` | `new Request(url, { method: 'POST', headers, body })` | See `http/HttpClientRequest` |
| `HttpClientResponse` | namespace-re-export | `platform` | `Response`; `await use(decode(User)(await res.json()))` | See `http/HttpClientResponse` |
| `HttpEffect` | namespace-re-export | `open` | Q-C22-04. Today: `app.get('/users/:id', async (c) => { const r = await run(loadUser(c.req.param('id')), deps, { signal: c.req.raw.signal }); return r.kind === 'ok' ? c.json(r.value) : toResponse(r.error) })` | G2 lists the Hono recipe (`airlocks/hono.ts`) and the Fastify recipe (`airlocks/fastify.ts`) but not what they export. Proposal to confirm or replace: one helper per recipe that takes an op factory, `deps` (or a `lazy(wire)` handle) and a failure → response mapping (exhaustive tag table or function), forwards the request's `AbortSignal`, and leaves defects to the framework's error handler. Should request validation (`sValidator`) be part of it or stay framework middleware? Batch C21 (`effect/http-api`) depends on the same answer |
| `HttpIncomingMessage` | namespace-re-export | `platform` | `Request \| Response` body methods: `await msg.json()` | See `http/HttpIncomingMessage` |
| `HttpMethod` | namespace-re-export | `platform` | `type HttpMethod = 'GET' \| 'POST' \| 'PUT' \| 'DELETE' \| 'PATCH' \| 'HEAD' \| 'OPTIONS'` | See `http/HttpMethod` |
| `HttpMiddleware` | namespace-re-export | `out-of-scope` | `app.use(cors())`, `app.use(compress())`, `app.use(logger())` from `hono/*`; `@fastify/cors`, `@fastify/compress` | See `http/HttpMiddleware`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `HttpPlatform` | namespace-re-export | `platform` | `new Response(await openAsBlob(path))`; `stream.pipeThrough(new CompressionStream('gzip'))` | See `http/HttpPlatform` |
| `HttpRouter` | namespace-re-export | `out-of-scope` | `const app = new Hono(); app.get('/users/:id', handler)` | See `http/HttpRouter`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `HttpServer` | namespace-re-export | `out-of-scope` | `serve({ fetch: app.fetch, port: 3000 })`; `await app.listen({ port: 3000 })` | See `http/HttpServer`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `HttpServerError` | namespace-re-export | `out-of-scope` | `toResponse(r.error)` with an exhaustive `switch (e.name)`; `app.onError` for defects | See `http/HttpServerError`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `HttpServerRequest` | namespace-re-export | `platform` | `Request` (`c.req.raw`) | See `http/HttpServerRequest` |
| `HttpServerRespondable` | namespace-re-export | `not-needed` | `switch (e.name) { case 'NotFound': return Response.json({ error: 'not_found' }, { status: 404 }) }` | See `http/HttpServerRespondable` |
| `HttpServerResponse` | namespace-re-export | `platform` | `Response.json(data, { status: 201 })` | See `http/HttpServerResponse` |
| `HttpStaticServer` | namespace-re-export | `out-of-scope` | `app.use('/assets/*', serveStatic({ root: './public' }))` | See `http/HttpStaticServer`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `HttpStatus` | namespace-re-export | `platform` | `404` | See `http/HttpStatus` |
| `HttpTraceContext` | namespace-re-export | `standard` | `propagation.inject(context.active(), headers, setter)` / `propagation.extract(context.active(), headers, getter)` | See `http/HttpTraceContext` |
| `Mime` | namespace-re-export | `out-of-scope` | `mime.getType('report.pdf')` from `mime` | See `http/Mime` |
| `Multipart` | namespace-re-export | `platform` | `const form = await req.formData()`; streaming: `for await (const part of parseMultipartRequest(req))` | See `http/Multipart` |
| `MultipartParser` | namespace-re-export | `out-of-scope` | `parseMultipartStream(stream, { boundary })` from `@remix-run/multipart-parser` | See `http/MultipartParser` |
| `ProblemDetails` | namespace-re-export | `standard` | `Response.json({ type: 'https://errors.example.com/not-found', title: 'Not found', status: 404, detail }, { status: 404, headers: { 'content-type': 'application/problem+json' } })` | RFC 9457. The module itself is in batch C23 (`effect-http-02`); its table there prevails |
| `Template` | namespace-re-export | `platform` | `` const page = (title: string) => `<h1>${escapeHtml(title)}</h1>` ``; or `html` from `hono/html`, which escapes interpolations | Template literals. The module itself is in batch C23; its table there prevails |
| `Url` | namespace-re-export | `platform` | `new URL('/v1/users', base)`; `URL.canParse(input)` | WHATWG URL. The module itself is in batch C23; its table there prevails |
| `UrlParams` | namespace-re-export | `platform` | `new URLSearchParams({ page: '2' })`; `url.searchParams.append('tag', 'a')` | WHATWG URL. The module itself is in batch C23; its table there prevails |

## You already have this

Thirty-one modules reimplementing the half of the web platform that was already implemented, twice, in every runtime.

**Already in the language or runtime** (`platform`, 17)

- `index.Cookies` → `parseCookie(req.headers.get('cookie') ?? '')` / `stringifySetCookie({ name, value, httpOnly: true })` from `cookie`
- `index.Etag` → `'"' + size.toString(16) + '-' + Math.trunc(mtimeMs).toString(16) + '"'`
- `index.FetchHttpClient` → `deps: { fetch: typeof fetch }`
- `index.Headers` → `new Headers(init)`
- `index.HttpBody` → `body: JSON.stringify(value)` and the other `BodyInit` kinds
- `index.HttpClientRequest` → `new Request(url, { method: 'POST', headers, body })`
- `index.HttpClientResponse` → `Response`; `await use(decode(User)(await res.json()))`
- `index.HttpIncomingMessage` → `Request | Response` body methods: `await msg.json()`
- `index.HttpMethod` → `type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH' | 'HEAD' | 'OPTIONS'`
- `index.HttpPlatform` → `new Response(await openAsBlob(path))`; `stream.pipeThrough(new CompressionStream('gzip'))`
- `index.HttpServerRequest` → `Request` (`c.req.raw`)
- `index.HttpServerResponse` → `Response.json(data, { status: 201 })`
- `index.HttpStatus` → `404`
- `index.Multipart` → `const form = await req.formData()`; streaming: `for await (const part of parseMultipartRequest(req))`
- `index.Template` → `` const page = (title: string) => `<h1>${escapeHtml(title)}</h1>` ``; or `html` from `hono/html`, which escapes interpolations
- `index.Url` → `new URL('/v1/users', base)`; `URL.canParse(input)`
- `index.UrlParams` → `new URLSearchParams({ page: '2' })`; `url.searchParams.append('tag', 'a')`

**Covered by an open standard** (`standard`, 2)

- `index.HttpTraceContext` → `propagation.inject(context.active(), headers, setter)` / `propagation.extract(context.active(), headers, getter)`
- `index.ProblemDetails` → `Response.json({ type: 'https://errors.example.com/not-found', title: 'Not found', status: 404, detail }, { status: 404, headers: { 'content-type': 'application/problem+json' } })`

**The concept is gone; write this instead** (`not-needed`, 1)

- `index.HttpServerRespondable` → `switch (e.name) { case 'NotFound': return Response.json({ error: 'not_found' }, { status: 404 }) }`

**Not ours to ship; write or use this instead** (`out-of-scope`, 2)

- `index.Mime` → `mime.getType('report.pdf')` from `mime`
- `index.MultipartParser` → `parseMultipartStream(stream, { boundary })` from `@remix-run/multipart-parser`

**Done by a recipe over the framework you already picked** (`out-of-scope`, recipe (Q-P3-18), 6)

- `index.FindMyWay` → `new Hono()` / `fastify()`; standalone `findMyWay()`
- `index.HttpMiddleware` → `app.use(cors())`, `app.use(compress())`, `app.use(logger())` from `hono/*`; `@fastify/cors`, `@fastify/compress`
- `index.HttpRouter` → `const app = new Hono(); app.get('/users/:id', handler)`
- `index.HttpServer` → `serve({ fetch: app.fetch, port: 3000 })`; `await app.listen({ port: 3000 })`
- `index.HttpServerError` → `toResponse(r.error)` with an exhaustive `switch (e.name)`; `app.onError` for defects
- `index.HttpStaticServer` → `app.use('/assets/*', serveStatic({ root: './public' }))`

**Provided or proposed by better-effect, or still open** (3)

- `index.HttpClient` → Q-C22-01. Today: `const user = await use(decode(User)(await (await use(send(url))).json()))` with the 15-line app-owned `send` lifter over `deps.fetch` (recipe in `http/HttpClient`), wrapped as needed: `withSpan('getUser', retry(timeout(getUser(id), 5_000), { times: 3 }))` (`open`)
- `index.HttpClientError` → `type HttpFailure = NetworkError | HttpStatusError | BadBody | EmptyBodyError | ParseError` (`NamedError` classes) (`core`)
- `index.HttpEffect` → Q-C22-04. Today: `app.get('/users/:id', async (c) => { const r = await run(loadUser(c.req.param('id')), deps, { signal: c.req.raw.signal }); return r.kind === 'ok' ? c.json(r.value) : toResponse(r.error) })` (`open`)

## Use these instead

`effect/http`: `fetch`, Hono and four small npm packages, merged into one import and versioned as unstable.

- Nothing to install: `fetch`, `Request`, `Response`, `Headers`, `URL`, `URLSearchParams`, `FormData`, `AbortSignal`, `CompressionStream`
- [hono](https://www.npmjs.com/package/hono): server framework on Web standards (routing, middleware, cookies, static files, WebSocket helpers). Fits because: handlers are async functions that call `run`; framework behind the Hono recipe (`airlocks/hono.ts`); runs on every C-02 target.
- [fastify](https://www.npmjs.com/package/fastify): Node server framework with hooks, plugins and `inject`. Fits because: framework behind the Fastify recipe (`airlocks/fastify.ts`).
- [ky](https://www.npmjs.com/package/ky): `fetch` with retries, hooks and JSON shortcuts, if bare `fetch` plus `retry` is not enough. Fits because: promise-based, `signal`-aware, one `airlock` to lift.
- [undici](https://www.npmjs.com/package/undici): connection pools, proxies and mocks under Node's `fetch`. Fits because: configures the transport without changing call sites.
- [cookie](https://www.npmjs.com/package/cookie): `Cookie` / `Set-Cookie` parsing and serialization. Fits because: plain objects in and out.

## Notes and gaps

- **Open, Q-C22-01:** ship a `fetch` lifter with its failure classes (and where), or recipe only? See the `HttpClient` row. These files assume recipe only.
- **Open, Q-C22-02** (in `http/HttpClient`): circuit breaker for ops, a `@better-effect/schedule` primitive or a library pick; must match `persistence/CircuitBreaker` (C25).
- **Open, Q-C22-03** (in `http/HttpClient`): rate limiter for ops, a `@better-effect/sync`/`@better-effect/schedule` primitive or a library pick; must match `persistence/RateLimiter` (C25).
- **Open, Q-C22-04:** export surface of the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`). See the `HttpEffect` row. Every server-side snippet in this batch uses only `run`, `provide`, `settle` and the framework's own API, so none of them depends on the answer.
- Existing questions this batch leans on without re-asking: Q-C08-11 (schema encode direction; three `schemaJson`-style rows), Q-C08-02 (observe failure), Q-C08-01 (bare timeout error), Q-C11-09 (schema-backed `NamedError` across processes), Q-C12-02 (`withSpan` options).
- No new proposals. `http/Headers#redact` is `package` (accepted `redacted` / `reveal` in `@better-effect/config`, same as `http/UrlParams#redact`). One row is `new-in-be` only because it reuses an accepted proposal that is not yet in G2: `runMain` (the process-main recipe (`airlocks/main.ts`)) in `http/HttpServer#serveEffect`.
- Suggested docs pages (per the convention for areas without a `@better-effect/*` package): 'HTTP client: use fetch' (the lifter, typed failures, decode, retry with `Retry-After`, timeout, tracing, cookie jar, testing with a fake `fetch`) and 'HTTP server: bring a framework' (handler → `run`, failure → response, per-request deps with `provide`, validation at the edge, middleware that runs ops, graceful shutdown, testing with `app.request`). Each upstream module name appears as a heading or table row there, so nothing vanishes.
- Coherence with batch C21 (`effect/http-api`, converted in parallel): same stance, no `@better-effect/http*` package; frameworks through recipes; Standard Schema validators at the edge.
- Design principle the server half makes explicit: the request is never a dependency of an op. Handlers extract and validate; ops take values. That keeps ops callable from queues, CLIs and tests (QG-03).
