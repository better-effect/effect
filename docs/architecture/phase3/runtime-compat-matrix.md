# Runtime compatibility matrix

Version 29 Nov 2026 (evening). Created from the arc42 review part 2 (`phase3/VOICE-DECISIONS-2026-11-29.md` §5.7, D1 DL-36, DL-37). This is the first desk-research pass. Every "?" cell becomes a real answer only when the conformance run in section 4 has been done on that target.

## 0. Rules this matrix serves

- **"Native" means native on every target** (DL-34, DL-36). Targets:
  - Node, Bun, Deno;
  - browsers;
  - Cloudflare Workers;
  - AWS Lambda and Lambda@Edge;
  - Akamai EdgeWorkers;
  - Fastly Compute.
- **Web APIs in core:** only those in the WinterTC (Ecma TC55) **Minimum Common Web API** (MCWA) (C-03). This becomes a G8 standard row with an ID, checked with the WinterTC test suite.
- **Language features** (such as `using`) are not web APIs. They depend on the engine version, and the published build handles them. The build is ES2022: `using` is downleveled to `try/finally`, and there is a `Symbol.asyncDispose` shim (DL-37).
- Where a target lacks something, the fallback order is native first (DL-34):
  1. the target's own equivalent;
  2. a small internal fallback in our code, only when it is needed for signal or cleanup semantics;
  3. a recipe that installs a proven, permissive, maintained shim (C-13).

  Every fallback is listed in section 3.

Legend:
- ✅ native;
- 🟡 present with a caveat;
- ❌ absent;
- ? not verified yet;
- ⬇ handled by our ES2022 build (downlevel).

## 1. What we rely on

| # | Feature | Kind | Used by | In MCWA? |
|---|---|---|---|---|
| F-01 | `Promise`, `async`/`await` | language (ES2017) | everything | n/a (language) |
| F-02 | `AbortController`, `AbortSignal` (+ `reason`, `throwIfAborted`) | web API | core: cancellation (QG-10.3) | yes (interfaces) |
| F-03 | `AbortSignal.any()` | web API (static method) | core: linking a child's signal to its parent and scope | **not named** in the index (interface only) |
| F-04 | `AbortSignal.timeout()` | web API (static method) | `timeout`, the `abandonAfter` timer | **not named** in the index |
| F-05 | `EventTarget`, `Event`, `DOMException` | web API | `AbortSignal` listeners, `AbortError` | yes |
| F-06 | `setTimeout` / `clearTimeout` | web API | `sleep`, `timeout`, `retry` delays, `abandonAfter` | yes |
| F-07 | `queueMicrotask` | web API | scope bookkeeping | yes |
| F-08 | `performance.now()` / `Date.now()` | web API / language | ambient `now()`, `liveOps` durations | yes (`performance`) |
| F-09 | `using` / `await using` | language (ES2026) | `resource`, leases, `require-using` | n/a, ⬇ |
| F-10 | `Symbol.dispose`, `Symbol.asyncDispose` | language (ES2026) | every disposable handle | n/a; shim |
| F-11 | `SuppressedError`, `DisposableStack` / `AsyncDisposableStack` | language (ES2026) | cleanup error keeping (QG-10.4) | n/a; fallback |
| F-12 | `Promise.withResolvers()` | language (ES2024) | replaces `deferred` (DL-34) | n/a |
| F-13 | `ReadableStream`, `WritableStream`, `TransformStream` | web API | `@better-effect/stream`, interface 6 | yes |
| F-14 | Async iteration of `ReadableStream` (`for await`) | web API | `stream` helpers | interface yes; async iteration not named |
| F-15 | `structuredClone` | web API | `config` and `test` (copying fakes) | yes |
| F-16 | `scheduler.yield()` | web API (Prioritized Task Scheduling) | `yieldNow()` fast path | **no** |
| F-17 | `AsyncLocalStorage` | Node API | **not used** (DL-39: the span travels on the op context) | no |
| F-18 | `fetch` | web API | recipes only (fetch airlock), never core | yes |

## 2. Matrix

| Feature | Node ≥ 24 | Bun | Deno 2 | Chrome / Edge | Firefox | Safari | CF Workers | Lambda (nodejs24.x) | Lambda@Edge | Akamai EdgeWorkers | Fastly Compute |
|---|---|---|---|---|---|---|---|---|---|---|---|
| F-01 Promise, async | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ (V8) | ✅ |
| F-02 AbortController / AbortSignal | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | **❌ not documented as a global** | ? (MCWA claimed) |
| F-03 `AbortSignal.any` | ✅ | ? | ✅ | ✅ | ✅ | ? | ✅ | ✅ | ✅ | ❌ | ? |
| F-04 `AbortSignal.timeout` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ | ? |
| F-05 EventTarget / Event / DOMException | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | **❌ not documented** | ? |
| F-06 setTimeout | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | **? (not documented; community adapters probe for it)** | ? |
| F-07 queueMicrotask | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ? | ? |
| F-08 time | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | 🟡 time advances only on I/O (side-channel defence) | ✅ | ✅ | **🟡 `Date.now()` does not advance during an event handler** | ? |
| F-09 `using` syntax | ✅ | ✅ | ✅ (since 2.3) | ✅ (134+) | ✅ (141+) | 🟡 Technology Preview 250 (Aug 2026); stable to verify | ✅ (tracks Chrome stable) | ✅ | ✅ | ? → ⬇ | ? → ⬇ |
| F-10 `Symbol.dispose` / `asyncDispose` | ✅ | ✅ | ✅ | ✅ | ✅ | 🟡 as F-09 | ✅ | ✅ | ✅ | ? → shim | ? → shim |
| F-11 `SuppressedError`, `DisposableStack` | ✅ | ? | ✅ | ✅ | ✅ | 🟡 as F-09 | ✅ | ✅ | ✅ | ? → fallback | ? → fallback |
| F-12 `Promise.withResolvers` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ? (V8 version unknown) | ? |
| F-13 Web Streams | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | 🟡 imported from the built-in module `streams`, not global | ✅ (documented) |
| F-14 async iteration of ReadableStream | ✅ | ✅ | ✅ | ✅ | ✅ | ? | ✅ | ✅ | ✅ | ? | ? |
| F-15 structuredClone | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ? | ? |
| F-16 `scheduler.yield` | ❌ | ❌ | ? | ✅ | ? | ❌ | 🟡 Workers has its own `scheduler.wait` | ❌ | ❌ | ❌ | ? |

Where the cells come from:
- **Lambda and Lambda@Edge:** both support `nodejs24.x` (Lambda@Edge since November 2025), so they inherit the Node column.
- **Cloudflare Workers:** the docs say the built-in objects of current Chrome stable are supported, and they list AbortController/AbortSignal, EventTarget and the timers.
- **Fastly Compute:** the docs say the runtime aims at JavaScript standards and the WinterTC Minimum Common Web APIs. The per-API cells stay "?" until the conformance run.
- **Akamai EdgeWorkers:**
  - The specification says it runs on V8 but does not provide the usual web-developer APIs that are outside the language. It names DOM, XMLHttpRequest and fetch as examples.
  - It removes `eval` / `new Function`, WebAssembly, SharedArrayBuffer and Atomics.
  - It stops time from advancing during an event handler.
  - Streams come from a `streams` built-in module, and outbound HTTP uses its own `httpRequest`.
- **`using`:**
  - Chrome 134, Firefox 141 and Node 24 run it natively.
  - Safari added it in Technology Preview 250 (August 2026); whether it is in Safari stable today is not verified. Our ES2022 build downlevels the syntax either way (DL-37).
- **MCWA index:**
  - It lists AbortController, AbortSignal, Event, EventTarget, DOMException, the three stream classes, TextEncoder/Decoder and URL as interfaces.
  - It lists `setTimeout`, `clearTimeout`, `queueMicrotask`, `structuredClone`, `performance`, `crypto`, `fetch` and `console` as globals.
  - It does not single out static methods such as `AbortSignal.any`.

## 3. Gaps and fallbacks

| Gap | Targets | Fallback | Where it lives | Cost |
|---|---|---|---|---|
| G-01 `AbortSignal.any` missing or unverified | Akamai, possibly Bun, Safari, Fastly | Internal `linkSignals(parent, own)`: about 20 lines (listeners plus `reason` forwarding), used only when `AbortSignal.any` is missing. Justified by DL-34 rule 3 (adds signal semantics) | `@better-effect/core` internal, not exported | < 150 B; test on every target |
| G-02 `AbortSignal.timeout` missing | Akamai, possibly Fastly | Internal: `setTimeout` plus a controller, aborting with a `DOMException` named `TimeoutError` | core internal | small |
| G-03 No AbortController, EventTarget or timers as globals | **Akamai EdgeWorkers** | The Akamai **inbound recipe** installs a shim before importing core. Candidates checked with `npm view` on 29 Nov: `abortcontroller-polyfill` 1.7.8, MIT, last change Dec 2024 (C-13 "maintained" is borderline); `event-target-polyfill` 0.0.4, MIT, last change Nov 2023 (not maintained, so it fails C-13). Alternatively, ship our own minimal shim in the recipe. **Open: Q-P3-26** | recipe, never core (C-03, C-04) | — |
| G-04 Time does not advance inside a handler | Akamai (`Date.now` frozen); Cloudflare Workers (advances only on I/O) | `now()` reports what the platform reports. `sleep()`, `timeout` and retry delays depend on real timers, so on Akamai they are **unsupported** until G-03 and the conformance run settle it. Their behaviour (a typed defect, or a documented no-op) is Q-P3-26 | docs + runtime check | — |
| G-05 `using` not parsed | engines older than the targets, Safari stable (to verify), Akamai and Fastly (unknown) | The ES2022 build downlevels to `try/finally` with a small helper (DL-37). Users who write `using` in their own code need their own build target; the agent guide says so | build | helper ~0.3 kB, shared |
| G-06 `Symbol.dispose` / `asyncDispose` missing | as G-05 | One-line shim: `Symbol.asyncDispose ??= Symbol.for('Symbol.asyncDispose')` (same for `dispose`), run once by core's entry | core entry (the only allowed side effect, documented; `sideEffects` lists that one file) | tiny |
| G-07 `SuppressedError` missing | as G-05 | Internal error class with the same `error` and `suppressed` fields; `instanceof SuppressedError` is used only when the global exists | core internal | small |
| G-08 `scheduler.yield` missing | most server runtimes, Safari | `yieldNow()` uses `scheduler.yield` when present, otherwise a macrotask (`setTimeout(0)`; `MessageChannel` where available) | core | small |
| G-09 Streams not global | Akamai | The Akamai recipe passes the `streams` module classes to `@better-effect/stream` (a constructor option), or `stream` is documented as unsupported there | recipe | — |
| G-10 No `fetch` | Akamai (has `httpRequest`) | The Akamai outbound airlock recipe wraps `httpRequest` instead of `fetch` (DL-05: a recipe, not a package) | recipe | — |
| G-11 Top-level await would break CommonJS `require()` of our ESM | Node ≥ 22.12 CommonJS users | No top-level await anywhere (DL-37). CI check bans it | build / CI | — |

## 4. How the matrix becomes checks (DL-12)

| Check | What | Tool |
|---|---|---|
| CK-01 | Core source uses only MCWA web APIs plus the allowed language features | Lint rule `core-mcwa-only` (our repo only): a list of allowed globals, generated from the MCWA index |
| CK-02 | The WinterTC test suite subset for the APIs in section 1, run on each target that has a local or CI runner (Node, Bun, Deno, Workers via `workerd`, browsers via Playwright, Fastly via Viceroy, Lambda via the Node 24 image) | CI matrix |
| CK-03 | Our conformance suite (the behaviour spec, QG-13) run on each target above | CI matrix |
| CK-04 | Akamai: no local runtime. The sandbox is run manually before each minor release until an automated path exists | Manual review, listed in the release checklist (Q-P3-26) |
| CK-05 | The published build has no top-level await, no `using` left in the output, and one side-effect file | publint-style package check + a grep check in CI |

## 5. Open questions

| ID | Question |
|---|---|
| Q-P3-26 | **Akamai EdgeWorkers is the weakest target.** Its docs list no AbortController, EventTarget or timers as globals, and time does not advance inside a handler. Options: (a) supported through a recipe that installs a shim, with `sleep`, `timeout` and retry delays documented as unsupported there; (b) a "limited" tier: ops, errors, deps, `settle` and airlocks work, while timers and cancellation do not; (c) out of scope for 1.0. Recommendation: **(b)**, stated in C-02 and checked by CK-04, decided after one sandbox run. |
| Q-P3-27 | Safari stable and `using`: our build downlevels it, but a user's own code that writes `using` needs its own build target. Should the agent guide and `cli init` set the user's TypeScript target from the runtime list they choose? |
| Q-P3-28 | Hono's per-runtime notes: the user named them as a reference. Which quirks (Workers `waitUntil`, Lambda streaming, Fastly backends) go into the inbound recipes, and which into this matrix? |

## Best practices and caveats (to discuss)

- BP-01 Desk research is not conformance. Source type: own analysis. Every edge cell marked "?" is a guess until CK-02 or CK-04 has run. Vendor docs describe intent ("designed to be compliant"), not test results.
- BP-02 Fall back inside core only where semantics are ours. Source type: own design rule (DL-34). Linking signals (G-01) and keeping suppressed errors (G-07) carry our guarantees, so they are internal fallbacks. Anything else (AbortController itself, streams) belongs to a recipe-installed shim, so core keeps zero dependencies (C-04).
- BP-03 Side effects at import. Source type: platform fact (bundlers and `sideEffects: false`). The `Symbol.dispose` shim (G-06) is a side effect. It must be the only one, listed in `package.json` `sideEffects`, or tree-shaking may drop it.
- BP-04 Time semantics differ on edge runtimes. Source type: platform documentation (Cloudflare and Akamai timer-precision rules). Tests that assert durations must use the fake clock (DL-08), never wall time, or they will pass on Node and fail on the edge.
