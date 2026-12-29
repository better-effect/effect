# Conversion bundle P04-site-pages (effect.website site shell (R6 ledger fixes 29 Nov))


---
<!-- file: web/data/partners.ts.md -->

# Adoption partners data → better-effect

Upstream page: data/partners.ts

What it teaches:
- Typed records for consultancies that help teams adopt the library: description, region, language, tier, stats, testimonials, services, training topics, differentiators, FAQs

Page disposition: platform-note → better-effect site page "Community and support", section "Adoption help (upstream: adoption partners directory and partner pages)"

Target: better-effect site page "Community and support", section "Adoption help (upstream: adoption partners directory and partner pages)". Reason: If a library needs a partner network to be adopted, the library is too hard (F-01, F-12); our answer is QG-01 and the migration tooling

## better-effect page outline

- Section "Adoption help (upstream: adoption partners directory and partner pages)" names the upstream feature and says in one line what better-effect does instead

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| partner directory (id, region, language, tier, services, training, FAQs) | not-needed | no partner programme; the docs, the 'Migrating from Effect' page and `@better-effect/cli` are the adoption path | QG-01, QG-03 |
| structured training and certification | not-needed | the Learning path sidebar group; target is a correct `Op` in ≤ 1 hour | QG-01, F-12 |
| implementation and migration consulting | tooling | `@better-effect/cli` (`upgrade`: Effect → be; `eject`: be → async + Result) | QG-04, CC-13 |
| commercial support | not-needed | GitHub issues and Discussions | F-09 |

## You already have this

Gone by design:

- partner directory (id, region, language, tier, services, training, FAQs) → no partner programme; the docs, the 'Migrating from Effect' page and `@better-effect/cli` are the adoption path (QG-01, QG-03)
- structured training and certification → the Learning path sidebar group; target is a correct `Op` in ≤ 1 hour (QG-01, F-12)
- commercial support → GitHub issues and Discussions (F-09)

Tooling:

- implementation and migration consulting → `@better-effect/cli` (`upgrade`: Effect → be; `eject`: be → async + Result) (QG-04, CC-13)

## Use these instead

A partner directory, with tiers. For a utility library, the docs are the consultancy.

- Nothing to install: the Learning path, 'Migrating from Effect', `@better-effect/cli`, and `eject`

---
<!-- file: web/pages/404.astro.md -->

# 404 page → better-effect

Upstream page: pages/404.astro

What it teaches:
- Tells the visitor the route does not exist and offers home and docs links, with a playful code snippet

Page disposition: keep (rewrite for better-effect)

Target: better-effect site page "Not found". Reason: Every static site needs a 404; ours can make the same joke with our own API

## better-effect page outline

- Heading 'Page not found', links: Home, Docs, Search
- A small `settle` joke: the route settled with `{ kind: 'failure' }`, not a defect
- Static `404.html` emitted by the generator; no server

Sketch (better-effect TypeScript, written for this mapping; example only, not guidance):

```ts reference
const outcome = await use(settle(findPage(location.pathname)));
// outcome.kind === 'failure' → you are here
```

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| NotFoundCodeSnippet (animated code) | core | static snippet using `settle(op)` → `{ kind }` | no client JS needed |
| Navigation / Footer / theme toggle | platform | generator layout components |  |
| BaseLayout title/description | platform | frontmatter `title`, `description` |  |

## You already have this

Recovering from a missing route needs a link, not a recovery combinator.

Platform built-ins:

- Navigation / Footer / theme toggle → generator layout components
- BaseLayout title/description → frontmatter `title`, `description`

---
<!-- file: web/pages/adoption-partners/ziverge.astro.md -->

# Adoption partner page (consultancy) → better-effect

Upstream page: pages/adoption-partners/ziverge.astro

What it teaches:
- Marketing page for one consultancy: services (implementation, team extension, training, support), track record, testimonials, training topics, contact

Page disposition: platform-note → better-effect site page "Community and support", section "Adoption help (upstream: adoption partners directory and partner pages)"

Target: better-effect site page "Community and support", section "Adoption help (upstream: adoption partners directory and partner pages)". Reason: Same as the partners data: no partner pages; the section links the migration guide and codemods

## better-effect page outline

- Section "Adoption help (upstream: adoption partners directory and partner pages)" names the upstream feature and says in one line what better-effect does instead

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| partner directory (id, region, language, tier, services, training, FAQs) | not-needed | no partner programme; the docs, the 'Migrating from Effect' page and `@better-effect/cli` are the adoption path | QG-01, QG-03 |
| structured training and certification | not-needed | the Learning path sidebar group; target is a correct `Op` in ≤ 1 hour | QG-01, F-12 |
| implementation and migration consulting | tooling | `@better-effect/cli` (`upgrade`: Effect → be; `eject`: be → async + Result) | QG-04, CC-13 |
| commercial support | not-needed | GitHub issues and Discussions | F-09 |
| contact email copy button | platform | `navigator.clipboard.writeText(email)` (if we ever need one) |  |

## You already have this

Gone by design:

- partner directory (id, region, language, tier, services, training, FAQs) → no partner programme; the docs, the 'Migrating from Effect' page and `@better-effect/cli` are the adoption path (QG-01, QG-03)
- structured training and certification → the Learning path sidebar group; target is a correct `Op` in ≤ 1 hour (QG-01, F-12)
- commercial support → GitHub issues and Discussions (F-09)

Tooling:

- implementation and migration consulting → `@better-effect/cli` (`upgrade`: Effect → be; `eject`: be → async + Result) (QG-04, CC-13)

Platform built-ins:

- contact email copy button → `navigator.clipboard.writeText(email)` (if we ever need one)

## Use these instead

Fibers, scheduling and lifecycle management, taught in cohorts. Our syllabus is `async`, `await` and `AbortSignal`.

- Nothing to install: the migration guide and `@better-effect/cli`

---
<!-- file: web/pages/api/dprint/plugins/[plugin].ts.md -->

# dprint plugin proxy route → better-effect

Upstream page: pages/api/dprint/plugins/[plugin].ts

What it teaches:
- Proxies GET requests for dprint Wasm plugins to the dprint plugin registry, validating the plugin name with a regex schema and logging failures

Page disposition: platform-note → better-effect page "Tooling", section "Formatter plugins (upstream: site-hosted dprint plugin proxy)"

Target: better-effect page "Tooling", section "Formatter plugins (upstream: site-hosted dprint plugin proxy)". Reason: We host no tooling proxy; formatter plugins are pinned by URL in config and fetched from the formatter's own registry

## better-effect page outline

- Section shows the repo's `dprint.json` plugin URLs (or Prettier/Biome config) instead of a proxy; the upstream route is mapped below for readers converting similar proxies

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| HttpRouter.toWebHandler(layer) | out-of-scope | `app.get(path, opRoute((c) => op, { deps: async () => unwrap(await run(wired)), failures: { Tag: 400 } }))` with the Hono recipe (`airlocks/hono.ts`) | assumed helper name, Q-C21-01; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| Layer.provide / Layer.provideMerge (route wiring) | package | `const app = wire({ ... }, { onBuildFailure: 'keep' })` from `@better-effect/wire` | B-05, RT-04 |
| HttpServer.layerServices | not-needed | nothing: the framework already owns the server | DL-05 |
| process.on('SIGINT', () => dispose()) | platform | `process.once('SIGINT', () => deps[Symbol.asyncDispose]())`, or `runMain` from the process-main recipe (`airlocks/main.ts`) | CC-05 |
| export const prerender = false (request-time route) | tooling | a static build has no request-time routes; see the page's own replacement |  |
| Schema.Struct({ plugin: String.check(isPattern(/…\.wasm$/)) }) | package | `decode(z.object({ plugin: z.string().check(z.regex(/^[\w.-]+\.wasm$/)) }))(params)` | valibot-style, `@better-effect/schema` |
| HttpClient.filterStatusOk + mapRequest(prependUrl(base)) | platform | `const res = await fetch(new URL(name, base), { signal }); if (!res.ok) return fail(new UpstreamFailed({ status: res.status }))` |  |
| Effect.catchTag('SchemaError', → 400) | core | `recover(op, { ParseError: () => new Response('Invalid plugin name', { status: 400 }) })` |  |
| Effect.logError + HttpServerError.InternalError | standard | `deps.log.error(...)` then the recipe's `failures` map → 500 | CC-07, Q-C21-03 |
| HttpServerResponse.fromClientResponse | platform | `new Response(res.body, res)` |  |

## You already have this

Thin recipes:

- HttpRouter.toWebHandler(layer) → `app.get(path, opRoute((c) => op, { deps: async () => unwrap(await run(wired)), failures: { Tag: 400 } }))` with the Hono recipe (`airlocks/hono.ts`) (assumed helper name, Q-C21-01)

Gone by design:

- HttpServer.layerServices → nothing: the framework already owns the server (DL-05)

Platform built-ins:

- process.on('SIGINT', () => dispose()) → `process.once('SIGINT', () => deps[Symbol.asyncDispose]())`, or `runMain` from the process-main recipe (`airlocks/main.ts`) (CC-05)
- HttpClient.filterStatusOk + mapRequest(prependUrl(base)) → `const res = await fetch(new URL(name, base), { signal }); if (!res.ok) return fail(new UpstreamFailed({ status: res.status }))`
- HttpServerResponse.fromClientResponse → `new Response(res.body, res)`

Tooling:

- export const prerender = false (request-time route) → a static build has no request-time routes; see the page's own replacement

Open standards:

- Effect.logError + HttpServerError.InternalError → `deps.log.error(...)` then the recipe's `failures` map → 500 (CC-07, Q-C21-03)

## Use these instead

An HTTP router, a schema and an error channel to forward one GET. The formatter already knows where its plugins live.

- [dprint](https://www.npmjs.com/package/dprint) (MIT, 0.65.0): pluggable formatter; Wasm plugins pinned by URL in `dprint.json`. Plugins come from dprint's own registry; no site proxy required
- [prettier](https://www.npmjs.com/package/prettier) (MIT, 3.10.1): the default opinionated formatter. Zero config for most TypeScript repos
- [@biomejs/biome](https://www.npmjs.com/package/@biomejs/biome) (MIT OR Apache-2.0, 2.6.9): formatter and linter in one binary. Fast, single dependency

---
<!-- file: web/pages/api/motw-vote/[...path].ts.md -->

# Module of the Week vote API → better-effect

Upstream page: pages/api/motw-vote/[...path].ts

What it teaches:
- Server route for voting on the next featured module: vote store (D1 in production, in-memory in development), Turnstile bot check, per-client rate limit, module catalog

Page disposition: platform-note → better-effect site page "Community and support", section "Module of the Week (upstream series, vote and feed)"

Target: better-effect site page "Community and support", section "Module of the Week (upstream series, vote and feed)". Reason: No weekly series and no voting; topic suggestions go to GitHub Discussions (Ideas category, upvotes)

## better-effect page outline

- Section "Module of the Week (upstream series, vote and feed)" names the upstream feature and says in one line what better-effect does instead

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| HttpRouter.toWebHandler(layer) | out-of-scope | `app.get(path, opRoute((c) => op, { deps: async () => unwrap(await run(wired)), failures: { Tag: 400 } }))` with the Hono recipe (`airlocks/hono.ts`) | assumed helper name, Q-C21-01; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| Layer.provide / Layer.provideMerge (route wiring) | package | `const app = wire({ ... }, { onBuildFailure: 'keep' })` from `@better-effect/wire` | B-05, RT-04 |
| HttpServer.layerServices | not-needed | nothing: the framework already owns the server | DL-05 |
| process.on('SIGINT', () => dispose()) | platform | `process.once('SIGINT', () => deps[Symbol.asyncDispose]())`, or `runMain` from the process-main recipe (`airlocks/main.ts`) | CC-05 |
| export const prerender = false (request-time route) | tooling | a static build has no request-time routes; see the page's own replacement |  |
| Layer.unwrap(dev ? import('./dev') : Cloudflare.layer) | package | `wire({ votes: () => import.meta.env.DEV ? memoryVotes() : d1Votes(env.DB) })` | `@better-effect/wire` |
| D1Client.layer({ db: env.DB }) | out-of-scope | Drizzle D1 driver in deps (C36 convention) | recipe: airlocks/sql.ts (Q-P3-18 open: disposition word) |
| Turnstile guard | out-of-scope | Cloudflare Turnstile siteverify `fetch` inside the op, if ever needed |  |
| ClientRateLimit | open | rate limiter is Q-C22-03 (`RateLimitExceeded { key, retryAfterMs }`) |  |

## You already have this

Thin recipes:

- HttpRouter.toWebHandler(layer) → `app.get(path, opRoute((c) => op, { deps: async () => unwrap(await run(wired)), failures: { Tag: 400 } }))` with the Hono recipe (`airlocks/hono.ts`) (assumed helper name, Q-C21-01)
- D1Client.layer({ db: env.DB }) → Drizzle D1 driver in deps (C36 convention)

Gone by design:

- HttpServer.layerServices → nothing: the framework already owns the server (DL-05)

Platform built-ins:

- process.on('SIGINT', () => dispose()) → `process.once('SIGINT', () => deps[Symbol.asyncDispose]())`, or `runMain` from the process-main recipe (`airlocks/main.ts`) (CC-05)

Tooling:

- export const prerender = false (request-time route) → a static build has no request-time routes; see the page's own replacement

Not our product area:

- Turnstile guard → Cloudflare Turnstile siteverify `fetch` inside the op, if ever needed

## Use these instead

A database, a bot check and a rate limiter to pick next week's module. A Discussions thread sorts by upvotes.

- Hosted: GitHub Discussions on the better-effect repository (Q&A, Ideas, Show and tell categories; searchable and indexed, unlike chat, R2 F-09); Ideas posts with upvotes replace the vote

---
<!-- file: web/pages/api/playground/shorten.ts.md -->

# Playground link shortener (create) → better-effect

Upstream page: pages/api/playground/shorten.ts

What it teaches:
- POST endpoint that hashes playground code (sha256, 12 hex chars), stores it in a key-value store under a prefix, and returns the hash; rejects inputs over 128 KB

Page disposition: platform-note → better-effect site page "Playground and examples", section "Sharing code (upstream: playground link shortener)"

Target: better-effect site page "Playground and examples", section "Sharing code (upstream: playground link shortener)". Reason: No hosted playground (Q-P04-05 assumption), so nothing to shorten; the code is compressed into the URL hash with platform APIs

## better-effect page outline

- Section shows the upstream service and the platform spelling side by side; the op version is shown for readers who do need a store

Sketch (better-effect TypeScript, written for this mapping; example only, not guidance):

```ts reference
// Platform way: no server. CompressionStream + base64url into the hash.
export async function shareUrl(code: string): Promise<string> {
  const gz = new Blob([code]).stream().pipeThrough(new CompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(gz).arrayBuffer());
  return '#code=' + Buffer.from(bytes).toString('base64url'); // Uint8Array.toBase64 where available
}

// If you really want a store: an op with a KeyValueStore port in deps.
class ShortenFailed extends NamedError('ShortenFailed')<{ reason: 'TooLarge' | 'Unknown' }> {}
const shorten = (text: string) =>
  op<{ errors: ShortenFailed; deps: { store: KeyValueStore } }>('shorten')(async ({ deps, fail }) => {
    if (text.length > 128 * 1024) return fail(new ShortenFailed({ reason: 'TooLarge' }));
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    const hash = Buffer.from(digest).toString('hex').slice(0, 12);
    await deps.store.set('shorten/' + hash, text);
    return hash;
  });
```

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| HttpRouter.toWebHandler(layer) | out-of-scope | `app.get(path, opRoute((c) => op, { deps: async () => unwrap(await run(wired)), failures: { Tag: 400 } }))` with the Hono recipe (`airlocks/hono.ts`) | assumed helper name, Q-C21-01; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| Layer.provide / Layer.provideMerge (route wiring) | package | `const app = wire({ ... }, { onBuildFailure: 'keep' })` from `@better-effect/wire` | B-05, RT-04 |
| HttpServer.layerServices | not-needed | nothing: the framework already owns the server | DL-05 |
| process.on('SIGINT', () => dispose()) | platform | `process.once('SIGINT', () => deps[Symbol.asyncDispose]())`, or `runMain` from the process-main recipe (`airlocks/main.ts`) | CC-05 |
| export const prerender = false (request-time route) | tooling | a static build has no request-time routes; see the page's own replacement |  |
| HttpApiBuilder.group(ShortenApi, 'shorten', …) | out-of-scope | a Hono route with `opRoute`, or an oRPC procedure | Q-C21-01; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| Context.Service Shorten | core | an op with `deps: { store: KeyValueStore }` | CC-03 |
| KeyValueStore.prefix(kvs, 'shorten/') | package | key prefix in the op, KeyValueStore port in deps (C25 convention, Q-C25-01) |  |
| Crypto.createHash('sha256') | platform | `crypto.subtle.digest('SHA-256', bytes)` |  |
| ShortenError({ reason, method }) | core | `class ShortenFailed extends NamedError('ShortenFailed')<{ reason }>` |  |
| Effect.catchIf(non-ShortenError → Unknown) | core | `airlock({ classify: (cause) => new ShortenFailed({ reason: 'Unknown' }) })(...)` |  |

## You already have this

Thin recipes:

- HttpRouter.toWebHandler(layer) → `app.get(path, opRoute((c) => op, { deps: async () => unwrap(await run(wired)), failures: { Tag: 400 } }))` with the Hono recipe (`airlocks/hono.ts`) (assumed helper name, Q-C21-01)
- HttpApiBuilder.group(ShortenApi, 'shorten', …) → a Hono route with `opRoute`, or an oRPC procedure (Q-C21-01)

Gone by design:

- HttpServer.layerServices → nothing: the framework already owns the server (DL-05)

Platform built-ins:

- process.on('SIGINT', () => dispose()) → `process.once('SIGINT', () => deps[Symbol.asyncDispose]())`, or `runMain` from the process-main recipe (`airlocks/main.ts`) (CC-05)
- Crypto.createHash('sha256') → `crypto.subtle.digest('SHA-256', bytes)`

Tooling:

- export const prerender = false (request-time route) → a static build has no request-time routes; see the page's own replacement

## Use these instead

A key-value store, a hash function and an API schema, so a URL can be shorter. The URL could just hold the code.

- Nothing to install: `CompressionStream` + base64url in the URL hash (the TypeScript Playground does the same)

---
<!-- file: web/pages/api/playground/shorten/[hash].ts.md -->

# Playground link shortener (retrieve) → better-effect

Upstream page: pages/api/playground/shorten/[hash].ts

What it teaches:
- GET endpoint that returns stored playground code by hash, or nothing when absent

Page disposition: platform-note → better-effect site page "Playground and examples", section "Sharing code (upstream: playground link shortener)"

Target: better-effect site page "Playground and examples", section "Sharing code (upstream: playground link shortener)". Reason: Same as the create endpoint: the hash carries the code, so there is nothing to retrieve

## better-effect page outline

- Covered by the same section; reading is `new DecompressionStream('gzip')` over the hash bytes

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| handler(request) GET retrieve | platform | `location.hash` → base64url → `DecompressionStream('gzip')` |  |
| Option.fromNullishOr(stored) | platform | `stored ?? undefined` | Plain data: use the platform |
| prerender = false | not-needed | no route |  |

## You already have this

Platform built-ins:

- handler(request) GET retrieve → `location.hash` → base64url → `DecompressionStream('gzip')`
- Option.fromNullishOr(stored) → `stored ?? undefined` (Plain data: use the platform)

Gone by design:

- prerender = false → no route

## Use these instead

- Nothing to install: `DecompressionStream` over the URL hash

---
<!-- file: web/pages/api/search.ts.md -->

# Search API route → better-effect

Upstream page: pages/api/search.ts

What it teaches:
- A request-time search endpoint that queries a hosted vector store with secret keys and decodes the response with a schema

Page disposition: keep (rewrite for better-effect)

Target: better-effect site feature "Search" (static index, no API route). Reason: Search is needed; a docs site this size is served by a static index built after the build, with no server, secrets or vendor account

## better-effect page outline

- Static index built after the site build (Pagefind), covering guides, API pages and the Migration index
- Search box in the header; results grouped Guides / API / Migration
- Hosted DocSearch only if static search proves insufficient

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| HttpRouter.toWebHandler(layer) | out-of-scope | `app.get(path, opRoute((c) => op, { deps: async () => unwrap(await run(wired)), failures: { Tag: 400 } }))` with the Hono recipe (`airlocks/hono.ts`) | assumed helper name, Q-C21-01; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| Layer.provide / Layer.provideMerge (route wiring) | package | `const app = wire({ ... }, { onBuildFailure: 'keep' })` from `@better-effect/wire` | B-05, RT-04 |
| HttpServer.layerServices | not-needed | nothing: the framework already owns the server | DL-05 |
| process.on('SIGINT', () => dispose()) | platform | `process.once('SIGINT', () => deps[Symbol.asyncDispose]())`, or `runMain` from the process-main recipe (`airlocks/main.ts`) | CC-05 |
| export const prerender = false (request-time route) | tooling | a static build has no request-time routes; see the page's own replacement |  |
| Context.Service Search (Mixedbread client) | not-needed | no search service: the index is files |  |
| Config.Redacted('MXBAI_API_KEY') | package | if a server ever exists: `config(z.object({ MXBAI_API_KEY: z.string() }), envSource())` + `redacted`/`reveal` (`@better-effect/config`) | assumed names, CONVENTIONS |
| Schema.decodeUnknownEffect(StoreSearchResponse) | package | `decode(StoreSearchResponse)(json)` with a valibot `z.object(...)` schema (`@better-effect/schema`) | Q-P03-03 (applied in R-B: curried; user to confirm, H1 §6) |

## You already have this

Thin recipes:

- HttpRouter.toWebHandler(layer) → `app.get(path, opRoute((c) => op, { deps: async () => unwrap(await run(wired)), failures: { Tag: 400 } }))` with the Hono recipe (`airlocks/hono.ts`) (assumed helper name, Q-C21-01)

Gone by design:

- HttpServer.layerServices → nothing: the framework already owns the server (DL-05)
- Context.Service Search (Mixedbread client) → no search service: the index is files

Platform built-ins:

- process.on('SIGINT', () => dispose()) → `process.once('SIGINT', () => deps[Symbol.asyncDispose]())`, or `runMain` from the process-main recipe (`airlocks/main.ts`) (CC-05)

Tooling:

- export const prerender = false (request-time route) → a static build has no request-time routes; see the page's own replacement

## Use these instead

A vector database, two secrets and an HTTP router to search a docs site. Pagefind writes a folder.

- [pagefind](https://www.npmjs.com/package/pagefind) (MIT, 1.6.0): static search index built after the site build. No server route, no API key, no vector store: search is a folder of files
- [minisearch](https://www.npmjs.com/package/minisearch) (MIT, 7.2.0): small in-browser full-text index. Fallback when the index must be built from our own JSON (for example the API manifest)
- [@docsearch/js](https://www.npmjs.com/package/@docsearch/js) (MIT, 5.2.0): Algolia DocSearch UI (hosted crawler, free for open-source docs). Hosted option if static search is not good enough; no secrets in our code

---
<!-- file: web/pages/blog/[...slug].astro.md -->

# Blog post page → better-effect

Upstream page: pages/blog/[...slug].astro

What it teaches:
- Renders a post with authors, ToC, share links, last-updated date, series navigation for module posts, prev/next, and a community call to action

Page disposition: open (Q-P04-04)

Target: better-effect site page "Releases and notes" (post template), if a blog is run. Reason: Depends on the blog decision

## better-effect page outline

- If yes: post template = docs page template plus author and date; no series navigation, no share widgets

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| authors with avatars, share to X/LinkedIn, copy link | open | author + date only | Q-P04-04 |
| series navigation (Module of the Week) | not-needed | no series |  |
| cacheKey over neighbours | not-needed | small static site |  |
| Discord call to action | not-needed | link to GitHub Discussions | F-09 |

## You already have this

Gone by design:

- series navigation (Module of the Week) → no series
- cacheKey over neighbours → small static site
- Discord call to action → link to GitHub Discussions (F-09)

## Use these instead

- [starlight-blog](https://www.npmjs.com/package/starlight-blog) (MIT, 0.31.0): blog section inside a Starlight docs site. A blog without a second site, if Q-P04-04 says yes

## Open questions

- Q-P04-04 (user-owned): does better-effect run a blog (release notes plus design notes), or are GitHub Releases and CHANGELOG.md the only news channel? Assumed: no blog at launch; a 'Releases' page generated from the changesets changelog, and the GitHub releases Atom feed instead of our own RSS.

---
<!-- file: web/pages/blog/index.astro.md -->

# Blog index → better-effect

Upstream page: pages/blog/index.astro

What it teaches:
- Lists posts newest first with a featured post, tag filters with counts, and two scrolling rails for recurring series (weekly news, module of the week); links the RSS feed

Page disposition: open (Q-P04-04)

Target: better-effect site page "Releases and notes" (if a blog is run), else GitHub Releases. Reason: Whether to run a blog is user-owned; assumed no blog at launch

## better-effect page outline

- Assumed: a 'Releases' page generated from the changesets CHANGELOG, each entry linking the codemod for breaking changes (QG-06)
- If yes: a 'Notes' list of design notes (one per decision in D1) plus releases, without series rails

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| Struct.assign(post, { tags }) | platform | `{ ...post, tags }` | Plain data: use the platform |
| featured post / tag filter / counts | open | only if a blog exists | Q-P04-04 |
| this-week-in / module-of-the-week rails | not-needed | no recurring series |  |
| RSS link | open | GitHub releases Atom feed (assumed) |  |

## You already have this

Platform built-ins:

- Struct.assign(post, { tags }) → `{ ...post, tags }` (Plain data: use the platform)

Gone by design:

- this-week-in / module-of-the-week rails → no recurring series

## Use these instead

- [starlight-blog](https://www.npmjs.com/package/starlight-blog) (MIT, 0.31.0): blog section inside a Starlight docs site. A blog without a second site, if Q-P04-04 says yes
- [feed](https://www.npmjs.com/package/feed) (MIT, 6.0.0): RSS / Atom / JSON Feed writer. Generator-neutral, a plain function over our release list
- Hosted: GitHub Releases (with `/releases.atom`) as the default news channel

## Open questions

- Q-P04-04 (user-owned): does better-effect run a blog (release notes plus design notes), or are GitHub Releases and CHANGELOG.md the only news channel? Assumed: no blog at launch; a 'Releases' page generated from the changesets changelog, and the GitHub releases Atom feed instead of our own RSS.

---
<!-- file: web/pages/brand-assets.astro.md -->

# Brand assets and logo guidelines → better-effect

Upstream page: pages/brand-assets.astro

What it teaches:
- Offers logo downloads (combination mark, symbol) and usage rules: colours, no stretching, no shadows, no rotation, clear space, minimum size

Page disposition: open (Q-P04-01)

Target: better-effect site page "Brand" (only after the product name is chosen). Reason: A logo page presupposes a name, and the name is still open (G0 agenda item 2, R1 RISK-06); we must not ship anything resembling upstream branding (ST-46)

## better-effect page outline

- Until Q-P04-01: no page; README and site use a plain text wordmark
- After: a short page with SVG/PNG downloads and three rules (contrast, proportions, clear space)

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| Combination mark / logo symbol downloads | open | none until the name is chosen | Q-P04-01 |
| Ground rules (colour, stretch, shadow, rotation) | open | three rules on the future page |  |
| Clear space / minimum size | open | same |  |

## You already have this

Every upstream item on this page maps to something better-effect's own site keeps; nothing here is replaced by the platform.

## Open questions

- Q-P04-01 (user-owned): which neutral product name replaces the working name better-effect (G0 agenda item 2, R1 RISK-06)? Until it is chosen, should the site ship with a plain text wordmark and no logo or brand page (assumed), or should a logo be commissioned now under a placeholder name?

---
<!-- file: web/pages/community-hub.astro.md -->

# Community hub → better-effect

Upstream page: pages/community-hub.astro

What it teaches:
- Encourages talks and meetups (event form, speaker kit, talk ideas), embeds an events calendar, shows a photo gallery, and links chat, social and video channels plus the jobs board

Page disposition: platform-note → better-effect site page "Community and support", section "Community (upstream: community hub: meetups, speaker kit, events calendar, chat, social)"

Target: better-effect site page "Community and support", section "Community (upstream: community hub: meetups, speaker kit, events calendar, chat, social)". Reason: Community lives on GitHub Discussions, where answers are searchable (F-09 'knowledge trapped in Discord'); no events programme

## better-effect page outline

- Section "Community (upstream: community hub: meetups, speaker kit, events calendar, chat, social)" names the upstream feature and says in one line what better-effect does instead

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| Discord server | not-needed | GitHub Discussions on the better-effect repository (Q&A, Ideas, Show and tell categories; searchable and indexed, unlike chat, R2 F-09) | F-09 |
| X / YouTube channels | not-needed | release announcements on GitHub Releases |  |
| events calendar embed (Luma) and event submission form (Google Forms) | not-needed | Discussions category 'Show and tell' for talks and meetups |  |
| speaker kit and talk ideas | not-needed | the docs and the FAQ are the talk material |  |
| photo gallery | not-needed | none |  |

## You already have this

Gone by design:

- Discord server → GitHub Discussions on the better-effect repository (Q&A, Ideas, Show and tell categories; searchable and indexed, unlike chat, R2 F-09) (F-09)
- X / YouTube channels → release announcements on GitHub Releases
- events calendar embed (Luma) and event submission form (Google Forms) → Discussions category 'Show and tell' for talks and meetups
- speaker kit and talk ideas → the docs and the FAQ are the talk material
- photo gallery → none

## Use these instead

A community hub with a speaker kit and a gallery. A searchable Q&A board is the part people need.

- Hosted: GitHub Discussions on the better-effect repository (Q&A, Ideas, Show and tell categories; searchable and indexed, unlike chat, R2 F-09)
- Hosted: GitHub Releases for announcements

---
<!-- file: web/pages/docs/[...slug].astro.md -->

# Docs page route → better-effect

Upstream page: pages/docs/[...slug].astro

What it teaches:
- Renders every docs entry with a version-aware sidebar, mobile menu, table of contents (h2/h3) and prev/next links
- Links the same page across versions, and caches each page by a digest of its content and sidebar

Page disposition: keep (rewrite for better-effect)

Target: better-effect site template "Docs page". Reason: The docs shell is needed; with a docs theme (Q-P04-02) most of it is configuration rather than code

## better-effect page outline

- Layout: sidebar (from the Docs sidebar config), article, ToC for h2–h3, prev/next
- Header actions: 'Copy as Markdown' and 'Open .md' (the machine-readable twin, CC-12), 'Edit on GitHub'
- An `UpstreamNote` callout on migrated pages: the upstream concept name and the better-effect replacement side by side (user rule 'Show everything')
- All code blocks type-checked with Twoslash; snippets use valibot-style `v.`, curried `decode(schema)(input)`, `settle(op)` → `{ kind }`, `withSpan('loadUser', op)`
- Mermaid diagrams rendered at build time (ST-18)
- Version menu: see Q-P04-08
- URL scheme and redirects (upstream: legacy /docs/api/<version> redirects): `/docs/<page>` and `/api/<package>/<entry>`; redirects only when a published URL moves, as `_redirects` lines on the static host

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| getCollection('docs') / render(entry) | tooling | the generator's content collection (Astro) or file routing (VitePress) | Q-P04-02 |
| buildDocsSidebar / docsNeighbors | tooling | Starlight `sidebar` config + built-in prev/next |  |
| DOCS_VERSIONS / docsVersionLinks (v3/v4 switcher) | open | one 'latest' set until 1.0 (assumed) | Q-P04-08 |
| cacheKey / digest per page | tooling | not needed for a small static site; the generator's incremental build if it grows |  |
| TableOfContents (h2–h3) | tooling | built into the docs theme |  |
| prose-effect styles | not-needed | the theme's default typography |  |

## You already have this

Tooling:

- getCollection('docs') / render(entry) → the generator's content collection (Astro) or file routing (VitePress) (Q-P04-02)
- buildDocsSidebar / docsNeighbors → Starlight `sidebar` config + built-in prev/next
- cacheKey / digest per page → not needed for a small static site; the generator's incremental build if it grows
- TableOfContents (h2–h3) → built into the docs theme

Gone by design:

- prose-effect styles → the theme's default typography

## Use these instead

A hand-built docs shell with digest-keyed caching. A docs theme was already on npm.

- [@astrojs/starlight](https://www.npmjs.com/package/@astrojs/starlight) (MIT, 0.43.2): docs theme for Astro: sidebar, ToC, search, i18n. Gives the docs shell (sidebar, prev/next, ToC) as configuration instead of our own components
- [astro](https://www.npmjs.com/package/astro) (MIT, 7.4.13): static-first site generator with content collections. Pages and docs are files; no server needed for a docs site
- [vitepress](https://www.npmjs.com/package/vitepress) (MIT, 1.6.4): Vite-powered docs generator. Alternative generator; Markdown-first, very small config
- [twoslash](https://www.npmjs.com/package/twoslash) (MIT, 0.3.9): compiler-checked code samples with type hovers. Every docs snippet is type-checked at build; hovers show `Op<A, E, R>` (QG-05)
- [rehype-mermaid](https://www.npmjs.com/package/rehype-mermaid) (MIT, 3.0.0): renders Mermaid blocks at build time. Static SVG, no client script

## Open questions

- Q-P04-02 (user-owned): site generator for better-effect/website: Astro + Starlight (assumed: content collections, Starlight sidebar/search, starlight-typedoc, starlight-llms-txt), VitePress, or Fumadocs on Next.js?
- Q-P04-08 (user-owned): docs versioning: one 'latest' docs set until 1.0 and then one set per major (assumed), or a set per minor to match the per-minor `api-manifest.json` and `llms.txt` (G2 §7, CC-12)?

---
<!-- file: web/pages/docs/[version]/[...markdown].ts.md -->

# Docs pages as Markdown → better-effect

Upstream page: pages/docs/[version]/[...markdown].ts

What it teaches:
- Serves every docs page as plain Markdown by appending `.md` to its URL, prerendered at build time

Page disposition: keep (rewrite for better-effect)

Target: better-effect site feature "Machine-readable docs" (`.md` per page, `llms.txt`, `llms-full.txt`, `api-manifest.json`). Reason: CC-12 AI readiness and QG-07 need exactly this, versioned with the package (G2 §7 distribution)

## better-effect page outline

- `/docs/<page>.md` for every guide page and `/api/<package>/<entry>.md` for every API page
- `/llms.txt` index and `/llms-full.txt` concatenation, regenerated per release
- `/api-manifest.json` copied from the release artifact, plus the anti-hallucination table generated from it (CC-12)
- Content-Type `text/markdown; charset=utf-8`; all static

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| getStaticPaths over the docs collection | tooling | plugin-generated (`starlight-llms-txt` or `vitepress-plugin-llms`) | Q-P04-02 |
| docsPageToMarkdown({ title, body }) | tooling | plugin output; MDX components flattened to Markdown |  |
| new Response(md, { headers: { 'Content-Type': 'text/markdown' } }) | platform | a static `.md` file; the host sets the type from the extension |  |
| MARKDOWN_DOCS_VERSIONS | open | follows the docs versioning decision | Q-P04-08 |

## You already have this

Tooling:

- getStaticPaths over the docs collection → plugin-generated (`starlight-llms-txt` or `vitepress-plugin-llms`) (Q-P04-02)
- docsPageToMarkdown({ title, body }) → plugin output; MDX components flattened to Markdown

Platform built-ins:

- new Response(md, { headers: { 'Content-Type': 'text/markdown' } }) → a static `.md` file; the host sets the type from the extension

## Use these instead

A prerendered endpoint that returns files. Files were available.

- [starlight-llms-txt](https://www.npmjs.com/package/starlight-llms-txt) (MIT, 0.12.0): generates `llms.txt` / `llms-full.txt` from a Starlight site. CC-12 AI readiness without a hand-written endpoint
- [vitepress-plugin-llms](https://www.npmjs.com/package/vitepress-plugin-llms) (MIT, 1.15.0): generates `llms.txt` and per-page `.md` for VitePress. Same, if Q-P04-02 picks VitePress
- [typedoc-plugin-markdown](https://www.npmjs.com/package/typedoc-plugin-markdown) (MIT, 4.14.1): TypeDoc output as Markdown. Gives the `.md` twin of every API page for `llms.txt` (CC-12)

## Open questions

- Q-P04-08 (user-owned): docs versioning: one 'latest' docs set until 1.0 and then one set per major (assumed), or a set per minor to match the per-minor `api-manifest.json` and `llms.txt` (G2 §7, CC-12)?

---
<!-- file: web/pages/docs/[version]/api/[package]/[...module].astro.md -->

# API reference module page → better-effect

Upstream page: pages/docs/[version]/api/[package]/[...module].astro

What it teaches:
- Renders one module's declarations grouped by category, with stability badge, since-version, examples, source link, symbol cross-links and a ToC

Page disposition: keep (rewrite for better-effect)

Target: better-effect site page "API reference" (entry-point page). Reason: Same need; every declaration also shows its upstream counterpart when one exists (Migration index link)

## better-effect page outline

- Header: entry-point name, stability badge, since-version, source link
- Declarations: signature with named aliases in hovers (QG-05), TSDoc summary, Twoslash-checked example
- 'Replaces upstream' line under a declaration when the conversion ledger maps an upstream export to it
- ToC: categories → declarations

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| ApiReference.loadReflection / moduleView | tooling | TypeDoc reflection → page |  |
| ApiStabilityBadge | core | badge from `@stability` (CC-11) |  |
| ApiCodeExample | tooling | Twoslash-checked TSDoc `@example` blocks | examples are TS only |
| createReflectionSymbolResolver (`module:Foo` links) | tooling | TypeDoc `{@link}` resolution |  |
| splitComment (summary + sections) | tooling | TypeDoc comment rendering |  |

## You already have this

Tooling:

- ApiReference.loadReflection / moduleView → TypeDoc reflection → page
- ApiCodeExample → Twoslash-checked TSDoc `@example` blocks (examples are TS only)
- createReflectionSymbolResolver (`module:Foo` links) → TypeDoc `{@link}` resolution
- splitComment (summary + sections) → TypeDoc comment rendering

## Use these instead

A reflection loader, a symbol resolver and a comment splitter. TypeDoc ships all three.

- [typedoc](https://www.npmjs.com/package/typedoc) (Apache-2.0, 0.28.20): API docs from TypeScript sources and TSDoc. Reads the same `.d.ts` the compiler checks; `@stability` and `@since` tags come through as block tags
- [starlight-typedoc](https://www.npmjs.com/package/starlight-typedoc) (MIT, 0.23.3): renders TypeDoc output as Starlight pages. API reference pages live in the same sidebar and search as the guides
- [twoslash](https://www.npmjs.com/package/twoslash) (MIT, 0.3.9): compiler-checked code samples with type hovers. Every docs snippet is type-checked at build; hovers show `Op<A, E, R>` (QG-05)

---
<!-- file: web/pages/docs/[version]/api/[package]/index.astro.md -->

# API reference package page → better-effect

Upstream page: pages/docs/[version]/api/[package]/index.astro

What it teaches:
- Shows one package: name, version, description, npm and source links, module list grouped into stable and unstable sections, with a filter

Page disposition: keep (rewrite for better-effect)

Target: better-effect site page "API reference" (package page). Reason: Same need; our module unit is a per-function entry point (C-06) and stability comes from the enforced tag (CC-11)

## better-effect page outline

- Header: package, version, description, npm, JSR, source, SBOM link (ST-37)
- Entry points grouped by stability: stable, experimental (`@better-effect/labs-*` incubation, DL-06); a missing tag fails the release, so there is no 'untagged' group
- Install line and import line for the package

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| moduleSection: stable vs 'unstable/*' groups | core | stability from the `@stability` tag, enforced by CI | CC-11, F-08 |
| npm and GitHub source links | platform | same, plus JSR and SBOM | G2 §7 |
| mobile package / module switchers | tooling | docs theme navigation |  |
| cacheKey composition (package, version, symbol index digests) | not-needed | rebuild the reference on release; it is small |  |

## You already have this

Platform built-ins:

- npm and GitHub source links → same, plus JSR and SBOM (G2 §7)

Tooling:

- mobile package / module switchers → docs theme navigation

Gone by design:

- cacheKey composition (package, version, symbol index digests) → rebuild the reference on release; it is small

## Use these instead

An 'Unstable' section exists upstream because the tag could be forgotten. Ours fails the release instead.

- [typedoc](https://www.npmjs.com/package/typedoc) (Apache-2.0, 0.28.20): API docs from TypeScript sources and TSDoc. Reads the same `.d.ts` the compiler checks; `@stability` and `@since` tags come through as block tags
- [starlight-typedoc](https://www.npmjs.com/package/starlight-typedoc) (MIT, 0.23.3): renders TypeDoc output as Starlight pages. API reference pages live in the same sidebar and search as the guides
- [@microsoft/api-extractor](https://www.npmjs.com/package/@microsoft/api-extractor) (MIT, 7.60.2): API report and `.d.ts` rollup per package. The API surface diff gate (DL-06, QG-06) and the reference share one source

---
<!-- file: web/pages/docs/[version]/api/index.astro.md -->

# API reference index → better-effect

Upstream page: pages/docs/[version]/api/index.astro

What it teaches:
- Lists every package of a version in groups (Core, Platform, SQL, AI, …) with module counts and a client-side fuzzy filter

Page disposition: keep (rewrite for better-effect)

Target: better-effect site page "API reference" (index). Reason: Generated API reference is required (G2 §7 API manifest, CC-11 stability tags); grouping follows our packages, not upstream's

## better-effect page outline

- Groups by feature stage (G2 §4.1): Core (`@better-effect/core`); Composition and resilience (`@better-effect/wire`, `@better-effect/schedule`, `@better-effect/cache`, `@better-effect/test`); Observability and data (`@better-effect/opentelemetry`, `@better-effect/schema`, `@better-effect/config`); Breadth (`@better-effect/stream`, `@better-effect/sync`); Recipes (the `airlocks/` recipes (DL-05)); Tooling (`@better-effect/lint`, `@better-effect/cli`)
- Each card: package, one-line purpose, export count, stability, npm and JSR links
- Filter box over package names (static, no server)
- Link to the proposed 'Migration index' page: every upstream export → disposition and replacement, generated from the conversion ledgers

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| getCollection('apiReference') (TypeDoc-derived dataset) | tooling | TypeDoc JSON per package, rendered by `starlight-typedoc` or our own template |  |
| groupNames per version (effect, @effect/sql-*, @effect/ai-* …) | not-needed | stage groups above; product areas upstream groups as SQL/AI/Cluster are recipes or out-of-scope recipes | DL-05 |
| Map.groupBy / toSorted | platform | `Map.groupBy(pkgs, (p) => p.stage)` / `pkgs.toSorted(...)` | already platform upstream too |
| fuzzyMatch package filter (inline script) | platform | a 10-line `input` listener, or the site search (Pagefind) |  |
| resolveApiReferenceOpenGraph | tooling | build-time OG image per page | see og route |

## You already have this

Tooling:

- getCollection('apiReference') (TypeDoc-derived dataset) → TypeDoc JSON per package, rendered by `starlight-typedoc` or our own template
- resolveApiReferenceOpenGraph → build-time OG image per page (see og route)

Gone by design:

- groupNames per version (effect, @effect/sql-*, @effect/ai-* …) → stage groups above; product areas upstream groups as SQL/AI/Cluster are recipes or out-of-scope recipes (DL-05)

Platform built-ins:

- Map.groupBy / toSorted → `Map.groupBy(pkgs, (p) => p.stage)` / `pkgs.toSorted(...)` (already platform upstream too)
- fuzzyMatch package filter (inline script) → a 10-line `input` listener, or the site search (Pagefind)

## Use these instead

Upstream needs a package directory with thirteen groups. We have thirteen packages.

- [typedoc](https://www.npmjs.com/package/typedoc) (Apache-2.0, 0.28.20): API docs from TypeScript sources and TSDoc. Reads the same `.d.ts` the compiler checks; `@stability` and `@since` tags come through as block tags
- [@microsoft/api-extractor](https://www.npmjs.com/package/@microsoft/api-extractor) (MIT, 7.60.2): API report and `.d.ts` rollup per package. The API surface diff gate (DL-06, QG-06) and the reference share one source
- [starlight-typedoc](https://www.npmjs.com/package/starlight-typedoc) (MIT, 0.23.3): renders TypeDoc output as Starlight pages. API reference pages live in the same sidebar and search as the guides

---
<!-- file: web/pages/docs/api/v3/[...path].ts.md -->

# Legacy v3 API URL redirect → better-effect

Upstream page: pages/docs/api/v3/[...path].ts

What it teaches:
- Redirects old `/docs/api/v3/...` links to `/docs/v3/api/...` with a 308

Page disposition: merge into better-effect site template "Docs page", section "URL scheme and redirects (upstream: legacy /docs/api/<version> redirects)"

Target: better-effect site template "Docs page", section "URL scheme and redirects (upstream: legacy /docs/api/<version> redirects)". Reason: We have no legacy URLs; the section states the URL scheme and how a moved page is redirected on a static host

## better-effect page outline

- Section names the upstream redirect and shows the static-host `_redirects` line and the platform `Response.redirect` spelling

Sketch (better-effect TypeScript, written for this mapping; example only, not guidance):

```ts
// Only if a route ever moves and the site gains a server: platform Response, no framework
export const redirectApi = (url: URL): Response =>
  Response.redirect(new URL(url.pathname.replace(/^\/docs\/api\//, '/api/'), url), 308);
```

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| legacyApiRedirect('v3') | platform | `Response.redirect(url, 308)` or a `_redirects` line `/docs/api/* /api/:splat 308` | nothing to redirect today |
| prerender = false | not-needed | static redirects are host configuration |  |

## You already have this

Platform built-ins:

- legacyApiRedirect('v3') → `Response.redirect(url, 308)` or a `_redirects` line `/docs/api/* /api/:splat 308` (nothing to redirect today)

Gone by design:

- prerender = false → static redirects are host configuration

## Use these instead

A server route to move one path segment. The host's redirect file is one line.

- Nothing to install: `Response.redirect(url, 308)` (WHATWG Fetch) or the static host's redirect file

---
<!-- file: web/pages/docs/api/v4/[...path].ts.md -->

# Legacy v4 API URL redirect → better-effect

Upstream page: pages/docs/api/v4/[...path].ts

What it teaches:
- Same as the v3 redirect, for `/docs/api/v4/...`

Page disposition: merge into better-effect site template "Docs page", section "URL scheme and redirects (upstream: legacy /docs/api/<version> redirects)"

Target: better-effect site template "Docs page", section "URL scheme and redirects (upstream: legacy /docs/api/<version> redirects)". Reason: Same as v3: no legacy URLs to keep alive

## better-effect page outline

- Covered by the same section as the v3 redirect

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| legacyApiRedirect('v4') | platform | `Response.redirect(url, 308)` or one `_redirects` line |  |
| prerender = false | not-needed | host configuration |  |

## You already have this

Platform built-ins:

- legacyApiRedirect('v4') → `Response.redirect(url, 308)` or one `_redirects` line

Gone by design:

- prerender = false → host configuration

## Use these instead

- Nothing to install: the static host's redirect file

---
<!-- file: web/pages/effect-days.astro.md -->

# Conference page → better-effect

Upstream page: pages/effect-days.astro

What it teaches:
- Conference landing page: three-day programme (workshop, conference, community day), speakers, sponsors by tier, venue, ticket passes with checkout links, past editions, FAQ

Page disposition: platform-note → better-effect site page "Community and support", section "Events (upstream: Effect Days conference)"

Target: better-effect site page "Community and support", section "Events (upstream: Effect Days conference)". Reason: No conference; a utility library is learned from its docs

## better-effect page outline

- Section "Events (upstream: Effect Days conference)" names the upstream feature and says in one line what better-effect does instead

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| programme, speakers, sponsors | not-needed | none |  |
| ticket checkout links (payment links) | not-needed | nothing is sold |  |
| past editions with video playlists | not-needed | none |  |
| FAQ accordion (inline script) | platform | `<details><summary>` (no script) | if a FAQ is ever needed |

## You already have this

Gone by design:

- programme, speakers, sponsors → none
- ticket checkout links (payment links) → nothing is sold
- past editions with video playlists → none

Platform built-ins:

- FAQ accordion (inline script) → `<details><summary>` (no script) (if a FAQ is ever needed)

## Use these instead

Three days in Tuscany to learn an effect system. Ours aims for one hour at a desk (QG-01).

- Nothing to install: talks about better-effect, if any, are linked from Discussions 'Show and tell'

---
<!-- file: web/pages/effect-days/about-livorno.astro.md -->

# Conference city guide → better-effect

Upstream page: pages/effect-days/about-livorno.astro

What it teaches:
- Travel guide for the conference city: airports, local transport, practical tips, sights, activities, local food

Page disposition: platform-note → better-effect site page "Community and support", section "Events (upstream: Effect Days conference)"

Target: better-effect site page "Community and support", section "Events (upstream: Effect Days conference)". Reason: No conference, so no travel guide

## better-effect page outline

- Section "Events (upstream: Effect Days conference)" names the upstream feature and says in one line what better-effect does instead

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| airports, transport, sights, food | not-needed | none |  |
| map links | not-needed | none |  |

## You already have this

Gone by design:

- airports, transport, sights, food → none
- map links → none

## Use these instead

- Nothing to install: no event, no itinerary

---
<!-- file: web/pages/effect-days/code-of-conduct.astro.md -->

# Conference code of conduct → better-effect

Upstream page: pages/effect-days/code-of-conduct.astro

What it teaches:
- Event code of conduct: respect, inclusion, privacy and consent, venue rules, professionalism, how to report, consequences

Page disposition: merge into better-effect site page "Community and support", section "Code of conduct (upstream: Effect Days code of conduct)"

Target: better-effect site page "Community and support", section "Code of conduct (upstream: Effect Days code of conduct)" + repository CODE_OF_CONDUCT.md. Reason: We need a code of conduct for the repository and Discussions, not for an event; use the Contributor Covenant text with our own contact

## better-effect page outline

- Section links CODE_OF_CONDUCT.md (Contributor Covenant 2.1, CC BY 4.0 text) and names the reporting contact (operator per Q-P04-07)

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| event code of conduct clauses | standard | Contributor Covenant 2.1 in CODE_OF_CONDUCT.md | community standard, not an npm package |
| reporting by email / staff badges | open | a contact address of the operator | Q-P04-07 |

## You already have this

Open standards:

- event code of conduct clauses → Contributor Covenant 2.1 in CODE_OF_CONDUCT.md (community standard, not an npm package)

## Use these instead

- Hosted: Contributor Covenant 2.1 (contributor-covenant.org), added via GitHub's community-profile template

## Open questions

- Q-P04-07 (user-owned): which entity and contact address handle conduct reports (same operator question as the privacy page).

---
<!-- file: web/pages/effect-days/refund-policy.astro.md -->

# Conference ticket refund policy → better-effect

Upstream page: pages/effect-days/refund-policy.astro

What it teaches:
- Ticket refund terms: final sales, discretionary refunds, how to request, fees, timing, cancellation

Page disposition: platform-note → better-effect site page "Community and support", section "Events (upstream: Effect Days conference)"

Target: better-effect site page "Community and support", section "Events (upstream: Effect Days conference)". Reason: Nothing is sold, so nothing is refunded

## better-effect page outline

- Section "Events (upstream: Effect Days conference)" names the upstream feature and says in one line what better-effect does instead

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| refund eligibility, process, fees | not-needed | none: the library is free (licence per G1 C-08) |  |

## You already have this

Gone by design:

- refund eligibility, process, fees → none: the library is free (licence per G1 C-08)

## Use these instead

A refund policy. Our pricing model is `npm install`.

- Nothing to install: free software, no tickets

---
<!-- file: web/pages/effect-jobs.astro.md -->

# Jobs board → better-effect

Upstream page: pages/effect-jobs.astro

What it teaches:
- Community directory of open roles using the library (company, role, pay, type, location), a 'post a job' issue template, a disclaimer, and a wall of companies using it in production

Page disposition: platform-note → better-effect site page "Community and support", section "Jobs (upstream: jobs board)"

Target: better-effect site page "Community and support", section "Jobs (upstream: jobs board)". Reason: No jobs board: better-effect code is plain TypeScript, so any TypeScript role qualifies (F-12 hiring cost)

## better-effect page outline

- Section "Jobs (upstream: jobs board)" names the upstream feature and says in one line what better-effect does instead

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| job cards from effect-jobs.json | not-needed | none | F-12 |
| post-a-job GitHub issue template | not-needed | none |  |
| 'teams running it in production' logo wall | not-needed | ADOPTERS.md via pull request, once there are adopters |  |

## You already have this

Gone by design:

- job cards from effect-jobs.json → none (F-12)
- post-a-job GitHub issue template → none
- 'teams running it in production' logo wall → ADOPTERS.md via pull request, once there are adopters

## Use these instead

A job board for one library's engineers. Ours are called TypeScript developers.

- Nothing to install: any TypeScript job board

---
<!-- file: web/pages/index.astro.md -->

# Home (landing page) → better-effect

Upstream page: pages/index.astro

What it teaches:
- Positions the library in one line and sends visitors to the docs
- Stacks sections: hero, code examples, testimonials, problem statement, mental model, AI coding, a weekly-module teaser, quotes, FAQ, call to action

Page disposition: keep (rewrite for better-effect)

Target: better-effect site page "Home". Reason: A landing page is needed; the pitch changes from 'a new way to write TypeScript' to 'the same guarantees with the async/await you already write' (G1 §1.1, R2 F-01, F-02, F-04, F-13, F-17)

## better-effect page outline

- Hero: one sentence (typed errors, typed dependencies, cancellation and retries, written as plain `async` functions) and two buttons: Getting started, Why not a runtime (FAQ)
- Side by side: a plain `async` function and the same function as an `Op` (`op`, `use`, `fail`, `NamedError`, `run`); the diff is three lines (F-02)
- What you get, by package: `@better-effect/core`, `@better-effect/schedule` `retry`, `@better-effect/cache` `memo`/`batch`, `@better-effect/wire`, `@better-effect/opentelemetry` `withSpan`, `@better-effect/schema` `decode`, `@better-effect/test` `fakeClock` (G2 §5.1)
- What you don't need: no runtime, no generators, no `pipe`, no layers; breakpoints and stack traces are native (QG-02, DL-01)
- Adopt one function at a time; leave any time with `eject` (QG-03, QG-04)
- For AI coding agents: versioned `llms.txt` and API manifest (QG-07, CC-12)
- Proof section: published benchmarks and bundle size from CI, not adjectives (CC-14, QG-08, QG-09)
- Testimonials and quotes: omitted until there are real adopters; the first is the Zephyr pilot (R3)
- Footer: GitHub, GitHub Discussions, Releases, Privacy

Sketch (better-effect TypeScript, written for this mapping; example only, not guidance):

```ts reference
class NotFound extends NamedError('NotFound')<{ id: string }> {}

const getUser = (id: string) =>
  op<{ errors: NotFound; deps: { db: Db } }>('getUser')(async ({ deps, signal, fail }) => {
    const user = await deps.db.findUser(id, { signal });
    return user ?? fail(new NotFound({ id }));
  });

const result = await run(withSpan('getUser', getUser('42')), { db });
```

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| Hero section | core | hero with the `op` / `run` snippet above |  |
| Examples section | core | side-by-side plain async vs `Op` examples, each type-checked by Twoslash |  |
| Testimonials and Quotes sections | not-needed | omitted until real adopters exist; then an ADOPTERS.md-driven list | no borrowed praise |
| Problem statement / mental model sections | core | 'An Op is an async function that declares its errors and deps' with the `Op<A, E, R>` diagram | DL-01, DL-02 |
| Coding with AI section | standard | `llms.txt` + `api-manifest.json` per version, linked from the hero | CC-12 |
| Module of the Week teaser | not-needed | no weekly series; see the Community and support page | F-03 |
| FAQ section | core | three questions inline, then a link to the 'Why not a runtime (FAQ)' page |  |
| Call to action | core | Getting started + GitHub |  |
| themeable PageLayout (light/dark) | platform | `prefers-color-scheme` + the generator's theme toggle |  |

## You already have this

The upstream landing page needs ten sections to introduce a new way of writing TypeScript. Ours introduces a way of writing TypeScript.

Gone by design:

- Testimonials and Quotes sections → omitted until real adopters exist; then an ADOPTERS.md-driven list (no borrowed praise)
- Module of the Week teaser → no weekly series; see the Community and support page (F-03)

Open standards:

- Coding with AI section → `llms.txt` + `api-manifest.json` per version, linked from the hero (CC-12)

Platform built-ins:

- themeable PageLayout (light/dark) → `prefers-color-scheme` + the generator's theme toggle

## Open questions

- Q-P04-01 (user-owned): which neutral product name replaces the working name better-effect (G0 agenda item 2, R1 RISK-06)? Until it is chosen, should the site ship with a plain text wordmark and no logo or brand page (assumed), or should a logo be commissioned now under a placeholder name?

---
<!-- file: web/pages/merch.astro.md -->

# Merch store → better-effect

Upstream page: pages/merch.astro

What it teaches:
- Store page for branded clothing and accessories with image carousels and buy links to a print-on-demand service

Page disposition: platform-note → better-effect site page "Community and support", section "Merch (upstream: merch store)"

Target: better-effect site page "Community and support", section "Merch (upstream: merch store)". Reason: No merch; there is no brand yet (Q-P04-01)

## better-effect page outline

- Section "Merch (upstream: merch store)" names the upstream feature and says in one line what better-effect does instead

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| product carousels (inline script) | not-needed | none |  |
| print-on-demand buy links | not-needed | none |  |
| 'share your merch' social links | not-needed | none |  |

## You already have this

Gone by design:

- product carousels (inline script) → none
- print-on-demand buy links → none
- 'share your merch' social links → none

## Use these instead

A cap with an error-handling combinator embroidered on it. Our equivalent is a `throw`, which does not fit on a cap either.

- Nothing to install: a plain t-shirt; we leave the API names off it

---
<!-- file: web/pages/module-of-the-week/index.astro.md -->

# Module of the Week series page → better-effect

Upstream page: pages/module-of-the-week/index.astro

What it teaches:
- Series page: one post plus live walkthrough and video per lesser-known module, a vote for the next module, the series author's profile and talks, follow links (video, chat, blog, RSS)

Page disposition: platform-note → better-effect site page "Community and support", section "Module of the Week (upstream series, vote and feed)"

Target: better-effect site page "Community and support", section "Module of the Week (upstream series, vote and feed)". Reason: A series to discover lesser-known modules is a symptom of a large API (F-03); our surface is small by design (QG-01: ≤ 60 core exports), so every package page is the 'module of the week'

## better-effect page outline

- Section "Module of the Week (upstream series, vote and feed)" names the upstream feature and says in one line what better-effect does instead

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| module cards (post + video per module) | not-needed | API reference package pages and guide pages | F-03 |
| vote widget | not-needed | GitHub Discussions on the better-effect repository (Q&A, Ideas, Show and tell categories; searchable and indexed, unlike chat, R2 F-09) |  |
| series author profile and talks | not-needed | none |  |
| follow links (video, chat, blog, RSS) | not-needed | GitHub Releases feed |  |

## You already have this

Gone by design:

- module cards (post + video per module) → API reference package pages and guide pages (F-03)
- vote widget → GitHub Discussions on the better-effect repository (Q&A, Ideas, Show and tell categories; searchable and indexed, unlike chat, R2 F-09)
- series author profile and talks → none
- follow links (video, chat, blog, RSS) → GitHub Releases feed

## Use these instead

A weekly show to tour the corners of the API. If an API needs a tour guide, it has too many corners.

- Hosted: GitHub Discussions on the better-effect repository (Q&A, Ideas, Show and tell categories; searchable and indexed, unlike chat, R2 F-09)

---
<!-- file: web/pages/module-of-the-week/rss.xml.ts.md -->

# Module of the Week RSS feed → better-effect

Upstream page: pages/module-of-the-week/rss.xml.ts

What it teaches:
- RSS feed of the series posts plus the intro post

Page disposition: platform-note → better-effect site page "Community and support", section "Module of the Week (upstream series, vote and feed)"

Target: better-effect site page "Community and support", section "Module of the Week (upstream series, vote and feed)". Reason: No series, no feed

## better-effect page outline

- Section "Module of the Week (upstream series, vote and feed)" names the upstream feature and says in one line what better-effect does instead

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| rss({ items: series posts }) | not-needed | GitHub releases Atom feed for news |  |

## You already have this

Gone by design:

- rss({ items: series posts }) → GitHub releases Atom feed for news

## Use these instead

- Nothing to install: GitHub's `/releases.atom`

---
<!-- file: web/pages/module-of-the-week/vote-data.json.ts.md -->

# Module of the Week vote data → better-effect

Upstream page: pages/module-of-the-week/vote-data.json.ts

What it teaches:
- Prerendered JSON of votable modules, read by the vote server to validate votes

Page disposition: platform-note → better-effect site page "Community and support", section "Module of the Week (upstream series, vote and feed)"

Target: better-effect site page "Community and support", section "Module of the Week (upstream series, vote and feed)". Reason: No vote, no vote data

## better-effect page outline

- Section "Module of the Week (upstream series, vote and feed)" names the upstream feature and says in one line what better-effect does instead

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| Response.json(await getVoteData()) | not-needed | none (spelling would be the platform `Response.json(data)`) |  |

## You already have this

Gone by design:

- Response.json(await getVoteData()) → none (spelling would be the platform `Response.json(data)`)

## Use these instead

- Nothing to install: no data to publish

---
<!-- file: web/pages/myths.astro.md -->

# Myths about the library → better-effect

Upstream page: pages/myths.astro

What it teaches:
- Rebuts seven common objections: generator speed, a '500x slower' micro-benchmark, runtime overhead, learning curve, bundle size, comparison with RxJS, and 'it should be a language'
- Each claim gets a short answer and a stat or visual

Page disposition: new page "Why not a runtime (FAQ)"

Target: better-effect site page "Why not a runtime (FAQ)". Reason: The objections upstream rebuts are the ones better-effect is designed around (R2 F-01..F-17); our page answers them with design decisions and published measures, and states what we give up

## better-effect page outline

- Why is there no runtime or fiber scheduler? An `Op` is an async function run by the JS engine: native stacks, breakpoints and profilers (DL-01; F-04, F-05, F-15). Cost: cancellation is cooperative and there is no preemptive fairness (R1 RISK-02)
- Do I have to write generators? No: `await use(sub)`; errors and deps are declared, then checked (DL-02; F-02). Upstream's own answer to 'generators are slow' was 'they are as fast as async/await'; we just use async/await
- How slow is it? Target ≤ 10% over hand-written async/try on I/O-bound benchmarks, published and reproducible in CI (QG-09, CC-14); contrast with unreproduced headline figures (F-07)
- How big is it? Core ≤ 3 kB min+gz, zero runtime dependencies, runs from `.ts` sources (QG-08, C-04, C-09)
- How much is there to learn? ≤ 60 core exports, one verb per concept, no Scala vocabulary (QG-01, DL-04, CC-08; F-01, F-03, F-12)
- Isn't this just a Result library, or RxJS? A Result type gives typed errors; an `Op` also carries typed deps, a signal, an ambient clock, scoped resources and retries. Many-value streams are Web Streams plus `@better-effect/stream`, not observables (F-13)
- Shouldn't this be a language or a compiler plugin? No: stock `tsc`/`tsgo`, no fork, no required LSP plugin (C-01, CC-10; F-14)
- Declared errors feel like checked exceptions. Known risk (R1 RISK-01, F-16): quick-fix 'declare missing error/dep' and `recover` that removes handled tags
- What if the project dies? `eject` rewrites every `Op` to `async` + `Result` with no `@better-effect/*` import (QG-04, CC-13; F-11)
- Will the API churn? Core frozen at 1.0; every breaking change ships a codemod; API diff gate in CI (QG-06, DL-06, CC-11; F-08)
- Does it work with AI coding agents? Small, stable API plus `llms.txt` and an LLM eval suite as a release gate (QG-07, CC-12; F-10)
- What we give up, honestly: no cause tree (defects are native throws, DL-27), no fiber supervision, cooperative cancellation only

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| Myth: generators are slow | not-needed | no generators: `await use(sub)` inside `op(...)` | DL-02 |
| Myth: 500x slower (micro-benchmark) | core | published benchmark suite vs hand-written async (QG-09) | CC-14 |
| Myth: huge performance overhead | core | same: overhead target and CI proof; no interpreter to pay for (DL-01) |  |
| Myth: impossible to learn (starter function list) | core | the whole core list fits one screen: `op`, `use`, `fail`, `NamedError`, `run`, `airlock`, `recover`, `all`, `race`, `timeout`, `scope`, `settle`, `resource` | QG-01 |
| Myth: bundle size is huge | core | core ≤ 3 kB, `sideEffects: false`, per-function entry points | QG-08, C-06 |
| Myth: same as RxJS | standard | single-shot work is an `Op`; many values are `ReadableStream` / `AsyncIterable` + `@better-effect/stream` | G2 §3.2 |
| Myth: should be a language | not-needed | standard TypeScript only, no fork or plugin | C-01, F-14 |
| Starter modules list (Effect, Context, Layer, Option, Either, Array, Match) | platform | `Op` (core), a deps object, `wire`, `T \\| undefined`, `Result`, `Array.prototype`, `switch` on `name` | Plain data: use the platform |

## You already have this

Upstream's myths page explains why the costs are smaller than they look. Our FAQ explains why most of them are not there.

Gone by design:

- Myth: generators are slow → no generators: `await use(sub)` inside `op(...)` (DL-02)
- Myth: should be a language → standard TypeScript only, no fork or plugin (C-01, F-14)

Open standards:

- Myth: same as RxJS → single-shot work is an `Op`; many values are `ReadableStream` / `AsyncIterable` + `@better-effect/stream` (G2 §3.2)

Platform built-ins:

- Starter modules list (Effect, Context, Layer, Option, Either, Array, Match) → `Op` (core), a deps object, `wire`, `T \| undefined`, `Result`, `Array.prototype`, `switch` on `name` (Plain data: use the platform)

## Notes and gaps

- The page cites R2 theme IDs in a 'Sources' footer so the claims stay traceable; claims about upstream performance are stated as 'unverified' exactly as R2 F-07 records them, never as our measurement.

---
<!-- file: web/pages/og/[...slug].png.ts.md -->

# Open Graph image route → better-effect

Upstream page: pages/og/[...slug].png.ts

What it teaches:
- Renders social preview PNGs on request, with fonts provided as a layer

Page disposition: keep (rewrite for better-effect)

Target: better-effect site feature "Social preview images" (build-time). Reason: Share previews are worth having; they can be generated once at build from page titles

## better-effect page outline

- One PNG per page at build time from title + section; plain text wordmark until Q-P04-01 is decided

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| HttpRouter.toWebHandler(layer) | out-of-scope | `app.get(path, opRoute((c) => op, { deps: async () => unwrap(await run(wired)), failures: { Tag: 400 } }))` with the Hono recipe (`airlocks/hono.ts`) | assumed helper name, Q-C21-01; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| Layer.provide / Layer.provideMerge (route wiring) | package | `const app = wire({ ... }, { onBuildFailure: 'keep' })` from `@better-effect/wire` | B-05, RT-04 |
| HttpServer.layerServices | not-needed | nothing: the framework already owns the server | DL-05 |
| process.on('SIGINT', () => dispose()) | platform | `process.once('SIGINT', () => deps[Symbol.asyncDispose]())`, or `runMain` from the process-main recipe (`airlocks/main.ts`) | CC-05 |
| export const prerender = false (request-time route) | tooling | a static build has no request-time routes; see the page's own replacement |  |
| OpenGraphRoute.layer / OpenGraphFonts.layer | tooling | `astro-og-canvas` with a font file path |  |
| request-time PNG rendering | not-needed | static PNG per page |  |

## You already have this

Thin recipes:

- HttpRouter.toWebHandler(layer) → `app.get(path, opRoute((c) => op, { deps: async () => unwrap(await run(wired)), failures: { Tag: 400 } }))` with the Hono recipe (`airlocks/hono.ts`) (assumed helper name, Q-C21-01)

Gone by design:

- HttpServer.layerServices → nothing: the framework already owns the server (DL-05)
- request-time PNG rendering → static PNG per page

Platform built-ins:

- process.on('SIGINT', () => dispose()) → `process.once('SIGINT', () => deps[Symbol.asyncDispose]())`, or `runMain` from the process-main recipe (`airlocks/main.ts`) (CC-05)

Tooling:

- export const prerender = false (request-time route) → a static build has no request-time routes; see the page's own replacement
- OpenGraphRoute.layer / OpenGraphFonts.layer → `astro-og-canvas` with a font file path

## Use these instead

Rendering the same picture on every request so it can be cached. Rendering it once also works.

- [astro-og-canvas](https://www.npmjs.com/package/astro-og-canvas) (MIT, 0.13.3): build-time Open Graph PNGs from page frontmatter. Static images, no request-time renderer, no fonts service

## Open questions

- Q-P04-01 (user-owned): which neutral product name replaces the working name better-effect (G0 agenda item 2, R1 RISK-06)? Until it is chosen, should the site ship with a plain text wordmark and no logo or brand page (assumed), or should a logo be commissioned now under a placeholder name?

## Notes and gaps

- `satori` / `@vercel/og` were considered and excluded: MPL-2.0 is not on the permissive list (ST-44).

---
<!-- file: web/pages/play.astro.md -->

# Playground → better-effect

Upstream page: pages/play.astro

What it teaches:
- An in-browser editor that runs code with a live terminal, trace viewer, version toggle and shareable links, requiring cross-origin isolation headers

Page disposition: open (Q-P04-05)

Target: better-effect site page "Playground and examples". Reason: Whether to host a playground is a user-owned choice; zero dependencies and type stripping (C-04, C-09) make link-out sandboxes sufficient, which is the assumption

## better-effect page outline

- Assumed: a page of runnable examples, each with 'Open in StackBlitz' (Node + type stripping) and, for types-only demos, 'Open in TypeScript Playground'
- Sharing code (upstream: playground link shortener): the code travels in the URL hash; no shortener service
- Traces: run the example with the OpenTelemetry console exporter instead of a bespoke trace viewer

Sketch (better-effect TypeScript, written for this mapping; example only, not guidance):

```ts reference
import sdk from '@stackblitz/sdk';

export const openExample = (title: string, code: string) =>
  sdk.openProject(
    { title, template: 'node', files: { 'index.ts': code, 'package.json': pkgJson } },
    { openFile: 'index.ts' },
  );
```

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| CodeEditor with live terminal | open | StackBlitz project per example (assumed) | Q-P04-05 |
| trace viewer | standard | `withSpan('loadUser', op)` + OpenTelemetry console exporter in the example | CC-07 |
| version toggle | not-needed | the example's package.json pins the version |  |
| shareable links | platform | code in the URL hash (see shortener pages) |  |
| COEP / COOP headers | not-needed | no self-hosted WebContainer |  |

## You already have this

Open standards:

- trace viewer → `withSpan('loadUser', op)` + OpenTelemetry console exporter in the example (CC-07)

Gone by design:

- version toggle → the example's package.json pins the version
- COEP / COOP headers → no self-hosted WebContainer

Platform built-ins:

- shareable links → code in the URL hash (see shortener pages)

## Use these instead

A bespoke browser IDE with its own trace viewer. Two existing sandboxes and a console exporter were already free.

- [@stackblitz/sdk](https://www.npmjs.com/package/@stackblitz/sdk) (MIT, 1.11.1): opens or embeds a StackBlitz project from code. Runs real Node in the browser, so `.ts` sources run under type stripping as they do locally (C-09)
- [@codesandbox/sandpack-react](https://www.npmjs.com/package/@codesandbox/sandpack-react) (Apache-2.0, 2.20.0): embeddable in-page code runner. In-page examples without hosting our own runner
- [@shikijs/twoslash](https://www.npmjs.com/package/@shikijs/twoslash) (MIT, 4.6.0): Twoslash integration for the Shiki highlighter. Same, wired into the site's highlighter
- Hosted: TypeScript Playground (typescriptlang.org/play): types-only demos, code in the URL
- Hosted: StackBlitz: full Node examples

## Open questions

- Q-P04-05 (user-owned; numbers the unnumbered playground question in the P01 onboarding row): host an in-browser playground, or link out? Assumed: no hosted playground; every example gets an 'Open in StackBlitz' button (real Node, type stripping) and types-only demos link to the TypeScript Playground with the code in the URL hash.

---
<!-- file: web/pages/podcast/episodes/[slug].astro.md -->

# Podcast episode route → better-effect

Upstream page: pages/podcast/episodes/[slug].astro

What it teaches:
- Renders one episode page with player, chapters, transcript read from disk, and a link back to all episodes

Page disposition: platform-note → better-effect site page "Community and support", section "Podcast (upstream: Cause & Effect podcast)"

Target: better-effect site page "Community and support", section "Podcast (upstream: Cause & Effect podcast)". Reason: No podcast (Q-P04-06 assumption)

## better-effect page outline

- Section "Podcast (upstream: Cause & Effect podcast)" names the upstream feature and says in one line what better-effect does instead

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| episode player, chapters, transcript | not-needed | none | Q-P04-06 |
| fs.readFile(transcript) | platform | `await readFile(path, 'utf8')` from `node:fs/promises` (already platform upstream) |  |

## You already have this

Gone by design:

- episode player, chapters, transcript → none (Q-P04-06)

Platform built-ins:

- fs.readFile(transcript) → `await readFile(path, 'utf8')` from `node:fs/promises` (already platform upstream)

## Use these instead

- Nothing to install: no episodes

---
<!-- file: web/pages/podcast/index.astro.md -->

# Podcast index → better-effect

Upstream page: pages/podcast/index.astro

What it teaches:
- Podcast landing page: listen links (Apple, Spotify, YouTube, RSS) and a list of episodes about companies using the library

Page disposition: open (Q-P04-06)

Target: better-effect site page "Community and support", section "Podcast (upstream: Cause & Effect podcast)". Reason: Whether to run a podcast or video series is user-owned; assumed no

## better-effect page outline

- Assumed: one line in 'Community and support' saying there is no podcast; talks by users are linked from Discussions

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| listen-on links and episode list | open | none assumed | Q-P04-06 |
| episode cards | not-needed | none |  |

## You already have this

Gone by design:

- episode cards → none

## Use these instead

- Nothing to install: the docs, which are faster to search than audio

## Open questions

- Q-P04-06 (user-owned): does better-effect run a podcast or video series? Assumed: no; release notes and docs only. If yes, it is hosted on a podcast platform and listed on 'Community and support', not built into the site.

---
<!-- file: web/pages/podcast/rss.xml.ts.md -->

# Podcast RSS feed → better-effect

Upstream page: pages/podcast/rss.xml.ts

What it teaches:
- Podcast RSS with audio enclosures and iTunes duration tags

Page disposition: platform-note → better-effect site page "Community and support", section "Podcast (upstream: Cause & Effect podcast)"

Target: better-effect site page "Community and support", section "Podcast (upstream: Cause & Effect podcast)". Reason: No podcast

## better-effect page outline

- Section "Podcast (upstream: Cause & Effect podcast)" names the upstream feature and says in one line what better-effect does instead

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| rss({ enclosure, itunes:duration }) | not-needed | none | Q-P04-06 |

## You already have this

Gone by design:

- rss({ enclosure, itunes:duration }) → none (Q-P04-06)

## Use these instead

- Nothing to install: no feed

---
<!-- file: web/pages/privacy.astro.md -->

# Privacy policy → better-effect

Upstream page: pages/privacy.astro

What it teaches:
- States who operates the site, what analytics run (cookieless), what forms collect, local storage use, hosting, third-party embeds and contact

Page disposition: keep (rewrite for better-effect)

Target: better-effect site page "Privacy". Reason: Any public site needs one; ours can be shorter because it embeds nothing and (assumed) tracks nothing

## better-effect page outline

- Operator (Q-P04-07)
- Analytics: none (assumed)
- Local storage: theme preference only
- Hosting: the static host's request logs (Q-P04-03)
- Third parties: links only (GitHub, npm, JSR, StackBlitz); no embeds
- Contact and change log

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| PostHog cookieless analytics | open | none assumed; `@plausible-analytics/tracker` if analytics are wanted | Q-P04-07 |
| Google Forms for event submissions | not-needed | no forms; GitHub issues and Discussions |  |
| embeds (YouTube, Discord, Stripe, Luma, Printful) | not-needed | no embeds |  |
| hosting on Cloudflare | open | static host to choose | Q-P04-03 |

## You already have this

Gone by design:

- Google Forms for event submissions → no forms; GitHub issues and Discussions
- embeds (YouTube, Discord, Stripe, Luma, Printful) → no embeds

## Use these instead

- [@plausible-analytics/tracker](https://www.npmjs.com/package/@plausible-analytics/tracker) (MIT, 0.4.7): cookieless page-view analytics client. Only if Q-P04-07 decides to collect analytics at all

## Open questions

- Q-P04-07 (user-owned): which legal entity operates the site and is named in the privacy page, and does the site collect any analytics? Assumed: no analytics, no cookies, only the static host's request logs.
- Q-P04-03 (user-owned): where is the site hosted: Zephyr Cloud (dogfooding the company's own deploy), GitHub Pages, or Cloudflare Pages? Assumed: any static host; the site has no request-time routes.

---
<!-- file: web/pages/rss.xml.ts.md -->

# Blog RSS feed → better-effect

Upstream page: pages/rss.xml.ts

What it teaches:
- Generates an RSS feed of all posts, newest first, with authors

Page disposition: open (Q-P04-04)

Target: better-effect site feed "Releases" (GitHub releases Atom feed assumed). Reason: Depends on the blog decision; release news already has a feed on GitHub

## better-effect page outline

- Assumed: link GitHub's `/releases.atom`; if a blog is run, a generated feed of notes + releases

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| rss({ title, items, site }) | open | `feed` package or `@astrojs/rss`, if a blog exists | Q-P04-04 |
| sort by date | platform | `posts.toSorted((a, b) => b.date.getTime() - a.date.getTime())` |  |

## You already have this

Platform built-ins:

- sort by date → `posts.toSorted((a, b) => b.date.getTime() - a.date.getTime())`

## Use these instead

- [feed](https://www.npmjs.com/package/feed) (MIT, 6.0.0): RSS / Atom / JSON Feed writer. Generator-neutral, a plain function over our release list
- [@astrojs/rss](https://www.npmjs.com/package/@astrojs/rss) (MIT, 4.0.19): RSS feed endpoint for Astro. Only if a blog exists (Q-P04-04)
- Hosted: GitHub releases Atom feed

## Open questions

- Q-P04-04 (user-owned): does better-effect run a blog (release notes plus design notes), or are GitHub Releases and CHANGELOG.md the only news channel? Assumed: no blog at launch; a 'Releases' page generated from the changesets changelog, and the GitHub releases Atom feed instead of our own RSS.

---
<!-- file: web/pages/visuals/persisted-queue.astro.md -->

# Persisted queue visual → better-effect

Upstream page: pages/visuals/persisted-queue.astro

What it teaches:
- A standalone interactive animation of one shared, persisted queue connecting producers and consumers across processes (three image jobs from upload to thumbnail)

Page disposition: platform-note → better-effect page "Queues and Redis: bring a client library", section "Work across processes (upstream: PersistedQueue visual)"

Target: better-effect page "Queues and Redis: bring a client library", section "Work across processes (upstream: PersistedQueue visual)". Reason: Persisted queues are out of scope (C25): the queue is a library such as BullMQ or pg-boss, and each job body can be an op

## better-effect page outline

- Mermaid diagram: producers → queue (Redis or Postgres) → workers; each worker runs an op with the job's signal; failures retried by the queue's own policy or `@better-effect/schedule` `retry`

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| PersistedQueue (as illustrated) | out-of-scope | a queue library; the worker calls `const r = await run(op, deps, { signal })` per job | C25 |
| interactive demo component | not-needed | a Mermaid sequence diagram on the Queues page | ST-18 |

## You already have this

Not our product area:

- PersistedQueue (as illustrated) → a queue library; the worker calls `const r = await run(op, deps, { signal })` per job (C25)

Gone by design:

- interactive demo component → a Mermaid sequence diagram on the Queues page (ST-18)

## Use these instead

A persisted queue inside an effect system, with its own animation. The queue libraries had animations too: they are called dashboards.

- [bullmq](https://www.npmjs.com/package/bullmq) (MIT, 6.7.10): Redis-backed job queue. Plain async producers and workers; call `const r = await run(op, deps, { signal })` inside the processor
- [pg-boss](https://www.npmjs.com/package/pg-boss) (MIT, 12.40.0): Postgres-backed job queue. No extra infrastructure if Postgres is already there
- [graphile-worker](https://www.npmjs.com/package/graphile-worker) (MIT, 0.18.0): Postgres job queue with LISTEN/NOTIFY. Low latency, tasks are plain async functions

---
<!-- file: web/content/docs/onboarding-groups.json.md -->

# Docs onboarding groups → better-effect

Upstream page: content/docs/onboarding-groups.json

What it teaches:
- Defines the 'Start here', 'Learning path' and 'Core concepts' sidebar groups per version, listing the first pages a newcomer should read

Page disposition: keep (rewrite for better-effect)

Target: better-effect site config "Docs sidebar", groups "Start here" and "Learning path". Reason: A guided first hour is QG-01's measure (a correct `Op` in ≤ 1 hour); the groups point at our pages

## better-effect page outline

- Start here: Welcome; Why better-effect; Installation and imports
- Learning path (open by default): Writing ops; Errors; Running ops; Dependencies and wiring; Concurrency and cancellation
- No 'Core concepts' group of syntax pages (generators, pipelines, importing): those topics collapse into 'Writing ops' (F-02)

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| group 'Start here' (onboarding, why-effect, installation) | core | Welcome, Why better-effect, Installation and imports |  |
| group 'Learning path' (the-effect-type, creating-effects, two-error-types, basic-concurrency) | core | Writing ops, Errors, Running ops, Concurrency and cancellation |  |
| group 'Core concepts' (importing, running, using-generators, building-pipelines, devtools) | not-needed | folded into Writing ops / Running ops / Tooling; there are no generators or pipelines to learn | DL-02, CC-08 |
| isOpenByDefault | tooling | `collapsed: false` in the sidebar config |  |

## You already have this

Three pages on syntax (generators, pipelines, imports) before the first concept. Ours has none: the syntax is `async`.

Gone by design:

- group 'Core concepts' (importing, running, using-generators, building-pipelines, devtools) → folded into Writing ops / Running ops / Tooling; there are no generators or pipelines to learn (DL-02, CC-08)

Tooling:

- isOpenByDefault → `collapsed: false` in the sidebar config

---
<!-- file: web/content/docs/sidebar-config.json.md -->

# Docs sidebar section order → better-effect

Upstream page: content/docs/sidebar-config.json

What it teaches:
- Orders the top-level docs sections per version (getting started, errors, requirements, resources, observability, scheduling, state, caching, concurrency, stream, sink, testing, code style, data types, traits, behaviour, schema, AI, micro, platform, resources)

Page disposition: keep (rewrite for better-effect)

Target: better-effect site config "Docs sidebar", section order. Reason: The sidebar is needed; its sections become the target page names agreed in P01–P03 (CONVENTIONS.md)

## better-effect page outline

- Order: Start here; Learning path; Writing ops; Errors; Running ops; Dependencies and wiring; Concurrency and cancellation; Resources and cleanup; Retry and repeat; Batching and caching; Configuration; Validation with Standard Schema; Observability with OpenTelemetry; Streams; Coordination primitives; Testing; Plain data: use the platform; Files, paths and terminals: use the runtime; Recipes (AI, CLI, queues, data formats…); Tooling; Migrating from Effect
- Upstream section → our page: getting-started → Installation and imports / Writing ops / Running ops; error-management → Errors (+ Retry and repeat); requirements-management → Dependencies and wiring; resource-management → Resources and cleanup; observability → Observability with OpenTelemetry; scheduling → Retry and repeat; state-management → Coordination primitives; caching → Batching and caching; concurrency → Concurrency and cancellation; stream + sink → Streams; testing → Testing; code-style → Writing ops / Guidelines; data-types + trait + behaviour → Plain data: use the platform; schema → Validation with Standard Schema; platform → Files, paths and terminals: use the runtime; ai → AI recipe pages (C01/C02); micro → not-needed (the core is the small variant, G1 §1.1); additional-resources → Community and support

Sketch (better-effect TypeScript, written for this mapping; example only, not guidance):

```ts
export const sidebar = [
  { label: 'Start here', items: ['welcome', 'why-better-effect', 'installation-and-imports'] },
  { label: 'Learning path', items: ['writing-ops', 'errors', 'running-ops', 'dependencies-and-wiring', 'concurrency-and-cancellation'] },
  { label: 'Guides', autogenerate: { directory: 'guides' } },
] as const;
```

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| section 'micro' | not-needed | no small variant: `@better-effect/core` is ≤ 3 kB already | G1 §1.1 |
| sections 'stream' and 'sink' | package | one 'Streams' section (`@better-effect/stream`) |  |
| sections 'data-types', 'trait', 'behaviour' | platform | one 'Plain data: use the platform' section | DL-03, DL-04 |
| section 'ai' | out-of-scope | Recipes group: AI pages (C01/C02 recipes, Q-C02-01) |  |
| per-version maps (v3, v4) | open | one map until 1.0 | Q-P04-08 |
| numeric order values | tooling | array order in the sidebar config |  |

## You already have this

Gone by design:

- section 'micro' → no small variant: `@better-effect/core` is ≤ 3 kB already (G1 §1.1)

Platform built-ins:

- sections 'data-types', 'trait', 'behaviour' → one 'Plain data: use the platform' section (DL-03, DL-04)

Not our product area:

- section 'ai' → Recipes group: AI pages (C01/C02 recipes, Q-C02-01)

Tooling:

- numeric order values → array order in the sidebar config

## Open questions

- Q-P04-08 (user-owned): docs versioning: one 'latest' docs set until 1.0 and then one set per major (assumed), or a set per minor to match the per-minor `api-manifest.json` and `llms.txt` (G2 §7, CC-12)?

---
<!-- file: web/content/effect-jobs-logos.json.md -->

# Adopter logos data → better-effect

Upstream page: content/effect-jobs-logos.json

What it teaches:
- Data for the logo wall of companies using the library in production: name, logo file, height, invert flag

Page disposition: platform-note → better-effect site page "Community and support", section "Adopters (upstream: 'teams running it in production' logo wall)"

Target: better-effect site page "Community and support", section "Adopters (upstream: 'teams running it in production' logo wall)". Reason: No logo wall until there are real adopters; then a plain ADOPTERS.md list added by pull request (first candidate: the Zephyr pilot, R3)

## better-effect page outline

- Section "Adopters (upstream: 'teams running it in production' logo wall)" names the upstream feature and says in one line what better-effect does instead

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| company logo records | not-needed | ADOPTERS.md, text only, added by the adopter |  |

## You already have this

Gone by design:

- company logo records → ADOPTERS.md, text only, added by the adopter

## Use these instead

- Nothing to install: ADOPTERS.md in the repository

---
<!-- file: web/content/effect-jobs.json.md -->

# Jobs board data → better-effect

Upstream page: content/effect-jobs.json

What it teaches:
- Data for the jobs board: one record per listing with date, company, role, location, type, link, logo and optional pay range

Page disposition: platform-note → better-effect site page "Community and support", section "Jobs (upstream: jobs board)"

Target: better-effect site page "Community and support", section "Jobs (upstream: jobs board)". Reason: Same as the jobs board page

## better-effect page outline

- Section "Jobs (upstream: jobs board)" names the upstream feature and says in one line what better-effect does instead

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| job listing records | not-needed | none | F-12 |

## You already have this

Gone by design:

- job listing records → none (F-12)

## Use these instead

- Nothing to install: no listings to keep

---
<!-- file: web/content/merch.json.md -->

# Merch store data → better-effect

Upstream page: content/merch.json

What it teaches:
- Product records: name, price, images, buy and info links

Page disposition: platform-note → better-effect site page "Community and support", section "Merch (upstream: merch store)"

Target: better-effect site page "Community and support", section "Merch (upstream: merch store)". Reason: Same as the merch page

## better-effect page outline

- Section "Merch (upstream: merch store)" names the upstream feature and says in one line what better-effect does instead

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| product records | not-needed | none |  |

## You already have this

Gone by design:

- product records → none

## Use these instead

- Nothing to install: no products

---
<!-- file: web/content/podcasts/1/content.mdx.md -->

# Podcast episode 1 → better-effect

Upstream page: content/podcasts/1/content.mdx

What it teaches:
- Episode 1 (2024-11): an interview about incremental adoption in a large, polyglot codebase.

Page disposition: platform-note → better-effect site page "Community and support", section "Podcast (upstream: Cause & Effect podcast)"

Target: better-effect site page "Community and support", section "Podcast (upstream: Cause & Effect podcast)". Reason: No podcast (Q-P04-06 assumption); the episode is about upstream adopters and does not carry over in any outcome

## better-effect page outline

- Section "Podcast (upstream: Cause & Effect podcast)" names the upstream feature and says in one line what better-effect does instead

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| episode frontmatter (title, guest, chapters, duration, audio enclosure, platform links) | not-needed | no episode pages | Q-P04-06 |
| show notes linking upstream community channels | not-needed | the site links GitHub Discussions | F-09 |
| topic: incremental adoption in a large, polyglot codebase | core | where the topic lives in our docs: 'Why better-effect' (QG-03 incremental adoption) | pointer only, no summary |

## You already have this

Gone by design:

- episode frontmatter (title, guest, chapters, duration, audio enclosure, platform links) → no episode pages (Q-P04-06)
- show notes linking upstream community channels → the site links GitHub Discussions (F-09)

## Use these instead

An hour of audio per adopter story. We would rather the docs answer the question in a paragraph.

- Nothing to install: docs pages cover the topic; no audio to host

---
<!-- file: web/content/podcasts/10/content.mdx.md -->

# Podcast episode 10 → better-effect

Upstream page: content/podcasts/10/content.mdx

What it teaches:
- Episode 10 (2026-08): an interview about software engineering with AI coding agents.

Page disposition: platform-note → better-effect site page "Community and support", section "Podcast (upstream: Cause & Effect podcast)"

Target: better-effect site page "Community and support", section "Podcast (upstream: Cause & Effect podcast)". Reason: No podcast (Q-P04-06 assumption); the episode is about upstream adopters and does not carry over in any outcome

## better-effect page outline

- Section "Podcast (upstream: Cause & Effect podcast)" names the upstream feature and says in one line what better-effect does instead

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| episode frontmatter (title, guest, chapters, duration, audio enclosure, platform links) | not-needed | no episode pages | Q-P04-06 |
| show notes linking upstream community channels | not-needed | the site links GitHub Discussions | F-09 |
| topic: software engineering with AI coding agents | core | where the topic lives in our docs: 'Machine-readable docs' (CC-12, QG-07) | pointer only, no summary |

## You already have this

Gone by design:

- episode frontmatter (title, guest, chapters, duration, audio enclosure, platform links) → no episode pages (Q-P04-06)
- show notes linking upstream community channels → the site links GitHub Discussions (F-09)

## Use these instead

An hour of audio per adopter story. We would rather the docs answer the question in a paragraph.

- Nothing to install: docs pages cover the topic; no audio to host

---
<!-- file: web/content/podcasts/2/content.mdx.md -->

# Podcast episode 2 → better-effect

Upstream page: content/podcasts/2/content.mdx

What it teaches:
- Episode 2 (2025-03): an interview about infrastructure for AI-powered customer support.

Page disposition: platform-note → better-effect site page "Community and support", section "Podcast (upstream: Cause & Effect podcast)"

Target: better-effect site page "Community and support", section "Podcast (upstream: Cause & Effect podcast)". Reason: No podcast (Q-P04-06 assumption); the episode is about upstream adopters and does not carry over in any outcome

## better-effect page outline

- Section "Podcast (upstream: Cause & Effect podcast)" names the upstream feature and says in one line what better-effect does instead

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| episode frontmatter (title, guest, chapters, duration, audio enclosure, platform links) | not-needed | no episode pages | Q-P04-06 |
| show notes linking upstream community channels | not-needed | the site links GitHub Discussions | F-09 |
| topic: infrastructure for AI-powered customer support | core | where the topic lives in our docs: AI recipe pages (C01/C02, Q-C02-01) | pointer only, no summary |

## You already have this

Gone by design:

- episode frontmatter (title, guest, chapters, duration, audio enclosure, platform links) → no episode pages (Q-P04-06)
- show notes linking upstream community channels → the site links GitHub Discussions (F-09)

## Use these instead

An hour of audio per adopter story. We would rather the docs answer the question in a paragraph.

- Nothing to install: docs pages cover the topic; no audio to host

---
<!-- file: web/content/podcasts/3/content.mdx.md -->

# Podcast episode 3 → better-effect

Upstream page: content/podcasts/3/content.mdx

What it teaches:
- Episode 3 (2025-06): an interview about real-time voice AI orchestration, error handling and OpenTelemetry.

Page disposition: platform-note → better-effect site page "Community and support", section "Podcast (upstream: Cause & Effect podcast)"

Target: better-effect site page "Community and support", section "Podcast (upstream: Cause & Effect podcast)". Reason: No podcast (Q-P04-06 assumption); the episode is about upstream adopters and does not carry over in any outcome

## better-effect page outline

- Section "Podcast (upstream: Cause & Effect podcast)" names the upstream feature and says in one line what better-effect does instead

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| episode frontmatter (title, guest, chapters, duration, audio enclosure, platform links) | not-needed | no episode pages | Q-P04-06 |
| show notes linking upstream community channels | not-needed | the site links GitHub Discussions | F-09 |
| topic: real-time voice AI orchestration, error handling and OpenTelemetry | core | where the topic lives in our docs: 'Observability with OpenTelemetry' | pointer only, no summary |

## You already have this

Gone by design:

- episode frontmatter (title, guest, chapters, duration, audio enclosure, platform links) → no episode pages (Q-P04-06)
- show notes linking upstream community channels → the site links GitHub Discussions (F-09)

## Use these instead

An hour of audio per adopter story. We would rather the docs answer the question in a paragraph.

- Nothing to install: docs pages cover the topic; no audio to host

---
<!-- file: web/content/podcasts/4/content.mdx.md -->

# Podcast episode 4 → better-effect

Upstream page: content/podcasts/4/content.mdx

What it teaches:
- Episode 4 (2025-08): an interview about gradual adoption on a domains platform.

Page disposition: platform-note → better-effect site page "Community and support", section "Podcast (upstream: Cause & Effect podcast)"

Target: better-effect site page "Community and support", section "Podcast (upstream: Cause & Effect podcast)". Reason: No podcast (Q-P04-06 assumption); the episode is about upstream adopters and does not carry over in any outcome

## better-effect page outline

- Section "Podcast (upstream: Cause & Effect podcast)" names the upstream feature and says in one line what better-effect does instead

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| episode frontmatter (title, guest, chapters, duration, audio enclosure, platform links) | not-needed | no episode pages | Q-P04-06 |
| show notes linking upstream community channels | not-needed | the site links GitHub Discussions | F-09 |
| topic: gradual adoption on a domains platform | core | where the topic lives in our docs: 'Why better-effect' (QG-03) | pointer only, no summary |

## You already have this

Gone by design:

- episode frontmatter (title, guest, chapters, duration, audio enclosure, platform links) → no episode pages (Q-P04-06)
- show notes linking upstream community channels → the site links GitHub Discussions (F-09)

## Use these instead

An hour of audio per adopter story. We would rather the docs answer the question in a paragraph.

- Nothing to install: docs pages cover the topic; no audio to host

---
<!-- file: web/content/podcasts/5/content.mdx.md -->

# Podcast episode 5 → better-effect

Upstream page: content/podcasts/5/content.mdx

What it teaches:
- Episode 5 (2025-09): an interview about event-driven systems, message schemas and versioning in fintech.

Page disposition: platform-note → better-effect site page "Community and support", section "Podcast (upstream: Cause & Effect podcast)"

Target: better-effect site page "Community and support", section "Podcast (upstream: Cause & Effect podcast)". Reason: No podcast (Q-P04-06 assumption); the episode is about upstream adopters and does not carry over in any outcome

## better-effect page outline

- Section "Podcast (upstream: Cause & Effect podcast)" names the upstream feature and says in one line what better-effect does instead

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| episode frontmatter (title, guest, chapters, duration, audio enclosure, platform links) | not-needed | no episode pages | Q-P04-06 |
| show notes linking upstream community channels | not-needed | the site links GitHub Discussions | F-09 |
| topic: event-driven systems, message schemas and versioning in fintech | core | where the topic lives in our docs: 'Validation with Standard Schema' and 'Queues and Redis: bring a client library' | pointer only, no summary |

## You already have this

Gone by design:

- episode frontmatter (title, guest, chapters, duration, audio enclosure, platform links) → no episode pages (Q-P04-06)
- show notes linking upstream community channels → the site links GitHub Discussions (F-09)

## Use these instead

An hour of audio per adopter story. We would rather the docs answer the question in a paragraph.

- Nothing to install: docs pages cover the topic; no audio to host

---
<!-- file: web/content/podcasts/6/content.mdx.md -->

# Podcast episode 6 → better-effect

Upstream page: content/podcasts/6/content.mdx

What it teaches:
- Episode 6 (2025-11): an interview about the TypeScript stack of an AI routing platform; generators, pipe and result types.

Page disposition: platform-note → better-effect site page "Community and support", section "Podcast (upstream: Cause & Effect podcast)"

Target: better-effect site page "Community and support", section "Podcast (upstream: Cause & Effect podcast)". Reason: No podcast (Q-P04-06 assumption); the episode is about upstream adopters and does not carry over in any outcome

## better-effect page outline

- Section "Podcast (upstream: Cause & Effect podcast)" names the upstream feature and says in one line what better-effect does instead

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| episode frontmatter (title, guest, chapters, duration, audio enclosure, platform links) | not-needed | no episode pages | Q-P04-06 |
| show notes linking upstream community channels | not-needed | the site links GitHub Discussions | F-09 |
| topic: the TypeScript stack of an AI routing platform; generators, pipe and result types | core | where the topic lives in our docs: 'Writing ops' (DL-02) and 'Errors' | pointer only, no summary |

## You already have this

Gone by design:

- episode frontmatter (title, guest, chapters, duration, audio enclosure, platform links) → no episode pages (Q-P04-06)
- show notes linking upstream community channels → the site links GitHub Discussions (F-09)

## Use these instead

An hour of audio per adopter story. We would rather the docs answer the question in a paragraph.

- Nothing to install: docs pages cover the topic; no audio to host

---
<!-- file: web/content/podcasts/7/content.mdx.md -->

# Podcast episode 7 → better-effect

Upstream page: content/podcasts/7/content.mdx

What it teaches:
- Episode 7 (2025-12): an interview about composability in payroll and payment systems.

Page disposition: platform-note → better-effect site page "Community and support", section "Podcast (upstream: Cause & Effect podcast)"

Target: better-effect site page "Community and support", section "Podcast (upstream: Cause & Effect podcast)". Reason: No podcast (Q-P04-06 assumption); the episode is about upstream adopters and does not carry over in any outcome

## better-effect page outline

- Section "Podcast (upstream: Cause & Effect podcast)" names the upstream feature and says in one line what better-effect does instead

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| episode frontmatter (title, guest, chapters, duration, audio enclosure, platform links) | not-needed | no episode pages | Q-P04-06 |
| show notes linking upstream community channels | not-needed | the site links GitHub Discussions | F-09 |
| topic: composability in payroll and payment systems | core | where the topic lives in our docs: 'Dependencies and wiring' | pointer only, no summary |

## You already have this

Gone by design:

- episode frontmatter (title, guest, chapters, duration, audio enclosure, platform links) → no episode pages (Q-P04-06)
- show notes linking upstream community channels → the site links GitHub Discussions (F-09)

## Use these instead

An hour of audio per adopter story. We would rather the docs answer the question in a paragraph.

- Nothing to install: docs pages cover the topic; no audio to host

---
<!-- file: web/content/podcasts/8/content.mdx.md -->

# Podcast episode 8 → better-effect

Upstream page: content/podcasts/8/content.mdx

What it teaches:
- Episode 8 (2026-06): an interview about migrating a large AI coding tool; services, layers and testing LLM workflows.

Page disposition: platform-note → better-effect site page "Community and support", section "Podcast (upstream: Cause & Effect podcast)"

Target: better-effect site page "Community and support", section "Podcast (upstream: Cause & Effect podcast)". Reason: No podcast (Q-P04-06 assumption); the episode is about upstream adopters and does not carry over in any outcome

## better-effect page outline

- Section "Podcast (upstream: Cause & Effect podcast)" names the upstream feature and says in one line what better-effect does instead

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| episode frontmatter (title, guest, chapters, duration, audio enclosure, platform links) | not-needed | no episode pages | Q-P04-06 |
| show notes linking upstream community channels | not-needed | the site links GitHub Discussions | F-09 |
| topic: migrating a large AI coding tool; services, layers and testing LLM workflows | core | where the topic lives in our docs: 'Dependencies and wiring' and 'Testing' | pointer only, no summary |

## You already have this

Gone by design:

- episode frontmatter (title, guest, chapters, duration, audio enclosure, platform links) → no episode pages (Q-P04-06)
- show notes linking upstream community channels → the site links GitHub Discussions (F-09)

## Use these instead

An hour of audio per adopter story. We would rather the docs answer the question in a paragraph.

- Nothing to install: docs pages cover the topic; no audio to host

---
<!-- file: web/content/podcasts/9/content.mdx.md -->

# Podcast episode 9 → better-effect

Upstream page: content/podcasts/9/content.mdx

What it teaches:
- Episode 9 (2026-07): an interview about a frontend framework built on Effect.

Page disposition: platform-note → better-effect site page "Community and support", section "Podcast (upstream: Cause & Effect podcast)"

Target: better-effect site page "Community and support", section "Podcast (upstream: Cause & Effect podcast)". Reason: No podcast (Q-P04-06 assumption); the episode is about upstream adopters and does not carry over in any outcome

## better-effect page outline

- Section "Podcast (upstream: Cause & Effect podcast)" names the upstream feature and says in one line what better-effect does instead

## Upstream APIs mentioned → better-effect

| Upstream API or feature | Disposition | better-effect equivalent | Note |
|---|---|---|---|
| episode frontmatter (title, guest, chapters, duration, audio enclosure, platform links) | not-needed | no episode pages | Q-P04-06 |
| show notes linking upstream community channels | not-needed | the site links GitHub Discussions | F-09 |
| topic: a frontend framework built on Effect | core | where the topic lives in our docs: the React recipe (open, Q-P3-16) (useOp) | pointer only, no summary |

## You already have this

Gone by design:

- episode frontmatter (title, guest, chapters, duration, audio enclosure, platform links) → no episode pages (Q-P04-06)
- show notes linking upstream community channels → the site links GitHub Discussions (F-09)

## Use these instead

An hour of audio per adopter story. We would rather the docs answer the question in a paragraph.

- Nothing to install: docs pages cover the topic; no audio to host
