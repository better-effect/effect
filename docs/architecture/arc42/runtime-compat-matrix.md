\# Runtime compatibility matrix

\*\*Pass 4, 30 Nov 2026 (user decisions, DL-44, DL-62):\*\*  
\- Fastly and Akamai: a separate entry \`@better-effect/core/shim\` (our own code) adds AbortController and AbortSignal; \`cli init\` adds the import; core checks platform features on first use and fails with a fix message (closes Q-P3-32).  
\- Akamai is a \*\*limited tier\*\* for now (no timeouts, frozen clock); revisit with Akamai support (Q-P3-26).  
\- Deno is \*\*best effort\*\*: in CI, not release-blocking (Q-P3-33).  
\- A Playwright probe on Chromium, Firefox and WebKit is \*\*required before every release\*\* (Q-P3-34).

Version 29 Nov 2026, late evening (H5 Job B). The first version (desk research only) came from the arc42 review part 2 (\`phase3/VOICE-DECISIONS-2026-11-29.md\` §5.7, D1 DL-36, DL-37). This version merges \*\*measured\*\* results for seven runtimes (section 2a). Script, raw output and how to re-run: \`phase3/scripts-prop/probe/v2/\` (README there). RT-01 (confirmation of the runtime view) belongs to the voice review and is not decided here.

\#\# 0\. Rules this matrix serves

\- \*\*"Native" means native on every target\*\* (DL-34, DL-36). Targets:  
  \- Node, Bun, Deno;  
  \- browsers;  
  \- Cloudflare Workers;  
  \- AWS Lambda and Lambda@Edge;  
  \- Akamai EdgeWorkers;  
  \- Fastly Compute.  
\- \*\*Web APIs in core:\*\* only those in the WinterTC (Ecma TC55) \*\*Minimum Common Web API\*\* (MCWA), published as ECMA-429, 1st edition, December 2025 (C-03). This becomes a G8 standard row with an ID, checked with the WinterTC test suite (CK-02).  
\- \*\*Language features\*\* (such as \`using\`) are not web APIs. They depend on the engine version, and the published build handles them. The build is ES2022: \`using\` is downleveled to \`try/finally\`, and there is a \`Symbol.asyncDispose\` shim (DL-37).  
\- Where a target lacks something, the fallback order is native first (DL-34):  
  1\. the target's own equivalent;  
  2\. a small internal fallback in our code, only when it is needed for signal or cleanup semantics;  
  3\. a recipe that installs a proven, permissive, maintained shim (C-13).

  Every fallback is listed in section 3\.

Legend:  
\- ✅ native (measured where section 2a has a column for the target);  
\- 🟡 present with a caveat;  
\- ❌ absent;  
\- ? not verified yet;  
\- ⬇ handled by our ES2022 build (downlevel).

Source column values: \*\*M\*\* measured by the v2 probe (presence and behaviour), \*\*D\*\* desk research (vendor docs, caniuse / web-features), \*\*I\*\* inherited from another column.

\#\# 1\. What we rely on

\| \# \| Feature \| Kind \| Used by \| In MCWA? \|  
\|---\|---\|---\|---\|---\|  
\| F-01 \| \`Promise\`, \`async\`/\`await\` \| language (ES2017) \| everything \| n/a (language) \|  
\| F-02 \| \`AbortController\`, \`AbortSignal\` (+ \`reason\`, \`throwIfAborted\`) \| web API \| core: cancellation (QG-10.3) \| yes (interfaces) \|  
\| F-03 \| \`AbortSignal.any()\` \| web API (static method) \| core: linking a child's signal to its parent and scope \| \*\*not named\*\* in the index (interface only) \|  
\| F-04 \| \`AbortSignal.timeout()\` \| web API (static method) \| \`timeout\`, the \`abandonAfter\` timer \| \*\*not named\*\* in the index \|  
\| F-05 \| \`EventTarget\`, \`Event\`, \`DOMException\` \| web API \| \`AbortSignal\` listeners, \`AbortError\` \| yes \|  
\| F-06 \| \`setTimeout\` / \`clearTimeout\` \| web API \| \`sleep\`, \`timeout\`, \`retry\` delays, \`abandonAfter\` \| yes \|  
\| F-07 \| \`queueMicrotask\` \| web API \| scope bookkeeping \| yes \|  
\| F-08 \| \`performance.now()\` / \`Date.now()\` \| web API / language \| ambient \`now()\`, \`liveOps\` durations \| yes (\`performance\`) \|  
\| F-09 \| \`using\` / \`await using\` \| language (ES2026) \| \`resource\`, leases, \`require-using\` \| n/a, ⬇ \|  
\| F-10 \| \`Symbol.dispose\`, \`Symbol.asyncDispose\` \| language (ES2026) \| every disposable handle \| n/a; shim \|  
\| F-11 \| \`SuppressedError\`, \`DisposableStack\` / \`AsyncDisposableStack\` \| language (ES2026) \| cleanup error keeping (QG-10.4) \| n/a; fallback \|  
\| F-12 \| \`Promise.withResolvers()\` \| language (ES2024) \| replaces \`deferred\` (DL-34) \| n/a \|  
\| F-13 \| \`ReadableStream\`, \`WritableStream\`, \`TransformStream\` \| web API \| \`@better-effect/stream\`, interface 6 \| yes \|  
\| F-14 \| Async iteration of \`ReadableStream\` (\`for await\`); \`ReadableStream.from\` \| web API \| \`stream\` helpers \| interface yes; async iteration and \`from\` not named \|  
\| F-15 \| \`structuredClone\` \| web API \| \`config\` and \`test\` (copying fakes) \| yes \|  
\| F-16 \| \`scheduler.yield()\` \| web API (Prioritized Task Scheduling) \| \`yieldNow()\` fast path \| \*\*no\*\* \|  
\| F-17 \| \`AsyncLocalStorage\` \| Node API \| \*\*not used\*\* (DL-39: the span travels on the op context) \| no \|  
\| F-18 \| \`fetch\` \| web API \| recipes only (fetch airlock), never core \| yes \|

\#\# 2\. Matrix

\| Feature \| Node ≥ 24 \| Bun \| Deno 2 \| Chrome / Edge \| Firefox \| Safari \| CF Workers \| Lambda (nodejs24.x) \| Lambda@Edge \| Akamai EdgeWorkers \| Fastly Compute \|  
\|---\|---\|---\|---\|---\|---\|---\|---\|---\|---\|---\|---\|  
\| Source \| M \| M \| M \| M (Chrome 153\) \| D \| D \| M (workerd) \+ D \| I (Node 24\) \| I (Node 24\) \| D, \*\*needs sandbox run\*\* (CK-04) \| M (js-compute 4.4.1 on Viceroy) \|  
\| F-01 Promise, async \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ (V8) \| ✅ \|  
\| F-02 AbortController / AbortSignal \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| \*\*❌ not documented as a global\*\* \| \*\*❌ not defined\*\* (G-12) \|  
\| F-03 \`AbortSignal.any\` \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ (D: since 17.4) \| ✅ \| ✅ \| ✅ \| ❌ \| ❌ (no AbortSignal) \|  
\| F-04 \`AbortSignal.timeout\` \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ❌ \| ❌ (no AbortSignal) \|  
\| F-05 EventTarget / Event / DOMException \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| \*\*❌ not documented\*\* \| ✅ \|  
\| F-06 setTimeout \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| \*\*? (not documented; community adapters probe for it)\*\* \| ✅ \|  
\| F-07 queueMicrotask \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ? \| ✅ \|  
\| F-08 time \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| 🟡 production: advances only on I/O (side-channel defence); local workerd advanced across a timer \| ✅ \| ✅ \| \*\*🟡 \`Date.now()\` does not advance during an event handler\*\* \| ✅ (local Viceroy) \|  
\| F-09 \`using\` syntax \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ (D: 141+) \| 🟡 D: Technology Preview 250 (Aug 2026); stable 27.x to verify \| ✅ \| ✅ \| ✅ \| ? → ⬇ \| ✅ (parsed by the js-compute build and run) \|  
\| F-10 \`Symbol.dispose\` / \`asyncDispose\` \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| 🟡 as F-09 \| ✅ \| ✅ \| ✅ \| ? → shim \| ✅ \|  
\| F-11 \`SuppressedError\`, \`DisposableStack\` \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| 🟡 as F-09 \| ✅ \| ✅ \| ✅ \| ? → fallback \| ✅ \|  
\| F-12 \`Promise.withResolvers\` \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ? (V8 version unknown) \| ✅ \|  
\| F-13 Web Streams \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| 🟡 imported from the built-in module \`streams\`, not global \| ✅ \|  
\| F-14a \`for await\` over ReadableStream \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ (D: 110+) \| 🟡 D: Safari 27+ only (absent up to 26.x) \| ✅ \| ✅ \| ✅ \| ? \| \*\*❌ "not iterable"\*\* (G-13) \|  
\| F-14b \`ReadableStream.from\` \| ✅ \| ✅ \| ✅ \| \*\*❌\*\* (M; D agrees: not shipped in Chromium) \| ✅ (D: 117+) \| 🟡 D: Safari 27+ \| ✅ \| ✅ \| ✅ \| ? \| ❌ (G-13) \|  
\| F-15 structuredClone \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ? \| ✅ \|  
\| F-16 \`scheduler.yield\` \| ❌ \| ❌ \| ❌ \| ✅ \| ? \| ❌ \| 🟡 not present (M); Workers has its own \`scheduler.wait\` (D) \| ❌ \| ❌ \| ❌ \| ❌ \|  
\| F-18 \`fetch\` (recipes only) \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ✅ \| ❌ (has \`httpRequest\`) \| ✅ (needs a backend) \|

Where the cells come from:  
\- \*\*Measured (section 2a):\*\* Node 22.23.5 (sandbox, below the floor), Node 24.22.3, Bun 1.4.5, Deno 2.9.6, Cloudflare \`workerd\` 1.20261129.1 (compatibility date 2026-11-01, no compatibility flags), Fastly \`@fastly/js-compute\` 4.4.1 running on Viceroy 0.22.0, Chrome for Testing 153\. The v1 probe (presence only, \`using\` via \`new Function\`) is kept in \`phase3/scripts-prop/probe/probe-table.md\`; v2 agrees with it everywhere v1 measured, and replaces the workerd \`using\` check with a module that contains the syntax directly (re-check asked in H5: \*\*yes\*\*).  
\- \*\*Lambda and Lambda@Edge:\*\* both support \`nodejs24.x\` (Lambda@Edge since November 2025), so they inherit the measured Node 24 column. A run inside the Lambda Node 24 container image is part of CK-02, not done here.  
\- \*\*Cloudflare Workers:\*\* measured on the open-source \`workerd\` runtime locally. Production Workers add the timer rule in F-08 (documented), which a local run does not show.  
\- \*\*Fastly Compute:\*\* measured on Viceroy, Fastly's local runtime, with the current SDK. Production uses the same SDK runtime compiled to Wasm, so the API set should match; production-only limits (backends, time budgets) are not covered. The SDK's own type declarations comment out every \`AbortSignal\` member (\`RequestInit.signal\`, \`Request.signal\`, \`pipeTo\` options, listener options), which agrees with the measurement.  
\- \*\*Firefox and Safari:\*\* desk research. Playwright's browser downloads are blocked by the sandbox proxy; only the preinstalled Chrome could run. They stay CK-02 items.  
\- \*\*Akamai EdgeWorkers:\*\* desk research only; no local runtime exists. Marked "needs sandbox run" (CK-04, Q-P3-26).  
  \- The specification says it runs on V8 but does not provide the usual web-developer APIs that are outside the language. It names DOM, XMLHttpRequest and fetch as examples.  
  \- It removes \`eval\` / \`new Function\`, WebAssembly, SharedArrayBuffer and Atomics.  
  \- It stops time from advancing during an event handler.  
  \- Streams come from a \`streams\` built-in module, and outbound HTTP uses its own \`httpRequest\`.  
\- \*\*MCWA index:\*\*  
  \- It lists AbortController, AbortSignal, Event, EventTarget, DOMException, the three stream classes, TextEncoder/Decoder and URL as interfaces.  
  \- It lists \`setTimeout\`, \`clearTimeout\`, \`queueMicrotask\`, \`structuredClone\`, \`performance\`, \`crypto\`, \`fetch\` and \`console\` as globals.  
  \- It does not single out static methods such as \`AbortSignal.any\`.  
  \- Consequence: Fastly Compute, which states that it aims at the MCWA, does not meet it for \`AbortController\` / \`AbortSignal\` in SDK 4.4.1.

\#\#\# 2a. Measured results (v2 probe, 29 Nov 2026\)

Each check exercises behaviour, not only presence (for example \`AbortSignal.any\` must pass the parent's \`reason\` through, \`AbortSignal.timeout\` must abort with a \`TimeoutError\`, \`using\` must dispose in reverse order).

\| Check \| node v22.23.5 \| node v24.22.3 \| bun 1.4.5 \| deno 2.9.6 \| workerd 1.20261129.1 (no compat flags) \| Fastly js-compute 4.4.1 on Viceroy 0.22.0 \| chrome 153.0.8010.12 \|  
\|---\|---\|---\|---\|---\|---\|---\|---\|  
\| F-02 AbortController \+ reason \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ❌ no (ReferenceError: AbortController is not defined) \| ✅ yes \|  
\| F-02 throwIfAborted \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ❌ no (ReferenceError: AbortController is not defined) \| ✅ yes \|  
\| F-03 AbortSignal.any (propagates reason) \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ❌ no (ReferenceError: AbortController is not defined) \| ✅ yes \|  
\| F-04 AbortSignal.timeout (fires TimeoutError) \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ❌ no (ReferenceError: AbortSignal is not defined) \| ✅ yes \|  
\| F-05 EventTarget/Event/DOMException \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \|  
\| F-06 setTimeout fires \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \|  
\| F-07 queueMicrotask \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \|  
\| F-08 performance.now \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \|  
\| F-08 time advances across a 30 ms timer \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \|  
\| F-09 using / await using (direct syntax) \| ❌ no (SyntaxError: Unexpected identifier 'a') \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \|  
\| F-10 Symbol.dispose/asyncDispose \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \|  
\| F-11 SuppressedError \| ❌ no \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \|  
\| F-11 DisposableStack/AsyncDisposableStack \| ❌ no \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \|  
\| F-12 Promise.withResolvers \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \|  
\| F-13 Web Streams (pipeThrough) \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \|  
\| F-14 for await over ReadableStream \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ❌ no (TypeError: rs is not iterable) \| ✅ yes \|  
\| F-14 ReadableStream.from \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ❌ no \| ❌ no \|  
\| F-15 structuredClone \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \|  
\| F-16 scheduler.yield \| ❌ no \| ❌ no \| ❌ no \| ❌ no \| ❌ no \| ❌ no \| ✅ yes \|  
\| F-18 fetch (global present) \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \| ✅ yes \|

Node 22 is below the floor (DL-36) and is shown only because the sandbox runs it; its gaps (F-09, F-11) confirm why the floor moved to 24\.

\#\#\# 2b. Target status note: Deno

On 9 Oct 2026 the Deno team announced that it is joining Cloudflare: the Deno runtime gets one year of monthly bug-fix and security releases, then Deno-led development ends; the code stays open source (MIT). Deno stays in the matrix (it passes every check that Node 24 passes), but whether it stays a \*\*supported target\*\* after 2027 is a new open question (Q-P3-33, section 5). Not decided here.

\#\# 3\. Gaps and fallbacks

\| Gap \| Targets \| Fallback \| Where it lives \| Cost \|  
\|---\|---\|---\|---\|---\|  
\| G-01 \`AbortSignal.any\` missing \| Akamai; Fastly (no AbortSignal at all, see G-12). Bun and Safari: \*\*closed\*\* (Bun measured, Safari documented since 17.4) \| Internal \`linkSignals(parent, own)\`: about 20 lines (listeners plus \`reason\` forwarding), used only when \`AbortSignal.any\` is missing. Justified by DL-34 rule 3 (adds signal semantics) \| \`@better-effect/core\` internal, not exported \| \< 150 B; test on every target \|  
\| G-02 \`AbortSignal.timeout\` missing \| Akamai; Fastly (G-12) \| Internal: \`setTimeout\` plus a controller, aborting with a \`DOMException\` named \`TimeoutError\` \| core internal \| small \|  
\| G-03 No AbortController, EventTarget or timers as globals \| \*\*Akamai EdgeWorkers\*\* \| The Akamai \*\*inbound recipe\*\* installs a shim before importing core. Candidates checked with \`npm view\` on 29 Nov: \`abortcontroller-polyfill\` 1.7.8, MIT, last change Dec 2024 (C-13 "maintained" is borderline); \`event-target-polyfill\` 0.0.4, MIT, last change Nov 2023 (not maintained, so it fails C-13). Alternatively, ship our own minimal shim in the recipe. \*\*Open: Q-P3-26\*\* \| recipe, never core (C-03, C-04) \| — \|  
\| G-04 Time does not advance inside a handler \| Akamai (\`Date.now\` frozen); Cloudflare Workers production (advances only on I/O) \| \`now()\` reports what the platform reports. \`sleep()\`, \`timeout\` and retry delays depend on real timers, so on Akamai they are \*\*unsupported\*\* until G-03 and the conformance run settle it. Their behaviour (a typed defect, or a documented no-op) is Q-P3-26 \| docs \+ runtime check \| — \|  
\| G-05 \`using\` not parsed \| engines below the floor (Node 22 measured), Safari stable (to verify), Akamai (unknown). Fastly: \*\*closed\*\* (measured) \| The ES2022 build downlevels to \`try/finally\` with a small helper (DL-37). Users who write \`using\` in their own code need their own build target; the agent guide says so (Q-P3-27) \| build \| helper \~0.3 kB, shared \|  
\| G-06 \`Symbol.dispose\` / \`asyncDispose\` missing \| as G-05 \| One-line shim: \`Symbol.asyncDispose ??= Symbol.for('Symbol.asyncDispose')\` (same for \`dispose\`), run once by core's entry \| core entry (the only allowed side effect, documented; \`sideEffects\` lists that one file) \| tiny \|  
\| G-07 \`SuppressedError\` missing \| as G-05 \| Internal error class with the same \`error\` and \`suppressed\` fields; \`instanceof SuppressedError\` is used only when the global exists \| core internal \| small \|  
\| G-08 \`scheduler.yield\` missing \| every server runtime measured, Safari \| \`yieldNow()\` uses \`scheduler.yield\` when present, otherwise a macrotask (\`setTimeout(0)\`; \`MessageChannel\` where available) \| core \| small \|  
\| G-09 Streams not global \| Akamai \| The Akamai recipe passes the \`streams\` module classes to \`@better-effect/stream\` (a constructor option), or \`stream\` is documented as unsupported there \| recipe \| — \|  
\| G-10 No \`fetch\` \| Akamai (has \`httpRequest\`) \| The Akamai outbound airlock recipe wraps \`httpRequest\` instead of \`fetch\` (DL-05: a recipe, not a package) \| recipe \| — \|  
\| G-11 Top-level await would break CommonJS \`require()\` of our ESM \| Node CommonJS users \| No top-level await anywhere (DL-37). CI check bans it \| build / CI \| — \|  
\| \*\*G-12 (new) No \`AbortController\` / \`AbortSignal\` at all\*\* \| \*\*Fastly Compute\*\* (measured, js-compute 4.4.1); Akamai (documented, G-03) \| Same route as G-03: the Fastly inbound recipe installs an AbortController/AbortSignal shim before core is imported; core then uses G-01/G-02 fallbacks for the static methods. \`EventTarget\`, \`Event\` and \`DOMException\` exist on Fastly, so a shim is smaller there than on Akamai. Shim choice and Fastly's support tier are \*\*open: Q-P3-32\*\* \| recipe, never core (C-03, C-04) \| — \|  
\| \*\*G-13 (new) \`ReadableStream\` not async-iterable / no \`ReadableStream.from\`\*\* \| Fastly (both, measured); Chrome 153 (\`from\` only, measured); Safari ≤ 26 (both, documented) \| \`@better-effect/stream\` iterates with an internal \`getReader()\` loop (with \`releaseLock\` in \`finally\`) when \`Symbol.asyncIterator\` is missing, and builds streams from iterables with an internal \`pull\`-based constructor instead of \`ReadableStream.from\`. Internal, because both keep our cancellation semantics (DL-34 rule 2). Whether \`stream\` should call \`ReadableStream.from\` at all is a spec detail for the stream package (recorded, not decided) \| \`@better-effect/stream\` internal \| small \|

\#\# 4\. How the matrix becomes checks (DL-12)

\| Check \| What \| Tool \|  
\|---\|---\|---\|  
\| CK-01 \| Core source uses only MCWA web APIs plus the allowed language features \| Lint rule \`core-mcwa-only\` (our repo only): a list of allowed globals, generated from the ECMA-429 index \|  
\| CK-02 \| The WinterTC test-suite subset for the APIs in section 1, run on each target that has a local or CI runner. Plan below \| CI matrix \|  
\| CK-03 \| Our conformance suite (the behaviour spec, QG-13) run on each target above \| CI matrix \|  
\| CK-04 \| Akamai: no local runtime. The sandbox is run manually before each minor release until an automated path exists. \*\*Status 29 Nov: not run; every Akamai cell is desk research\*\* \| Manual review, listed in the release checklist (Q-P3-26) \|  
\| CK-05 \| The published build has no top-level await, no \`using\` left in the output, and one side-effect file \| publint-style package check \+ a grep check in CI \|  
\| CK-06 (new) \| The v2 probe (\`phase3/scripts-prop/probe/v2/\`) runs in CI on every runner of CK-02 as a fast smoke test before the WPT subset; any change in a cell fails the job until the matrix is updated \| CI matrix (Node script \+ workerd \+ Viceroy \+ Playwright) \|

\#\#\# 4.1 CK-02 plan: WinterTC test-suite subset

WinterTC's own test suite is defined as the subset of the web-platform-tests (WPT) that covers the Minimum Common Web API; it is still being assembled. Until it is published as a runnable package, we pin WPT ourselves and run only the directories that cover section 1\.

\| Feature \| WPT directories (pinned commit) \| Notes \|  
\|---\|---\|---\|  
\| F-02, F-03, F-04 \| \`dom/abort/\` (\`\*.any.js\`) \| \`AbortSignal.any\` and \`timeout\` tests live here \|  
\| F-05 \| \`dom/events/\` (\`\*.any.js\` only), \`webidl/ecmascript-binding/es-exceptions/\` \| DOMException naming and codes \|  
\| F-06 \| \`html/webappapis/timers/\` (\`\*.any.js\`) \| \|  
\| F-07 \| \`html/webappapis/microtask-queuing/\` \| \|  
\| F-08 \| \`hr-time/\` (\`\*.any.js\`) \| skip cross-origin isolation tests \|  
\| F-13, F-14 \| \`streams/readable-streams/\`, \`streams/writable-streams/\`, \`streams/transform-streams/\`, \`streams/piping/\` (\`\*.any.js\`) \| includes \`async-iterator.any.js\` and \`from.any.js\` \|  
\| F-15 \| \`html/webappapis/structured-clone/\` (\`\*.any.js\`) \| skip transfer tests that need \`MessagePort\` \|  
\| F-16 \| \`scheduler/\` (\`\*.any.js\`) \| informative only (not MCWA) \|

Runner: one small TypeScript harness (\`ck02-runner.ts\`) that loads WPT's \`testharness.js\` and each \`\*.any.js\` file into the target's global scope and reports results as JSON. Hosts: a Node script for Node/Bun/Deno (and the Lambda Node 24 image); a generated Worker module for \`workerd\`; a js-compute bundle served by Viceroy for Fastly; a static page under Playwright for Chromium, Firefox and WebKit. Results per target are compared with an expectations file (known failures listed with a reason), the same way runtimes that already run WPT subsets keep expectations. Language features F-09..F-12 are covered by test262 upstream and by our own conformance suite (CK-03), not by WPT. Not built yet: this is the plan asked for in H5 §4 step 6\.

\#\# 5\. Open questions

\| ID \| Question \|  
\|---\|---\|  
\| Q-P3-26 \| \*\*Akamai EdgeWorkers is the weakest target.\*\* Its docs list no AbortController, EventTarget or timers as globals, and time does not advance inside a handler. Options: (a) supported through a recipe that installs a shim, with \`sleep\`, \`timeout\` and retry delays documented as unsupported there; (b) a "limited" tier: ops, errors, deps, \`settle\` and airlocks work, while timers and cancellation do not; (c) out of scope for 1.0. Recommendation: \*\*(b)\*\*, stated in C-02 and checked by CK-04, decided after one sandbox run. (Owned by the voice review; unchanged.) \|  
\| Q-P3-27 \| Safari stable and \`using\`: our build downlevels it, but a user's own code that writes \`using\` needs its own build target. Should the agent guide and \`cli init\` set the user's TypeScript target from the runtime list they choose? (Owned by the voice review; unchanged.) \|  
\| Q-P3-28 \| Hono's per-runtime notes: the user named them as a reference. Which quirks (Workers \`waitUntil\`, Lambda streaming, Fastly backends) go into the inbound recipes, and which into this matrix? (Owned by the voice review; unchanged.) \|  
\| Q-P3-32 \| \*\*Fastly Compute has no \`AbortController\` / \`AbortSignal\`\*\* (measured, js-compute 4.4.1). Options: (a) full support through the Fastly inbound recipe installing a shim (G-12), with cancellation tested by CK-02/CK-03 on Viceroy; (b) the same "limited" tier as proposed for Akamai in Q-P3-26; (c) wait for Fastly to ship the API and treat Fastly as limited until then. Also: which shim (our own minimal one in the recipe, or a package that passes C-13). Not decided \|  
\| Q-P3-33 \| \*\*Deno runtime development ends \~Oct 2027\*\* (Deno team joined Cloudflare, 9 Oct 2026). Keep Deno as a supported target, keep it "best effort", or drop it from the 1.0 target list? Not decided \|  
\| Q-P3-34 \| Firefox and Safari columns are desk research because browser downloads are blocked in this sandbox. Should CK-02 / CK-06 run in a CI service with Playwright browsers (the default plan), and is a desk-research browser column acceptable until then? Not decided \|

\#\# Best practices and caveats (to discuss)

\- BP-01 Desk research is not conformance. Source type: own analysis, now confirmed by measurement. Fastly's documentation says it aims at the MCWA, yet the current SDK has no \`AbortController\`; every remaining "?" or D cell is a guess until CK-02 or CK-04 has run.  
\- BP-02 Fall back inside core only where semantics are ours. Source type: own design rule (DL-34). Linking signals (G-01), keeping suppressed errors (G-07) and the stream reader loop (G-13) carry our guarantees, so they are internal fallbacks. Anything else (AbortController itself, streams as globals) belongs to a recipe-installed shim, so core keeps zero dependencies (C-04).  
\- BP-03 Side effects at import. Source type: platform fact (bundlers and \`sideEffects: false\`). The \`Symbol.dispose\` shim (G-06) is a side effect. It must be the only one, listed in \`package.json\` \`sideEffects\`, or tree-shaking may drop it.  
\- BP-04 Time semantics differ on edge runtimes. Source type: platform documentation (Cloudflare and Akamai timer-precision rules) plus measurement (local \`workerd\` does not reproduce the production rule). Tests that assert durations must use the fake clock (DL-08), never wall time.  
\- BP-05 Measure behaviour, not presence. Source type: own working practice (this pass). A \`typeof\` check would pass a half-working API; the v2 probe checks that \`reason\` propagates, timeouts fire with the right error and disposal order is correct.  
\- BP-06 Local runtimes are close to, not equal to, production. Source type: vendor tooling facts. \`workerd\` and Viceroy run the same engines as production but without production limits (CPU budgets, I/O-gated clocks, backends). CK-02 runs locally; a release also needs one deploy-and-probe per edge vendor.  
\- BP-07 Pin runtime versions in CI. Source type: own analysis. Cells change with releases (Bun moved from 1.4.4 to 1.4.5 between the two probes; workerd ships daily). CK-06 records the exact versions in each run.  
