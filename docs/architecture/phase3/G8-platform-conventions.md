# G8 Platform conventions (QG-14)

Status: draft for review, 29 Nov 2026. Owner of decisions: the user (rows marked CHOICE-FOR-USER). Everything else is adopted per the QG-14 voice decision ("every adopted TAG rule gets an ID and a check; only real choices go to the user").

## 1. Introduction

- **Source:** W3C TAG, "Web Platform Design Principles", https://w3ctag.github.io/design-principles/ (Editor's Draft dated 24 November 2026, W3C Note track; published version at https://www.w3.org/TR/design-principles/).
- **Read:** 29 Nov 2026, the whole page (about 261 000 characters) in parts with WebFetch: offsets 0, 30 000, 60 000, 100 000 and 200 000, up to the end of §13 and the appendices (acknowledgements, conformance, index, references). Every numbered section from §1 to §13 is accounted for: it is a row in §2, merged into a row (named in Appendix A), or listed as not applicable with a reason (Appendix A).
- **Clean room:** the principles below are in our own words. No TAG text is copied beyond a few words of section titles. No Effect code or text is used.
- **Inputs:** `phase3/VOICE-DECISIONS-2026-11-29.md` (QG-14, meta-rule), `CONVENTIONS.md`, arc42 G1 (QG-14 row), G3 (CC-08 Naming), G6 (QS-34, QS-35), and the API specs `phase2/api/*.d.ts` and `*.md` (core, sync, wire, schedule, cache, stream, config, schema, otel, test, lint, codemod, adapter-*).
- **How to use (audit, QS-35):** walk the tables row by row. For each row: (1) is the status still right; (2) does the named check exist and run in the one pre-flight command; (3) does the "current compliance" cell still hold for the API specs. A row with no working check is a finding. A new public export is reviewed against every row whose check is `api-review`.
- **Check vocabulary:**
  - `compiler`: the TypeScript type check of our declarations or of the type tests.
  - `lint:api/<rule>`: a rule of the **CI API check**, which lints our own public declarations (`*.d.ts` after build). New rules are marked (new). Where a borrowed tool covers it, the tool is named: `@typescript-eslint/naming-convention` (MIT, 8.74.0), `cspell` (MIT, 10.6.0), `alex` (MIT, 11.0.1), `@microsoft/api-extractor` (MIT, 7.60.2), `publint` (MIT, 0.3.25); all verified with `npm view` on 29 Nov 2026.
  - `lint:<rule>`: a rule of `@better-effect/lint` that checks user code (names as in `lint.d.ts` or the voice decisions).
  - `test:<what>`: a unit, type or conformance test in our repo.
  - `api-review`: an item on the API-review checklist (a person or agent signs it per PR).
  - `manual review`: a periodic audit; no per-PR gate.
- **Status vocabulary:** adopted | adopted-with-deviation (the deviation is stated in the row) | not-adopted | CHOICE-FOR-USER.
- **Precedence:** QG-14 is mandatory, but how it ranks against higher goals in a collision is open as Q-P3-01 (G1). Rows that deviate name the goal that caused the deviation, so Q-P3-01 can be answered from them.

## 2. W3C TAG principles that apply to a JS/TS library API

Section numbers (§) are those of the TAG document. "Analog" means the TAG rule targets browsers and we apply its intent to a library.

| ID | § | Principle (our wording) | What it means for better-effect | Status | Check | Current compliance of API specs |
|---|---|---|---|---|---|---|
| PC-001 | 1.1 | When interests conflict, the people affected most come first; theoretical purity comes last. | Order: end users of apps built with better-effect, then developers and their agents (QG-00), then us as maintainers (QG-13), then elegance. QG-10 Correctness is the floor for all of them. | adopted | manual review | ok |
| PC-002 | 1.2 | Merely using the thing must be safe by default. | Analog: nothing sensitive leaves the process by default. Secrets stay `Redacted` in logs and JSON; an error's `cause` is not serialised (D-24); telemetry does not record inputs unless asked. | adopted-with-deviation (analog: "visiting a page" becomes "calling an API with defaults") | lint:no-leaked-secret; lint:no-leaky-failure-body; test:`toJSON` of every failure class omits `cause` | ok (`Redacted.toJSON`, failure `toJSON`, `recordArguments` default `false`) |
| PC-003 | 1.7 | Add new capability carefully: check what already exists first. | Before a new export: is it in the platform (e.g. `structuredClone`, `AbortSignal.timeout`, `Array.fromAsync`) or already in our API? If yes, no new export, or a one-line reason in the exception list. | adopted | lint:no-platform-duplicate (user code); lint:api/no-platform-duplicate (new, our exports); api-review | violation: `collect` (stream.d.ts) overlaps `Array.fromAsync` without a recorded reason (V-34) |
| PC-004 | 1.8 | When changing or removing, compatibility comes first; measure usage before breaking. | Semver; deprecate before removal; an API report diff in CI shows every public change. | adopted | test:api-extractor report diff in CI | n/a (pre-1.0; no published API yet) |
| PC-005 | 1.9 | Do not copy known defects for the sake of consistency. | Familiarity with Effect (QG-03) never justifies reproducing a pattern flagged in the negative-feedback themes F-xx (generators, pipe chains, Scala words). | adopted | manual review (against F-xx list) | ok |
| PC-006 | 1.10 (and 1.5) | Use the least data needed; let people control their data. | Spans and logs record names and tags, not values: argument recording, input echo in issues and similar are opt-in options defaulting to `false`. | adopted | test:default span attributes of `traced` and adapters contain no input values | ok (`recordArguments`, `includeInput` default `false`) |
| PC-007 | 2.1 | Look for the simplest solution; easy common case, possible hard case. | The common case is one call with no options; advanced needs are options or a lower-level function, never mandatory ceremony (no-boilerplate goal, QG-00). | adopted | test:agent eval suite (QG-00, ≥ 95 %); api-review | ok |
| PC-008 | 2.2 | Offer high-level and low-level layers that join smoothly. | High-level helpers are built from public low-level parts, with no cliff between: `retry(op, { times, delay })` is sugar over a `Policy` function; `traced` over the OTel API. | adopted | api-review | ok |
| PC-009 | 2.4 | Be consistent; follow precedent unless the gain is large; weigh how common, how usable, how new. | Precedent order for us: the JS platform first, then TypeScript and React conventions, then the wider npm ecosystem. Inside our own API, the same concept has the same shape everywhere. A break needs a D1 entry. | adopted | api-review; lint:api/no-duplicate-concept (new: two exported types with the same members) | violation: `semaphore(capacity)` vs `channel({ capacity })` (V-15); `Clock` vs `TimeSource` (V-30) |
| PC-010 | 2.5 | When building on another spec, follow that spec's own guidance. | AbortSignal (abort reason in `signal.reason`), Explicit Resource Management (`using`, `SuppressedError` semantics), Standard Schema, OpenTelemetry semantic conventions, W3C Trace Context. | adopted | test:conformance per spec (abort reason propagates; `SuppressedError` chain order; Standard Schema result shape) | ok |
| PC-011 | 2.6 | Features should be detectable by code. | Detect platform features by presence (`typeof Uint8Array.fromBase64 === "function"`, `scheduler.yield`), never by runtime name or version strings. Our optional parts are separate entry points, so their presence is an import. | adopted | lint:api/no-runtime-sniffing (new, our source: bans `process.versions`, `navigator.userAgent` checks); test:feature-removed fallback | ok (schedule.md uses `scheduler.yield()` "where present") |
| PC-012 | 2.7 | Text formats are for humans: readable over compact; a local error stays local. | Our JSON outputs (failure `toJSON`, migration report, lint catalogue, `llms.txt`) use whole words as keys; one bad entry never invalidates the whole file. | adopted | manual review | ok |
| PC-013 | 2.13 | When the owning context is gone, fail fast or abort cleanly; do not wait for garbage collection. | Analog: work started on a closing scope, a disposed handle or a closed channel fails or returns at once; nothing relies on GC to stop. | adopted-with-deviation (analog: "document no longer fully active" becomes "scope or handle closing") | test:spawn on closing scope, `send` on closed channel, `lease` on disposed `lazy` | ok (S-sync-30, `send` resolves `false` after close) |
| PC-014 | 2.15 | Usability before compatibility with third-party tools. | We do not bend the API for one bundler or linter; we still pick the tool-friendly option when two are equally usable. | adopted | api-review | ok |
| PC-015 | 2.16 | Compose; subclass only when the child can stand in for the parent everywhere. | Interface extension only where substitutable (`Channel` = `Sender` & `Receiver`; failures extend `Error`); no deep class trees. | adopted | compiler (assignability type tests); api-review | ok |
| PC-016 | 5.1 | Use JavaScript's own idioms; do not design for other languages. | Iterables, `for await`, `using`, Promises, getters, string unions. No cross-language abstractions (no `Option`, no `Either`). | adopted | api-review; lint:api/banned-word | ok |
| PC-017 | 5.2 | Outside changes reach code only between tasks, never mid-run. | State a user can read on a handle (`size`, `closed`, `available`) changes only at an `await` point or by the user's own synchronous call, never during a synchronous stretch of user code. | adopted | test:state is unchanged across a synchronous block while other ops progress | ok |
| PC-018 | 5.3 | Do not make garbage collection observable. | No public behaviour depends on GC timing; cleanup is `using` / `await using`. Internal `WeakRef` use for memory only (S-cache-18) is allowed. | adopted | lint:api/no-gc-semantics (new, our source: `FinalizationRegistry` only in dev diagnostics) | ok |
| PC-019 | 6.1 | Options are plain input objects; stateful things are objects with identity; no static-only "fake classes". | An options object is read once at the call and never kept or mutated by us; handles (`channel`, `lazy`, `keyed`) carry state; no class exists only to hold static functions. | adopted | test:mutating an options object after the call has no effect; api-review | ok |
| PC-020 | 6.2, 6.4 | Getters act like data: no side effects, no throwing, cheap, the same object while nothing changed. | `size`, `closed`, `done`, `current` are side-effect free; `done` returns the same Promise on every read. Anything else is a method. | adopted | test:getter purity and identity for every handle getter | violation: `FakeClock.pending` returns an array from a getter (V-22) |
| PC-021 | 6.3 | Decide live vs snapshot; changing lists come from methods as snapshots. | Collections that change (`keys()`) are methods returning a fresh array; live scalars may be getters. | adopted | api-review | violation: `FakeClock.pending` (V-22) |
| PC-022 | 6.5 | Optional and primitive arguments go in an options object. | Positional only for the required subject(s) of the call; at most one positional primitive, and only when the function name says what it is (`timeout(op, ms)`, `take(source, count)`, `debounce(source, ms)`). Never a positional boolean. | adopted-with-deviation (one named primitive may stay positional, following `setTimeout` / `AbortSignal.timeout(ms)` precedent) | lint:api/no-positional-boolean (new); lint:api/no-optional-positional-primitive (new); api-review | violation: `drain(max?)` (V-13), `semaphore(capacity)` (V-15), `Kv.set(key, value, ttlMs?)` (V-14) |
| PC-023 | 6.6 | Make arguments optional where possible; booleans default to `false`; the options object itself is optional when all its members are. | Every boolean option is named so that `false` (absent) is the default. | adopted | lint:api/boolean-default-false (new: reads the `Default` text in the doc comment) | violation: `MemoOptions.shareInFlight` default `true` (V-16); `RunMainOptions.report` default `true` (V-17) |
| PC-024 | 6.7 | Name options so the default is obvious; avoid negated names. | No `no*`, `disable*`, `un*` option names; a two-way setting with no natural "off" is a string union. | adopted | lint:api/no-negative-option (new) | violation: `MapOpOptions.unordered` (V-18); `GateOptions.open` shares a word with `Gate.open()` (V-19) |
| PC-025 | 6.8 | Overload only when behaviour is the same (one vs many, with or without options); different behaviour gets a separate function. | `all(tuple)` / `all(iterable)` and `timeout(op, ms[, options])` are fine; an overload that changes the callback contract is not. | adopted | api-review | violation: `mapOp` has two callback contracts (V-33) |
| PC-026 | 6.9 | Classes should be constructible unless there is a reason. | Handles are plain objects from factory functions (tree-shaking, no `this` binding, QG-08); the only public classes are failure classes, and those have constructors. | adopted-with-deviation (no classes for handles; see CHOICE C1 for the factory names) | api-review | ok |
| PC-027 | 6.10 | Be synchronous when nothing waits. | Non-waiting reads and writes are synchronous (`trySend`, `peek`, `has`, `invalidate`); anything that may wait on I/O, a lock or time returns a Promise or an op. | adopted | api-review | ok (see caveat on `Keyed.clear` vs `Memoised.clear`) |
| PC-028 | 6.11 | Asynchronous results are Promises; callbacks only for synchronous hooks; no reliance on microtask order. | Ops run to Promises; `on*` callbacks are synchronous notifications; documented behaviour never depends on how many microtasks pass. | adopted | compiler (return types); api-review | ok |
| PC-029 | 6.12 | Cancel with `AbortSignal`, passed in the options object; abort is a request. | Every call that can wait accepts `signal` in its options (our rule PC-102). Our guarantee is stronger than the platform's: a scope returns only after children stopped (QG-10.3). | adopted | lint:api/signal-in-options (new); lint:forward-signal (user code); test:abort reaches children within one event-loop turn | violation: positional `signal` in 12 members (V-01 to V-08); `migrate` takes no signal (V-09); 4 callback types with the signal not last (V-10, V-11) |
| PC-030 | 6.13 | Use strings for enumerated values; a dictionary, not bit flags, for combinations. | String literal unions (`"wait" \| "drop" \| "slide"`); no TS `enum` (erasable syntax only); no numeric flags. | adopted | compiler (erasable-syntax-only); lint:api/no-enum (new) | ok |
| PC-031 | 6.14 | Asynchronous is the default; a synchronous twin is the exception and is marked in its name. | Our non-waiting twins use a `try` prefix (`trySend`, `tryReceive`, `tryAcquire`) and return at once with `false` / `undefined`; there is no blocking twin, so no `Sync` suffix. | adopted-with-deviation (`try` prefix instead of `Sync` suffix, because the twin does not block) | lint:api/sync-twin-naming (new) | ok |
| PC-032 | 6.15 | Bytes go out as `Uint8Array`. | Any binary output is `Uint8Array`, never `ArrayBuffer` or Node `Buffer`. | adopted | lint:api/bytes-are-uint8array (new) | n/a (no binary outputs in current specs) |
| PC-033 | 6.16 | A function that only causes an effect returns `undefined`. | Effects return `void`, except that a call whose effect may not happen returns `boolean` ("did it take effect") when the caller needs that to decide (`close`, `send`, `resolve`); never `this` for chaining. | adopted-with-deviation (boolean "took effect" results allowed) | api-review | ok |
| PC-034 | 6.17 | Reuse existing scheduling mechanisms. | Analog: yielding uses platform scheduling (`scheduler.yield()`, timers, `queueMicrotask`); no private scheduler or task queue. `yieldNow()` needs an exception-list reason (platform availability differs). | adopted-with-deviation (analog of HTML task sources) | lint:no-platform-duplicate | ok (`yieldNow` is not yet in the specs) |
| PC-035 | 7.1 | A one-time occurrence is a Promise. | "Finished" is a Promise (`Task.done`, `Receiver.done`); not a callback or an event. | adopted | api-review | ok |
| PC-036 | 7.3 | Notifications fire before the related Promise settles. | `onAttempt`, `onError` and similar run before the op or Promise they describe settles, so a caller awaiting the result sees all notifications. | adopted | test:callback order for `retry`, `repeat`, `fallback`, `wire` | ok (to be proven by the test) |
| PC-037 | 7.4, 7.10 | Do not invent listener machinery; use the platform's. | A single `on<Event>` callback in options is allowed. Several listeners use `EventTarget` or, for value streams with backpressure, an async iterable (`topic` subscriptions). No custom `addListener` / `removeListener`. | adopted-with-deviation (async iterables instead of `EventTarget` for value streams, because they carry backpressure and end with `for await`) | lint:api/no-listener-registry (new: bans `add*Listener`/`on(`/`off(` members) | ok |
| PC-038 | 7.6 | Name events in one pattern, present tense. | Callback options are `on` + a present-tense verb or a noun (`onAttempt`, `onError`, `onExit`); never past tense (`onAttempted`). | adopted | lint:api/callback-naming (new) | ok |
| PC-039 | 7.7 | Events announce; they do not cause or prevent. | The return value of an `on*` callback is ignored. A callback whose result decides something is named for what it produces (`exitCode`, `render`, `orElse`). | adopted | lint:api/on-callback-returns-void (new: `on*` types return `void` or `void \| PromiseLike<void>`) | violation: `LambdaOptions.onFailure` returns the response (V-32) |
| PC-040 | 7.8 | Guard against re-entry. | Publishing from inside a subscriber, sending from inside a receive loop or invalidating from inside a load does not recurse without bound. | adopted | test:re-entrant `publish`, `send`, `invalidate` | ok (to be proven by the test) |
| PC-041 | 7.9 | State lives on the object, not on the event. | Notifications describe what happened (`AttemptEvent`); current state is read from the handle. | adopted | api-review | ok |
| PC-042 | 8.1 | Pick numeric types deliberately; no silent wrap or clamp; do not mix BigInt and Number in one argument. | Counts and capacities are checked at the call (non-integer or negative → `RangeError` defect); no silent rounding; a numeric parameter is `number` or `bigint`, never both. | adopted | test:`RangeError` for bad capacity, permits, times | ok |
| PC-043 | 8.3 | Measure time in milliseconds. | Every duration is milliseconds; no seconds, no ISO duration strings in our API (Q-P01-05 stays open for input forms). | adopted | lint:no-suspicious-duration; lint:api/duration-name (new) | violation: `QueueHandlerOptions.retryDelaySeconds` (V-27) |
| PC-044 | 8.4 | Represent points in time with a proper type; avoid the mutable `Date`. | How our API represents timestamps. | CHOICE-FOR-USER (C3) | compiler (after the choice) | mixed: numbers everywhere except `FakeClockOptions.now` and `FakeClock.set` (`Date \| number`) |
| PC-045 | 8.5 | Errors are `Error` (or `DOMException`) objects. | Every typed failure and every misuse defect we create is an `Error` subclass with a real `name`. | adopted | compiler (failure classes extend `Error`); lint:no-throw-failure | ok |
| PC-046 | 10.1 | Make new features polyfillable and detectable. | Analog: we ship no polyfills and patch nothing; every helper is ordinary code that the eject codemod can remove (QG-03.2). | adopted-with-deviation (analog: we are the userland layer, not the platform) | test:eject codemod (compiles, tests pass, no `@better-effect` dependency) | ok |
| PC-047 | 10.2, 10.3 | Expose to workers where possible; expose everywhere only what does no I/O. | Root entries of core, sync, wire, schedule, cache, stream, schema, config run in every runtime (Node, Bun, Deno, browsers, Workers, web workers). Anything that does file or process I/O lives in a subpath or adapter. | adopted | test:bundle each root entry for a browser and a Workers target with no `node:` imports; lint:api/no-node-builtins-in-root (new) | ok (`dirSource` / `jsonSource` in `@better-effect/config/fs`, D-26) |
| PC-048 | 10.6 | Extend an existing manifest rather than create a new one. | Analog: our settings live in files users already have (`package.json`, `eslint.config.*`, `tsconfig.json`); no `better-effect.config.*` file. | adopted-with-deviation (analog: manifests become config files) | manual review | ok |
| PC-049 | 10.7 | Serialise the way developers expect; round trips are stable. | `toJSON` output is stable and idempotent; decode(encode(x)) does not drift; secrets serialise as a placeholder. | adopted | test:round trip for every failure class and `Redacted` | ok |
| PC-050 | 10.8 | Errors and diagnostics must help the developer. | Every misuse defect, type-level error and lint message says what is wrong and how to fix it, in plain words for agents (meta-rule). | adopted | test:message snapshot per defect; lint:api/rule-message-has-fix (new, checks `RuleModule.meta.messages`) | ok (e.g. `WireInputError` message) |
| PC-051 | 10.9 | Use reviewed, current cryptography only. | No home-made crypto; ids via `crypto.randomUUID`; `random()` and `seeded()` are documented as not for security. | adopted | manual review | ok |
| PC-052 | 11.1 | Each requirement names who must meet it, including what happens with bad input. | Spec statements (S-xx) say whether the user or the library must do something, and what misuse does (defect, typed failure or type error). | adopted | manual review (spec audit) | ok |
| PC-053 | 11.2 (and 11.2.1) | Specify fully and without ambiguity; write algorithms as numbered steps. | Behaviour statements are testable; multi-step behaviour (abort order, cleanup order, retry loop) is written as numbered steps in the spec. | adopted | manual review | ok |
| PC-054 | 11.2.2 | Make state explicit. | Handles expose state as explicit members (`closed`, `size`, `current`), not as something to infer from prose or from errors. | adopted | api-review | ok |
| PC-055 | 11.3 | Extend through the main spec; use a registry only when many parties extend. | We extend in our own next version or through ports (deps, `Clock`, airlocks); no global registries, no plugin lookup by string. | adopted-with-deviation (ports instead of registries) | lint:no-ambient-deps | ok |
| PC-056 | 11.5 (and 11.5.1) | Do not monkey patch. | We never change globals, prototypes or other packages; importing any entry has no side effects. Type augmentation is allowed only of our own modules (otel augments our `RunContext`). | adopted | test:importing every entry leaves `globalThis` and built-in prototypes unchanged; publint (`sideEffects: false`) | ok |
| PC-057 | 12.1 | Plain US English that most developers understand; readability over brevity; abbreviations only if extremely common. | US spelling in every identifier; no abbreviations beyond the list decided in C2 (our rule PC-104 is stricter than TAG). | adopted | lint:api/us-spelling (new, cspell `en-US`); lint:api/no-abbreviation (PC-104) | violation: `Memoised`, `summarise`, `catalogue` (V-23) |
| PC-058 | 12.2 | ASCII names. | Identifiers and string-union values are ASCII. | adopted | lint:api/ascii-names (new) | ok |
| PC-059 | 12.3 | Ask around; prefer web-platform words; inclusive language. | Prefer the platform's word over another community's (`signal`, not "interruption"); allowlist / blocklist wording; "they" for personas in docs. | adopted | lint:api/banned-word (QG-12 list); `alex` on docs | ok |
| PC-060 | 12.4 | Name by purpose; no code names, branding or implementation detail. | A name says what the thing does for the user. Metaphors are allowed only when the agent guide defines them once (`airlock`, user decision 29 Nov). | adopted | api-review | ok (see caveat on `airlock`) |
| PC-061 | 12.5 | Related names agree in part of speech and negation; one word, one meaning. | Same word, same meaning, same shape across packages (CC-08 rule 1). | adopted | lint:api/one-meaning (new: same identifier exported with different signatures); api-review | violation: `drain` (V-28), `settle` (V-29), `Clock` / `TimeSource` and `clock` / `time` (V-30), `open` (V-19) |
| PC-062 | 12.5 | Boolean properties and options have no `is` prefix; side-effect-free functions that answer a question do. | `closed`, `aborted`-style properties; `isRedacted(x)`, `isTransient(x)` functions; `has(key)` methods. | adopted | `@typescript-eslint/naming-convention` (boolean-typed properties may not start with `is`) | violation: `Deferred.isDone`, `Gate.isOpen` (V-20, V-21) |
| PC-063 | 12.5 | Casing as in the platform: camelCase functions and members, PascalCase types, initialisms all caps except at the start of a camelCase name, lowercase string values. | `toJSONSchema`, `AIFailure`, `MCPFailure`, `RPCUnavailable`; but `jsonSource`, `mcpTool` (initialism first). | adopted | `@typescript-eslint/naming-convention` with an initialism list (JSON, URL, HTTP, SQL, AI, MCP, RPC, SDK, ID) | violation: `Json*`, `Ai*`, `Mcp*`, `Rpc*`, `Sdk*` names (V-24) |
| PC-064 | 12.5 | Factory functions start with `create` (new empty thing) or `from` (built from existing data). | How we name functions that make handles (`channel`, `semaphore`, `lazy`, `keyed`, `memo`). | CHOICE-FOR-USER (C1) | lint:api/factory-naming (new, after the choice) | deviates today: handle factories are bare nouns; `fromPromise` already follows `from` |
| PC-065 | 12.6 | Mark dangerous features, where possible with an `unsafe` prefix. | `unsafe` is reserved for anything that breaks a type guarantee (for example a future unchecked cast). Options that weaken a runtime guarantee carry a word that names the risk (`abandonAfter`, `reveal`) and a lint rule. | adopted-with-deviation (warning word instead of `unsafe` prefix for runtime guarantees) | lint:require-abandon-after (edges only); lint:no-leaked-secret; api-review | ok |

## 3. Our own conventions (voice session 29 Nov 2026, G3 CC-08, QS-34)

| ID | Rule (from) | What it means for better-effect | Status | Check | Current compliance of API specs |
|---|---|---|---|---|---|
| PC-101 | Options last (voice QG-14; `fetch(url, options)` style) | A function or method has at most one options object and it is its last parameter (rest parameters that exist only for type errors, such as Drizzle `...admission`, do not count). | adopted | lint:api/options-last (new) | violation: `scope(body)` has no options parameter although `scope(fn, { onExit, abandonAfter })` is decided (V-12) |
| PC-102 | `signal` inside the options object (voice QG-14; TAG §6.12) | (a) Functions and methods users call take `signal` only as `options.signal`. Exception: when the signal is the subject of the call and named by it (`takeUntil(source, signal)`, per CONVENTIONS). (b) Callbacks we call get the signal as their **last** parameter, or as a member of the one context object they receive (op body, wire factory) (airlock precedent: `pg((signal) => …)`). | adopted | lint:api/signal-in-options (new); lint:api/callback-signal-last (new) | violation: V-01 to V-11 |
| PC-103 | Nouns for things, verbs for actions; one word never both (voice QG-14; CC-08 rule 1) | A function that makes a handle is a noun (its name is the thing it returns); a function that does something, or wraps an op to change what it does, is a verb or a participle (`run`, `retry`, `settle`, `traced`). | adopted | lint:api/factory-naming (new, word-class list); api-review | violation: `lazy`, `keyed`, `exponential`, `seeded` are adjectives (V-35); `open` is both verb and option (V-19) |
| PC-104 | No abbreviations except `ms` (voice QG-14; QS-34) | Applies to every public identifier, including parameter names in declarations (they show in hover and in the agent guide). Initialisms that are platform or protocol names (JSON, URL, HTTP, SQL, AI, MCP, RPC, SDK, ID) are names, not abbreviations. Names taken from a host API we mirror (`env`, Workers `ctx`, Hono `c`) are exempt (PC-107). Generic type parameters are exempt. Further exceptions: C2. | adopted | lint:api/no-abbreviation (new, cspell dictionary plus our exception list) | violation: V-25 (list depends on C2) |
| PC-105 | Plain names from JS/TS/React; QG-12 banned list with the exception-list rule (voice QG-12; CC-08 rules 2–4; QS-28) | Banned FP/Scala words fail the API check unless an exception entry says the word means exactly what the platform means, with a one-line reason. | adopted | lint:api/banned-word | violation: `Tag` family (`Tagged`, `TagOf`, `_tag`, lint rules `unique-tag`, `no-tag-*`) — banned word with no platform meaning (C4); exception entries missing for `cause` and `Exit` (V-36) |
| PC-106 | One way per task (voice QG-11; CC-08) | No aliases, no two shapes for one concept, no helper the platform already has without a recorded reason. | adopted | lint:api/no-duplicate-concept (new); lint:no-platform-duplicate; CI API duplicate check | violation: `Clock` / `TimeSource` (V-30); `Date \| number` inputs (C3); `collect` (V-34); `mapOp` overloads (V-33) |
| PC-107 | Mirrored shapes (derived in this audit from PC-009 and QG-03) | A port that third-party objects must satisfy as they are (e.g. `Kv`, satisfied by a Keyv instance) may copy that library's method shape, and types that describe a host API (Workers, Lambda) keep the host's names (`env`, `ctx`, `delaySeconds`, `getRemainingTimeInMillis`). Each such type carries a `@mirrors <package or host>` doc tag. | adopted | lint:api/mirrors-tag (new: a rule exemption needs the tag) | ok once tags are added (`Kv`, `WorkersQueueMessage`, `LambdaContext`) |
| PC-108 | Duration names (derived in this audit from TAG §8.3, PC-009 and the decided name `abandonAfter`) | All durations are milliseconds, so names carry no unit suffix (`deadline`, `retryAfter`, `window`); a bare duration parameter is named `ms`. | adopted | lint:api/duration-name (new) | violation: mixed suffixes (V-26) |
| PC-109 | Abbreviation exceptions (PC-104 vs QG-12 familiar names) | Which short forms, if any, besides `ms`, stay. | CHOICE-FOR-USER (C2) | lint:api/no-abbreviation exception list | open until C2 |
| PC-110 | Failure discriminant word (QG-12 banned `Tag`; TAG §8.5, §12.3) | Whether typed failures are told apart by `_tag` (our word) or by the platform's `name`. | CHOICE-FOR-USER (C4) | compiler; lint:api/banned-word | open until C4 |

## 4. Violations in current API specs

Found by reading the declarations in `phase2/api/*.d.ts` (and the defaults stated in their doc comments) on 29 Nov 2026. The specs were not edited. Each fix is a proposal for the reconciliation pass; fixes that depend on a choice say so.

### 4.1 Positional `signal` (PC-102, PC-029)

| V | Export (file) | Today | Proposed fix |
|---|---|---|---|
| V-01 | `Clock.sleep` (core.d.ts) | `sleep(ms, signal?)` | `sleep(ms, options?: SleepOptions)`, the same as `OpContext.sleep` |
| V-02 | `FakeClock.sleep` (test.d.ts) | `sleep(ms, signal?)` | follows V-01 |
| V-03 | `Sender.send` (sync.d.ts) | `send(value, signal?)` | `send(value, options?: { signal? })` |
| V-04 | `Receiver.receive`, `Subscription.receive` (sync.d.ts) | `receive(signal?)` | `receive(options?: { signal? })` |
| V-05 | `Topic.publish` (sync.d.ts) | `publish(value, signal?)` | `publish(value, options?: { signal? })` |
| V-06 | `Gate.wait` (sync.d.ts) | `wait(signal?)` | `wait(options?: { signal? })` |
| V-07 | `TaskSlot.idle`, `TaskMap.idle` (sync.d.ts) | `idle(signal?)` | `idle(options?: { signal? })` |
| V-08 | `Lazy` call signature, `Lazy.lease`, `Lazy.refresh` (wire.d.ts) | `(signal?)` | `(options?: { signal? })` |
| V-09 | `migrate` (codemod.d.ts) | long-running, no signal | add `signal?: AbortSignal` to `MigrateOptions` |
| V-10 | `DepsSource` (adapter-fastify.d.ts, adapter-hono.d.ts), `ProcedureDeps` (adapter-orpc.d.ts) | callback `(signal, context)` | `(context, signal)` (signal last, PC-102b); `WorkerOptions.deps(env, signal)` is already right |
| V-11 | `BatchLoader` (cache.d.ts) | `(keys, signal, ctx)` | `(keys, context)` with `context: { signal, now, random }` (one context object, PC-102b; also removes `ctx`) |

The voice-decided `sync` shapes in `CONVENTIONS.md` (`semaphore.acquire({ permits?, signal?, partition? })`) already follow PC-102; V-03 to V-07 bring the rest of `@better-effect/sync` in line. Q-API-sync-04 (an `iterate(signal)` member) would become `iterate({ signal })`.

### 4.2 Options position and positional primitives (PC-101, PC-022)

| V | Export (file) | Today | Proposed fix |
|---|---|---|---|
| V-12 | `scope` (core.d.ts) | `scope(body)` | `scope(body, options?: ScopeOptions)` with `onExit?: "join" \| "abort"` and `abandonAfter?: number` (voice QG-10.3, .5; spec lags the decision) |
| V-13 | `Receiver.drain`, `Subscription.drain` (sync.d.ts) | `drain(max?)` | options object; see V-28 for the name: `tryReceiveAll(options?: { max? })` |
| V-14 | `Kv.set` (cache.d.ts) | `set(key, value, ttlMs?)` | keep the shape under PC-107 (Keyv compatibility, CONVENTIONS C25) with `@mirrors keyv`; parameter name per C2/PC-108 |
| V-15 | `semaphore` (sync.d.ts) | `semaphore(capacity)` | `semaphore({ capacity })`, like `channel` and `topic`; leaves room for partition options (N-C10-01) |

### 4.3 Booleans and option names (PC-023, PC-024, PC-062)

| V | Export (file) | Today | Proposed fix |
|---|---|---|---|
| V-16 | `MemoOptions.shareInFlight` (cache.d.ts) | boolean, default `true` | `inFlight?: "share" \| "separate"`, default `"share"` (Q-API-cache-03 stays open for the default itself) |
| V-17 | `RunMainOptions.report` (adapter-node.d.ts) | `boolean \| fn`, default `true` | `report?: "stderr" \| "none" \| ((outcome, info) => void)`, default `"stderr"` (Q-API-adapter-node-01 stays open for the name) |
| V-18 | `MapOpOptions.unordered` (stream.d.ts) | negated boolean | `order?: "source" \| "completion"`, default `"source"` |
| V-19 | `GateOptions.open` (sync.d.ts) | same word as the method `Gate.open()` | `startOpen?: boolean`, default `false` |
| V-20 | `Deferred.isDone` (sync.d.ts) | `is` prefix on a property | `settled` |
| V-21 | `Gate.isOpen` (sync.d.ts) | `is` prefix on a property | `closed` (as `Channel.closed`, `Topic.closed`) |

### 4.4 Getters (PC-020, PC-021)

| V | Export (file) | Today | Proposed fix |
|---|---|---|---|
| V-22 | `FakeClock.pending` (test.d.ts) | getter returning an array that changes as timers fire | method `pending(): number[]` returning a snapshot |

### 4.5 Spelling, casing and abbreviations (PC-057, PC-063, PC-104)

| V | Export (file) | Today | Proposed fix |
|---|---|---|---|
| V-23 | `Memoised` (cache.d.ts); `summarise` (codemod.d.ts); `catalogue` (lint.d.ts) | British spelling | `Memoized`, `summarize`, `catalog` |
| V-24 | schema.d.ts: `StandardJsonSchema`, `StandardJsonSchemaOptions`, `JsonSchemaTarget`, `JsonSchemaDocument`, `ToJsonSchemaOptions`, `toJsonSchema`; adapter-ai.d.ts: `AiFailure`, `AiFailureBase`, `AiClassifier`, `toAiFailure`, `AiRateLimited` … `AiError` (8 classes), `AiRuntimeContext`, `AiOutput`, `AiStream`, `SdkGenerateOptions`; adapter-ai.mcp.d.ts: `McpFailure`, `McpFailureBase`, `toMcpFailure`, `McpUnavailable` … `McpError` (6 classes), `McpToolExtras`, `McpToolOptions`; adapter-orpc.d.ts: `RpcUnavailable` | initialism not in capitals | `StandardJSONSchema` (also the Standard Schema project's spelling), `toJSONSchema` (as `JSON.parse`, `toJSON`), `AIFailure`, `toAIFailure`, `SDKGenerateOptions`, `MCPFailure`, `toMCPFailure`, `RPCUnavailable`. Unchanged: `jsonSource`, `mcpTool` (initialism first). Note: the AI SDK spells `AISDKError`; the MCP SDK spells `McpServer` (mixed precedent; TAG decides) |
| V-25 | Abbreviations, by export (final list depends on C2): `Op`, `op`, `AnyOp`, `OpSpec`, `OpContext`, `OpFailure`, `mapOp`, `opTool`, `opRoute`, `opHandler`, `clientOps` (all files); `deps`, `Deps`, `DepsOfAll`, `fakeDeps`, `DepsSource`, `ModelDeps` … (all files); `Err`, `err` (core); `Kv` (cache); `ttl`, `idleTtl`, `ttlMs` (cache, wire); `@better-effect/otel`, `RunContext.otelContext` (otel); `Db*`: `DbError`, `DbTimeout`, `DbFailure`, `toDbFailure`, `DbFailureFields`, `DbFailureJson`, `TransientDbFailure`, `DrizzleDb`, deps key `db` (adapter-sql-common, -kysely, -drizzle); `io` (`ToJsonSchemaOptions`, schema); `ref` (`Mapping`, codemod). Parameter names: `ctx` (`Op` call signature, `RunArgs`, `mcpTool`, `elicit`), `src` (every stream function), `pred` (`filter`, `takeWhile`), `f` (core `map`/`mapError`/`tap`, stream `map`/`tap`/`scan`/`mapOp`/`switchMap`/`forEach`, `fromPromise`), `n` (`take`), `s` (`taskSlot`, `taskMap`), `inv` (adapter-lambda, adapter-workers) | abbreviation | Under the recommended C2 option (b): keep `ms`, `op`, `deps`, `db`; rename `Kv` → `KeyValueStore`, `ttl` → `maxAge`, `idleTtl` → `maxIdle`, `otel` → `opentelemetry` (package `@better-effect/opentelemetry`, field `telemetryContext`), `Err`/`err` → see C2, `io` → `side`, `ref` → `reference`; parameters `context`, `source`, `predicate`, `callback` (or a name for its role: `transform`, `handler`), `count`, `scope`, `invocation`. `Db*` class names → `Database*` only under C2 option (a) |

### 4.6 Duration names and units (PC-108, PC-043)

| V | Export (file) | Today | Proposed fix |
|---|---|---|---|
| V-26 | `AttemptEvent.durationMs` beside `delay` in the same type (schedule.d.ts); `BatchOptions.windowMs` (cache.d.ts); `Kv.set` `ttlMs`; `AiRateLimited.retryAfterMs` (adapter-ai.d.ts); `LambdaOptions.deadlineMarginMs`, `LAMBDA_DEFAULTS.deadlineMarginMs` (adapter-lambda.d.ts); `RunMainOptions.exitTimeoutMs`, `RUN_MAIN_DEFAULTS.exitTimeoutMs` (adapter-node.d.ts); `WIRE_DEFAULTS.*Ms` (wire.d.ts); `DEFAULT_RELEASE_DEADLINE_MS` (core.d.ts); lint option `minMs` (lint.d.ts). Without suffix today: `releaseDeadline`, `leaseDrainDeadline`, `deadline`, `delay`, `maxDelay`, `elapsed`, `maxWait`, `per` | mixed `Ms` suffix | drop the suffix: `duration`, `window`, `maxAge`, `retryAfter`, `deadlineMargin`, `exitTimeout`, `WIRE_DEFAULTS.backgroundDeadline` …, `DEFAULT_RELEASE_DEADLINE`, `minimum`. `Timeout.ms` stays (a bare duration named `ms`) |
| V-27 | `QueueHandlerOptions.retryDelaySeconds` (adapter-workers.d.ts) | seconds | `retryDelay` in ms; the adapter rounds up to whole seconds for Cloudflare's `delaySeconds`. `WorkersQueueMessage.retry({ delaySeconds })` stays (host mirror, PC-107) |

### 4.7 One meaning per word, one way per task (PC-061, PC-106)

| V | Export (file) | Today | Proposed fix |
|---|---|---|---|
| V-28 | `drain` | stream `drain(source)` consumes and discards; `Receiver.drain(max?)` returns buffered items | keep stream `drain`; rename the receiver member `tryReceiveAll(options?: { max? })` (non-waiting, PC-031) |
| V-29 | `settle` | core `settle(op)` wraps an op into its outcome; `Deferred.settle(result)` completes a deferred | `Deferred.complete(result)` |
| V-30 | `Clock` (core.d.ts) vs `TimeSource` (stream.d.ts); option `clock` (cache, wire) vs `time` (stream) | two names for one concept, two `sleep` shapes | one type `Clock` with `sleep(ms, options?)`; option name `clock` everywhere |
| V-31 | `RunContext` / parameter `ctx` (core.d.ts) | the last argument of `run` is an options object called a context | `RunOptions` and parameter `options`; ties to open Q-API-core-02 (context spelling), do not decide here |
| V-32 | `LambdaOptions.onFailure` (adapter-lambda.d.ts) | an `on*` callback whose return value becomes the response | `orElse: (error, event) => Out`, the word core already uses for "value instead of failure" (`timeout` `orElse`) |
| V-33 | `mapOp` (stream.d.ts) | two overloads with different callback contracts (Promise with `signal` vs op with `use`) | API-review item Q-PC-01 (not a user choice): keep one contract. Proposal: only the op-returning form, because it keeps typed failures; a Promise callback is written `mapOp(source, (value) => fromPromise(...), { use })` |
| V-34 | `collect` (stream.d.ts) | overlaps `Array.fromAsync` | add an exception-list reason (returns an op: abortable by the run's signal, typed, works under `fakeClock`) or remove |
| V-35 | `lazy()`, `keyed()` (wire.d.ts), `exponential()` (schedule.d.ts), `seeded()` (test.d.ts) | adjectives as factory names (PC-103) | nouns: `lazyValue` or `singleton`; `resourcePool` (see Q-C10-02 pool); `exponentialBackoff`; `seededRandom`. `lazy` and `keyed` are accepted proposals (N-C09-05, N-C09-04): rename at reconciliation or record an exception |
| V-36 | `cause` fields (every failure class), `onExit` (voice-decided scope option), `ExitInfo`, `ExitContext`, `exitCode` (adapter-node.d.ts) | words on the banned list (`Cause`, `Exit`) with no exception entry | add exception entries: `cause` = platform `Error.cause`; `exit`/`exitCode` = platform `process.exit` / `process.exitCode`. `scope`'s `onExit` means "when the body returns", not a process exit: rename to `onReturn` or record a separate reason at API review |

**Totals:** 36 violation entries (V-01 to V-36). Signal: 12 members take a positional `signal` (V-01 to V-08), 1 long-running export takes none (V-09), 4 callback types put the signal before other parameters (V-10, V-11). 2 boolean options default to `true`. 3 British spellings. 5 initialisms cased wrongly (JSON, AI, MCP, RPC, SDK; 34 exports). Abbreviations: 13 export families and 8 parameter names before C2.

## 5. Choices for the user

Only rows marked CHOICE-FOR-USER. Each is one question.

### C1 (PC-064): how are functions that make handles named?

TAG §12.5 asks for `create…` (new empty thing) or `from…` (from existing data). Our rule PC-103 says "nouns for things", and every accepted proposal uses bare nouns.

- (a) Bare nouns (today): `channel()`, `semaphore()`, `memo()`; `from` only for conversions (`fromPromise`). Record a deviation from TAG §12.5.
- (b) `create` prefix: `createChannel()`, `createSemaphore()`, `createMemo()` (as React `createContext`, Node `createServer`).
- (c) Constructors: `new Channel()`, `new Semaphore()` (TAG §6.9); handles become classes.

**Recommendation: (a).** It is the user's noun rule, it is shorter in every op body, all accepted proposals already use it, and (c) costs tree-shaking and adds `this` binding problems. An agent that guesses `createChannel` gets a lint fix message.

```ts
import { channel } from "@better-effect/sync";
import { fromPromise } from "@better-effect/core";

const jobs = channel<Job>({ capacity: 100 });          // (a) noun makes a thing
const load = fromPromise((signal) => fetch(url, { signal }), toHttpFailure); // `from` converts
```

### C2 (PC-109): which abbreviations stay besides `ms`?

The rule "no abbreviations except `ms`" (QS-34) collides with names used in every user decision (`op`, `deps`) and with names users know from Kysely and Drizzle docs (`db`).

- (a) Strict: only `ms`. `Op` → `Operation`, `deps` → `dependencies`, `db` → `database`, `err` → `failure`, plus every rename in V-25.
- (b) Short reviewed list: `ms`, `op`, `deps`, `db`, `err` (pairs with `ok`), each with a one-line reason; every other short form is renamed (`Kv` → `KeyValueStore`, `ttl` → `maxAge`, `otel` → `opentelemetry`, `ctx` → `context`, `src` → `source`, `pred` → `predicate`, `inv` → `invocation`, `io` → `side`). Initialisms (JSON, URL, HTTP, SQL, AI, MCP, RPC, SDK, ID) are names, not abbreviations.
- (c) Wide list: (b) plus `ttl`, `otel`, `ctx`, `src`, `kv` as "common in the ecosystem".

**Recommendation: (b).** It keeps the words every snippet and decision already uses, and still removes the short forms an agent has to guess.

```ts
import { op } from "@better-effect/core";
import type { KeyValueStore } from "@better-effect/cache";

const saveUser = op<{ errors: UniqueViolation; deps: { db: Kysely<DB>; store: KeyValueStore } }>()(
  async ({ deps, use }) => {
    await use(pg((signal) => deps.db.insertInto("users").values(user).execute()));
  },
);
// kept: op, deps, db, ms. Renamed: Kv -> KeyValueStore, ttl -> maxAge, ctx -> context, src -> source
const recent = memo(loadRecent, { maxAge: () => 60_000 }); // memo from "@better-effect/cache"; was `ttl`
```

### C3 (PC-044): how are points in time represented?

TAG §8.4 says use a proper timestamp type and avoid the mutable `Date`. `CONVENTIONS.md` says "timestamps Date", but the specs already return numbers (`Clock.now()`, `PolicyInfo.startedAt`, `StoredEntry.expiresAt`), and `@better-effect/test` accepts both (`Date | number`). Temporal cannot be a runtime dependency (C-03).

- (a) Numbers everywhere: wall-clock time is epoch milliseconds (`now()`); elapsed time is measured with `monotonic()`. Inputs take numbers only.
- (b) `Date` for timestamps in and out; numbers for durations.
- (c) Accept `Date | number` on input, return numbers (today's `test.d.ts`).

**Recommendation: (a).** It matches TAG, `Date.now()` and `performance.now()`, the specs as written, and one way per task. `Date.parse("…")` covers readable test setup.

```ts
import { fakeClock } from "@better-effect/test";

const clock = fakeClock({ now: Date.parse("2026-01-01T00:00:00Z") });
await clock.advance(30_000);
const startedAt: number = clock.now();
```

### C4 (PC-110): which property tells typed failures apart?

`Tag` is on the QG-12 banned list, and the exception rule allows a banned word only with its platform meaning; JavaScript has no "tag" for errors. The platform tells errors apart by `name` (`DOMException` `"AbortError"`, `"TimeoutError"`). Today every failure carries both `_tag` and `name` with the same value, which is also two ways for one task.

- (a) Keep `_tag`, `Tagged()`, `TagOf<E>`; change the exception rule to allow `Tag` with our own meaning.
- (b) Use `name` only: a helper such as `Failure("NotFound")` replaces `Tagged`, `NameOf<E>` replaces `TagOf<E>`, `recover(op, { NotFound: … })` is unchanged, `toJSON` writes `name`. A brand symbol (`isFailure(x)`) still tells our failures from other errors with the same `name`.
- (c) Use `kind`, the discriminant of data unions; this breaks the rule "`kind` for data, failures are separate" and clashes with `Outcome.kind`.

**Recommendation: (b)**, because it follows the platform and removes the duplicate field. Cost: it touches core, every failure class, lint rules (`unique-tag`, `no-tag-*`, `no-nonexhaustive-tag-switch`), the codemod transform `tagged-errors`, and the conversion ledgers. Choose (a) if stability of the converted corpus matters more now.

```ts
import { Failure, op, recover } from "@better-effect/core";

class NotFound extends Failure("NotFound")<{ id: string }> {}

const getUser = op<{ errors: NotFound }>()(async ({ fail }) => fail(new NotFound({ id: "42" })));
const safe = recover(getUser, { NotFound: (error) => ({ id: error.id, guest: true }) });
// error.name === "NotFound", as DOMException uses name === "AbortError"
```

## 6. Best practices and caveats (to discuss)

1. **The TAG text was read through a summarising fetch tool**, in five overlapping parts, not as raw text. Section titles and rules are complete, but fine detail inside long sections (examples, notes) may be missing. Before freezing G8, read the raw HTML once more and check rows PC-019, PC-022 and PC-063. Source type: process note.
2. **The source is an Editor's Draft** (24 Nov 2026) and changes often. Pin the date in this file; repeat the audit when the TAG publishes a new Note. Source type: standard (W3C TAG ED).
3. **Most TAG rules are written for browser specs and WebIDL.** Rows marked "analog" are our interpretation, not TAG guidance for libraries. Source type: own analysis.
4. **QG-14 vs higher goals (Q-P3-01, open).** The deviation rows (PC-022, PC-026, PC-031, PC-033, PC-037, PC-065) and C1 show where TAG loses to QG-12 or QG-08 today. Answering Q-P3-01 decides whether those stay. Source type: arc42 G1.
5. **`retryAfter` without a suffix** can be read as seconds by people who know the HTTP `Retry-After` header. PC-108 keeps names unit-free. The doc comment must say "ms", and `no-suspicious-duration` should flag values below 100 where a header value was copied. Source type: platform (HTTP header semantics) plus own analysis.
6. **Platform overlap will grow.** Iterator helpers exist for sync iterators (ES2025). Async iterator helpers are still a TC39 proposal; when they ship, stream `map` / `filter` / `take` become platform duplicates under PC-003 and PC-106. `Array.fromAsync` already overlaps `collect` (V-34). `scheduler.yield()` support differs by runtime, so `yieldNow()` needs its exception reason. Source type: platform (TC39 / runtime status, from general knowledge; verify before acting).
7. **`Keyed.clear()` returns a Promise and `Memoised.clear()` returns nothing.** The difference is justified (leases are disposed with I/O), but the same word now has two timings. Name it in the agent guide or rename one (`clearAll`?). Source type: own analysis of specs.
8. **`airlock` is a metaphor**, and TAG §12.4 advises against code-name-like names. The user chose it on 29 Nov, so it stays; the agent guide must define it in one sentence where it first appears. Source type: user decision plus standard.
9. **Lint coverage.** About 25 `lint:api/*` rules are new. Most are small checks over `.d.ts` files. Casing and `is` prefixes come from `@typescript-eslint/naming-convention`; spelling and abbreviations from `cspell` with a project dictionary; inclusive wording from `alex`; API diffs from `api-extractor`. All are MIT, checked with `npm view` on 29 Nov 2026. Per the meta-rule, each needs an agent-facing "what is wrong / how to fix" message before it gates CI. Source type: third-party (verified packages) plus voice meta-rule.
10. **Parameter names count** (QS-34). Renaming `src`, `f` and `ctx` does not break callers, but it changes every hover and generated doc. Do it in one pass at reconciliation, not piecemeal. Source type: arc42 G6 QS-34 plus own analysis.
11. **Q-PC-01 (API review, not the user):** which `mapOp` contract stays (V-33). It is recorded here so it is not silently deferred. Source type: own analysis.
12. **Clean-room reminder:** several old names (`_tag`, `Tagged`, `Deferred`, `mapError`, `orElse`) came into our API through conversion batches. Each is our own definition, but C4 and PC-105 are the place to check that none is kept only because Effect uses it (PC-005). Source type: project rule (G8 ST-46, clean room).

## Appendix A. TAG sections not applicable or merged

Nothing is skipped silently. Section headings without rules of their own (§1, §2, §3, §4, §5, §6, §7, §8, §9, §10, §11, §12 introductions) only introduce the subsections listed in §2 or below.

**Merged into another row**

| § | Merged into | Reason |
|---|---|---|
| 1.5 Identity in context | PC-006 | For a library, the identity concern reduces to data minimisation in telemetry |
| 2.3 Name things thoughtfully | PC-057 to PC-065 | The section points to §12 |
| 6.4 Accessors like properties | PC-020 | Same rule as §6.2 |
| 7.10 Events vs observers | PC-037 | Same decision (`EventTarget` or async iterable; no custom listeners) |
| 10.2.1 Some APIs only in workers | PC-047 | Partly: the main-thread blocking concern is browser-only; the "runs in workers" half is in PC-047 |
| 11.2.1 Define algorithms clearly | PC-053 | Part of "specify completely" |
| 11.5.1 If you must monkey patch | PC-056 | We never patch, so the "how to patch" guidance never triggers |

**Not applicable**

| § | Title (short) | Reason |
|---|---|---|
| 1.3 | Trusted UI | No user interface |
| 1.4 | Design for user intent | About permission prompts for risky browser capabilities; we grant no capabilities |
| 1.4.1 | Help users decide | Same as 1.4 (prompts and user choices in a browser) |
| 1.6 | Accessible by default | Content and markup accessibility; we render nothing |
| 2.8 | Secure contexts | Browser HTTPS-only gating |
| 2.9 | Hide private browsing | Browser mode |
| 2.10 | Behaviour in private browsing | Browser storage mode |
| 2.11 | Hide assistive technology use | Browser and AT detection |
| 2.12 | User activation for powerful APIs | Browser user gestures |
| 2.14 | Back/forward cache | Browser navigation cache |
| 3.1 | Re-use HTML attribute names | HTML markup |
| 3.2 | Space-separated attribute lists | HTML markup |
| 3.3 | Do not pause the parser | HTML parsing |
| 3.4 | Avoid render blocking | Page rendering |
| 3.5 | Keep attributes in sync | HTML content vs IDL attributes |
| 3.6 | URL attribute names (`href`, `src`) | HTML markup |
| 3.7 | One purpose per element | HTML elements |
| 4.1 | Split CSS properties by cascade | CSS |
| 4.2 | CSS inheritance | CSS |
| 4.3 | Computed value types | CSS |
| 4.4 | CSS property and value names | CSS-specific. Its general naming points (no abbreviations, no yes/no words) are already covered by PC-024 and PC-104 |
| 7.2 | No Promises for cancelable events | We have no cancelable events (no `preventDefault` model) |
| 7.5 | Event handler attributes | DOM `on…` IDL attributes |
| 8.2 | String types (`DOMString`, `USVString`, `ByteString`) | WebIDL types; TypeScript has one `string` type |
| 9.1 | Minimal device information | Device APIs |
| 9.2 | Device selection and enumeration | Device APIs |
| 9.3 | Design for user needs, not the native capability | Device APIs. The general idea is in PC-001 and PC-007 |
| 9.4 | Proactive safety for devices | Device permissions |
| 9.5 | Adapt native APIs to the web | Device APIs and fingerprinting |
| 10.4 | New data formats (MIME, IANA) | We define no data format |
| 10.5 | URL fragment directives | URLs in documents |
| 10.10 | Client Hints | HTTP Client Hints |
| 11.4 | Interop vs implementability | About several competing implementers of one spec; we are the only implementer |
| 13 | Other resources | A reading list with no rules |

## Appendix B. Counts

- TAG rows (§2): 65. adopted 51, adopted-with-deviation 12, not-adopted 0, CHOICE-FOR-USER 2.
- Own rows (§3): 10. adopted 8, CHOICE-FOR-USER 2.
- Total: adopted 59, adopted-with-deviation 12, not-adopted 0, CHOICE-FOR-USER 4 (C1 to C4), not applicable 34 (Appendix A), merged 7.
- Violations: 36 entries (V-01 to V-36).
