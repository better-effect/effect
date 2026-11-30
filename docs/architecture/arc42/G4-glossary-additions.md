\# G4 Glossary: additions of 29 Nov 2026

Entries to add to G4 Glossary (arc42 12), Drive draft of 28 Nov (\`ref/G4.md\`). Same columns and the same rule: one meaning per term; nouns name things, verbs name actions; one word is never both (inherited from Zephyr G4). The "Effect equivalent" column names the closest Effect concept only; no Effect text is used.

\- Sources: D1 (\`phase3/arc42/D1.md\`) DL-05 (rewritten, confirmed 29 Nov), DL-11, DL-16 to DL-20; \`phase3/VOICE-DECISIONS-2026-11-29.md\`.  
\- Status words: \*\*decided\*\* (user decision), \*\*pending\*\* (term exists, its shape waits on an open item).

\#\# New and changed entries

\| Term \| Meaning \| Effect equivalent \| Source \| Status \|  
\|---\|---\|---\|---\|---\|  
\| airlock \| Noun. The one place where something outside better-effect meets an op. Optional. Lives as a module in the user's own \`airlocks/\` folder, one per library or platform, copied from a recipe. Two directions: \*\*outbound\*\* and \*\*inbound\*\* (below). Also the name of the core function \`airlock({ classify, transient })\` that builds an outbound airlock \| the try-a-promise wrappers with an error mapper per call; the platform runtime packages \| DL-05, DL-16 \| decided \|  
\| outbound airlock \| An airlock for calling a library that may throw: passes the op's signal into the call, turns a thrown value into a named \`Tagged\` error through \`classify\`, retries the errors listed in \`transient\` (on by default, jittered backoff) and removes them from the op's error type. Exports an explicit error union that the compiler checks against \`classify\`. Call site: \`await use(pg((signal) \=\> …))\` \| per-call promise wrapping with a catch mapper; the SQL client packages' generic error \| DL-05, DL-16, CC-17 \| decided \|  
\| inbound airlock \| An airlock for a platform that calls us (a Lambda event, a Worker request, process start, an HTTP route, an RPC procedure, a tool call): gets a signal from the platform, gets deps, runs the op, turns its outcome into the platform's response. At hard-deadline edges it bounds the run with \`abandonAfter\`. Built from \`run\`, \`settle\`, \`scope\`; an inbound form of \`airlock()\` is open (Q-P3-14) \| the platform runtime "run main" helpers and HTTP/RPC server builders \| DL-05, DL-17 \| decided (form of the core support pending, Q-P3-14) \|  
\| classify \| The function inside an outbound airlock, \`classify(thrown) → error\`, that maps whatever a library throws to one of the airlock's named errors. Verb-named because it is an action; it is a property of the airlock, not an export \| a catch mapper written at each call \| DL-16 \| decided \|  
\| transient \| The list in an outbound airlock of the errors that are safe to repeat; listed errors are retried by default and do not appear in the op's error type. Guarded by \`airlock-transient-safe\` \| a retry \`while\` condition written per call \| DL-16 \| decided (default numbers Q-P3-08; known-safe list Q-P3-09; SQL level Q-P3-19) \|  
\| recipe \| Copy-paste, user-owned code in the docs, the agent guide and \`llms.txt\` that shows how to build one airlock (inbound or outbound) for one library or platform, tested in our docs CI against pinned versions. Once copied it belongs to the user's project. We ship recipes, never packages for libraries or platforms \| — (Effect ships packages for these) \| DL-05; CC-16 (test mechanism proposed) \| decided (pins and version stamp Q-P3-21) \|  
\| adapter \| \*\*Retired 29 Nov (DL-05).\*\* Do not use for our pieces; say airlock (inbound or outbound) or recipe. Kept only to name the dropped \`@better-effect/adapter-\*\` packages of phase 2 and the industry pattern name "ports and adapters". Whether the word joins the banned list of the API check is open (Q-P3-20) \| — \| DL-05 \| decided (retired) \|  
\| AbandonedWork \| Noun. The defect a scope reports when \`abandonAfter\` has passed and a child still has not stopped; it names the op that did not stop. The abandoned call may still finish and have side effects (G3 BP-04) \| — (a fiber runtime would interrupt) \| DL-17 \| decided \|  
\| abandonAfter \| Option of \`scope(fn, { abandonAfter: ms })\`: the most a scope waits for children that ignore the abort signal. Default: wait forever. Required by lint (\`require-abandon-after\`) only at hard-deadline edges \| — \| DL-17 \| decided \|  
\| onExit \| Option of \`scope(fn, { onExit: 'abort' })\`: when the body returns, abort the children still running, then wait for them. Opt-in; the default exit is join. \*\*Name clash:\*\* the process-main recipe (was \`runMain\`) also uses \`onExit\` for a callback (Q-P3-11, open) \| the abort-children-on-exit behaviour of forked fibers \| DL-18 \| decided (clash open, Q-P3-11) \|  
\| join \| What a scope does by default when its body returns: wait until every child has stopped. Children are aborted only when the scope fails or the outer signal aborts \| waiting on fibers in a scope \| DL-11 \| decided \|  
\| yieldNow \| Verb. \`await yieldNow()\` gives the event loop a turn inside a long CPU loop so an abort and other work can get through; the lint rule \`loop-checks-signal\` points to it. Not preemption (G3 BP-08) \| the runtime's automatic yielding \| DL-19 \| decided \|  
\| liveOps \| \`liveOps()\`: development-only list of the live scopes and children with names and durations; exported through the \`development\` export condition and absent from production builds (size check). A localhost dev MCP that exposes it to agents is a later item \| a fiber dump \| DL-19, DL-20 \| decided \|  
\| settle \| Verb. Run an op and get its outcome as a value \`{ kind }\`: ok, failure, defect or aborted (for compensation, B-04). When several things go wrong the precedence is defect \> typed failure \> abort, the rest attached as \`suppressed\` (DL-15). \*\*Call shape pending D-01:\*\* recommendation \`await use(settle(x))\`; options b and d were rejected for tree-shaking; the user has not decided \| \`Exit\` \+ \`Cause\` inspection \| G4 (28 Nov), DL-15, D-01 \| pending (D-01) \|

\#\# Changed existing entries

\| Term \| Change \| Source \|  
\|---\|---\|---\|  
\| scope / spawn \| \`scope(fn, options?)\`, options last; \`spawn\` is a method on the scope handle (\`s.spawn\`), not a separate export; children register themselves; default exit is join; options \`onExit\`, \`abandonAfter\` \| DL-11, DL-17, DL-18, DL-25 \|  
\| wire \| Unchanged meaning; the inbound airlock recipes use \`lazy(() \=\> wire(…))\` for warm-container deps \| DL-05 \|

\#\# Best practices and caveats (to discuss)

\- BP-01 One word, one direction. Source type: own design rule (Zephyr G4 one meaning per term). Caveat: "airlock" names both directions and a core function. The qualifiers "inbound" and "outbound" carry the difference; the agent guide should never say "airlock" alone where the direction matters.  
\- BP-02 Retiring a word needs a check. Source type: own design rule (DL-12 meta-rule: what an agent can forget is enforced). Caveat: "adapter" is a common word in TypeScript docs; without a check (Q-P3-20) it will come back in docs and agent output.  
\- BP-03 \`classify\` and \`transient\` are not exports. Source type: own analysis. Caveat: they are option names of \`airlock\`, so the API check sees them only as option keys; the glossary is where their meaning is fixed.

\#\# Added 29 Nov evening (review part 2\)

\| Term \| Meaning \|  
\|---\|---\|  
\| Effect parity by default (QG-15) \| better-effect behaves like Effect's defaults unless a row in \`effect-deviations.md\` says otherwise, with its reason and enforcement \|  
\| Deviation row (DV-xx) \| One difference from Effect's default behaviour: reason, kind (syntax, behaviour, scope, re-check), "enforced by", migration \|  
\| Never throws \| \`run\` resolves to ok, failure, defect or aborted; it never rejects (DL-27) \|  
\| \`@better-effect/kit\` \| Umbrella package (working name): one install, subpath exports per package (DL-30) \|  
\| \`@better-effect/cli\` \| \`init\`, \`upgrade\`, \`eject\`; sets up the user's AI harness and runs migrations (DL-31) \|  
\| Bridge (migration) \| Temporary generated file in the user's repo that lets migrated ops and remaining Effect code call each other during an incremental migration (QG-03.4) \|  
\| Polish loop \| After the deterministic codemod, the user's AI harness runs headless with a prompt file, looping lint and check to zero findings (DL-31) \|  
\| Native first \| Platform built-in → proven library via airlock → our own code only when it adds signal, \`using\`, typed errors or parity (DL-34, Zephyr PT-31) \|  
\| WinterTC MCWA \| Ecma TC55 Minimum Common Web API: the web APIs core may use (C-03, DL-36) \|  
\| Runtime compatibility matrix \| \`runtime-compat-matrix.md\`: each relied-on feature × each target, with fallbacks \|

\#\# Added 30 Nov (review part 3, pass 4\)

\| Term \| Meaning \|  
\|---\|---\|  
\| \`errors\` (on a result) \| The list of secondary outcomes kept next to the main one (DL-46). It was earlier called \`suppressed\`. It is converted to a native \`AggregateError\` or \`SuppressedError\` when handed to a logger \|  
\| \`unwrap(result)\` \| Returns the value, or throws the failure as an error. Allowed only at edges, such as a query library's fetch function (DL-62) \|  
\| \`idempotent\` marker \| A type marker on an op that is safe to repeat. \`retry\` and \`timeout\` refuse to compile around a non-idempotent call (DL-48) \|  
\| \`transient\` flag \| A flag on an error class that marks it safe to retry. Only flagged classes may be listed in an airlock's \`transient\` list (DL-54) \|  
\| Policies module \| A user-owned module that defines how to retry (tries, backoff, \`Retry-After\`). Every airlock imports it (DL-42) \|  
\| \`@better-effect/core/shim\` \| A separate entry that adds AbortController and AbortSignal on runtimes without them (Fastly, Akamai). Core checks platform features on first use (DL-62) \|  
\| \`better-effect check\` \| The pre-flight command. In agent mode it prints about 10 findings per batch (DL-49) \|  
\| Limited tier \| A runtime where core runs but some features do not, for example no timeouts on Akamai (DL-44) \|  
\| MoSCoW \| Must / Should / Could / Won't prioritisation. Won't \= explicit non-goals (DL-60, PC-117) \|  
\| EA-xx \| Engineering-approach rows imported from Zephyr R6 into G8 (DL-57) \|  
\| \`onShutdown\` \| The process-main recipe's shutdown callback (DL-55). \`onExit\` is used only for the scope exit mode \|  
