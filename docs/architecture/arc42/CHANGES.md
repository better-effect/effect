\# CHANGES: phase 3 arc42 Markdown versions vs the Drive originals (29 Nov 2026\)

What changed in \`phase3/arc42/\` against the Google Docs in the Drive folder "Better-effect" (local reference copies in \`ref/\`). The Drive originals are not edited; these files are their Markdown successors.

\- Source of every change: the user's decisions of 29 Nov 2026 (\`phase3/VOICE-DECISIONS-2026-11-29.md\`). Pass 1 applied the voice session (sections 0 to 2), first logged as DL-next-c to DL-next-p in \`D1-addendum-2.md\`. Pass 2 applied the arc42 review part 1 (section 3: DL-01 to DL-04 confirmed, DL-05 rewritten) and merged both addenda into \`D1.md\` with final numbers DL-10 to DL-25 (mapping: D1 §2.1). All \`DL-next-x\` citations in G1, G3, G6 and this file were replaced in pass 2\.  
\- Nothing was decided beyond those decisions. Where writing a decision down exposed a gap, it is recorded as an open question Q-P3-nn with the concrete question.  
\- Formatting: the Google Docs export escapes Markdown characters with backslashes; the new files are plain Markdown.

\#\# Files

\| File \| Successor of \| Kind \|  
\|---\|---\|---\|  
\| \`G1.md\` \| Drive G1 (draft 28 Nov) \| full new version \|  
\| \`G3.md\` \| Drive G3 (draft 28 Nov, rewritten 29 Nov) \| full new version \|  
\| \`G6.md\` \| Drive G6 (draft 28 Nov) \| full new version \|  
\| \`D1-addendum-2.md\` \| continues Drive "D1 addendum (2026-11-29).md" \| \*\*superseded by \`D1.md\` (pass 2)\*\*; kept unchanged as the pass 1 record \|  
\| \`D1.md\` \| Drive D1 (draft 28 Nov) \+ Drive "D1 addendum (2026-11-29).md" \+ \`D1-addendum-2.md\` \| full new version (pass 2\) \|  
\| \`G2.md\` \| Drive G2 (draft 28 Nov) \| full new version (pass 2\) \|  
\| \`R1.md\` \| Drive R1 (draft 28 Nov) \| full new version (pass 2\) \|  
\| \`../recipes-plan.md\` \| phase 2 \`adapter-\*.md\` specs (not edited) \| plan (pass 2): what each spec becomes under DL-05 \|  
\| \`../glossary-additions.md\` \| Drive G4 (draft 28 Nov) \| entries to add (pass 2\) \|  
\| \`CHANGES.md\` \| — \| this list \|

\#\# Pass 2 (29 Nov, arc42 review part 1): DL-01 to DL-05

Source: \`phase3/VOICE-DECISIONS-2026-11-29.md\` §3. User decisions: DL-01 to DL-04 confirmed; DL-05 rewritten and confirmed: we never rebuild libraries or platforms; libraries are used directly; optional airlocks in both directions (outbound and inbound) are recipes, not packages; \`airlock()\` stays in core as the one primitive; the word "adapter" is retired. D-14 is decided by it.

\#\#\# D1 (new file \`D1.md\`)

\| Section \| Change \| Decision \|  
\|---\|---\|---\|  
\| 1 \| DL-01 to DL-04 marked \*\*confirmed 29 Nov\*\* with the user's wording: DL-01 trade-offs closed (\`loop-checks-signal\`, \`yieldNow\`, \`liveOps\`); DL-02 cost softeners (airlock unions, transient errors dropping out, quick fix \+ lint messages); DL-03 motivation F-11, no downside recorded (the draft's "−" removed), encode note → D-07 still open; DL-04 \= QG-12 \| §3 of the decisions file \|  
\| 1 \| DL-05 \*\*rewritten\*\*: statement, rejected alternatives (full-stack platform; per-library adapter packages; airlock packages), consequences as the user listed them \| DL-05 \|  
\| 1 \| DL-06 to DL-09 unchanged, marked "proposed — next in review" \| — \|  
\| 2 \| Both addenda merged in order as DL-10 to DL-25; each row touched by DL-05 gets a "Note (DL-05)" in its last column (DL-12, DL-14, DL-16, DL-17, DL-18, DL-22, DL-23, DL-24, DL-25) instead of an edit of the decided text \| merge \|  
\| 2.1 \| Mapping table DL-next-a … p → DL-10 … DL-25 \| — \|  
\| 3, 4 \| Open items and R5 items affected, rebuilt for DL-05 (D-14 closed; D-25, D-27, D-28, D-54 to D-58 and others changed; detail in \`recipes-plan.md\` §6) \| DL-05 \|  
\| BP \| BP-01, BP-02 kept; BP-03 (rewritten decision keeps its number), BP-05 (recipes are decisions too) new; BP-04 updated \| — \|

\#\#\# G2 (new file \`G2.md\`)

\| Section \| Change \| Decision \|  
\|---\|---\|---\|  
\| 3.1 \| Context diagram rebuilt: platforms and libraries used directly; inbound and outbound airlocks in the user project; no adapter boxes \| DL-05 \|  
\| 3.2 \| New rows: outbound airlock, inbound airlock, development inspection (\`liveOps\`); options-last note. R5 §4 item 22 not applied (D-09, D-36) \| DL-05, DL-16, DL-17, DL-20, DL-25 \|  
\| 4 \| RC rows cite the confirmed DL-01 to DL-05; RC-3 now "libraries used directly, recipes, no adapter or airlock packages"; new cross-cutting strategy table \| DL-01 to DL-05, DL-11 to DL-25 \|  
\| 4.1 \| Stages: S1 core gains \`airlock\`, scope options, \`AbandonedWork\`, \`yieldNow\`, \`liveOps\`; \`@better-effect/adapter-\*\` removed from S4; new "Recipes" column (Lambda in S2, Workers in S3 follow from the pilots; to confirm) \| DL-05, DL-16 to DL-20 \|  
\| 4.2 \| Example uses an outbound airlock instead of a hand-written \`.catch\` \| DL-16 \|  
\| 5.1 \| Core row: \`airlock\`, \`scope(fn, options?)\` with \`s.spawn\` as a method, \`AbandonedWork\`, \`yieldNow\`, dev-only \`liveOps\`, \`shield\`, \`allSettled\`, \`ValueOf\`/\`ErrorOf\`, \`map\`/\`tap\`/\`orElse\` (one list with §5.2). wire, schedule, cache, sync, config, stream rows gain the accepted proposals (N-C08-01, \-04, \-05, N-C09-01 to \-05, N-C10-01 to \-04, N-C12-01, N-C18-01); test runner-neutral; otel keeps automatic spans; schema row loses the word "adapter"; lint row \= enforcement layer, 51-rule catalogue; codemod row \= fully automatic, generates recipes. Adapter row removed \| DL-05, DL-11, DL-15 to DL-24; R5 §4 items 23 to 27, 29 (parts), 32 (closed), 33 (superseded) \|  
\| 5.2 \| New blocks \`airlock\`, \`development\`; concurrency, outcome and resource blocks carry DL-11, DL-15, DL-17, DL-18, DL-19 \| same \|  
\| 5.3 \| New: airlock recipes (diagram, 15-row table of recipes, working names open) \| DL-05 \|  
\| 6 \| RT-02 join and options; RT-03 corpus policy spelling, child spans; RT-04 handler is the user's inbound airlock; new RT-05 (outbound airlock with transient retry), RT-06 (hard-deadline edge) \| DL-11, DL-16, DL-17, DL-20 \|  
\| 7 \| Rows name the inbound recipes; React row: no package, replacement open (Q-P3-16); distribution adds the \`development\` condition and recipes. R5 §4 item 34 not applied (D-13) \| DL-05, DL-20 \|  
\| Open \| Table of blocked R5 §4 G2 items (22, 23–29 rests, 30, 31, 34, 35\) with D/Q ids; new Q-P3-14 to Q-P3-17 \| — \|  
\| BP \| BP-01, BP-02 updated; BP-03 to BP-05 new \| — \|

\#\#\# R1 (new file \`R1.md\`)

\| Row \| Change \| Decision \|  
\|---\|---\|---\|  
\| RISK-01 \| Mitigation adds airlock unions, transient errors dropping out, lint fix messages \| DL-02, DL-12, DL-16 \|  
\| RISK-02 \| Mitigation rewritten: outbound airlocks pass the signal; join; explicit \`abandonAfter\` \+ \`AbandonedWork\`; \`require-abandon-after\` at the inbound recipes; \`liveOps\` \| DL-11, DL-15, DL-17, DL-20 \|  
\| RISK-03 \| \`yieldNow\` \+ \`loop-checks-signal\` \| DL-19 \|  
\| RISK-05 \| \*\*Closed (moot)\*\*; the risk moves to RISK-10. Closes R5 §4 item 46 \| DL-05 \|  
\| RISK-08 \| Goal list follows DL-13 \| DL-13 \|  
\| RISK-10 \| \*\*New:\*\* recipe drift vs platform/library updates; mitigation: recipe tests in docs CI against pinned versions, tested-version note per recipe, agent-guide update procedure (proposed; Q-P3-21) \| DL-05 \|  
\| RISK-11, RISK-12 \| \*\*New:\*\* default transient retry on non-idempotent calls (and inside SQL transactions, Q-P3-19); fully automatic migration confidently wrong (Q-P3-12) \| DL-16, DL-24 \|  
\| RISK-13, RISK-14 \| \*\*New:\*\* Standard Schema has no encode direction or introspection; same-name clashes under flat exports (R5 §4 item 48\) \| — (R5 §4 item 48\) \|  
\| TD-02 \| \*\*Closed:\*\* 18,367 export ids, 0 missing (R4 §1) (R5 §4 item 47\) \| — \|  
\| TD-03 to TD-05 \| \*\*New:\*\* parity rows still to add; ten phase 2 adapter specs to re-home; phase 3 docs that still cite \`DL-next-x\` and adapter packages \| DL-05 \|

\#\#\# G1, G3, G6 (updated in place in pass 2\)

\| File \| Change \| Decision \|  
\|---\|---\|---\|  
\| G1 \| Header: D1 numbers, D-14 decided, "adapter" retired. Parity: "Wrapping a library" row → recipe, no airlock packages; SQL row → "library used directly; optional airlock recipe" (Q-P3-03 closed); the HTTP/RPC/AI/runtime row split into HTTP server, HTTP client, RPC, AI \+ MCP, runtime entry points and UI (React), each "library used directly; optional airlock recipe"; CLI/cluster/… row: D-14 decided. C-04: no adapter or airlock packages, no framework peers. Stakeholders: application developers own their airlocks. Q-P3-02, Q-P3-03 closed; Q-P3-16, \-17, \-19 listed; BP-08 new \| DL-05 \|  
\| G3 \| Header: D1 numbers, D-14 decided, word retired. CC-02 point 5: the edges are inbound recipes (Q-P3-17). CC-03 "ports and adapters" kept as a pattern name. CC-08: items 6 (retired word, Q-P3-20) and 7 (recipe names, G8 V-25). CC-12: the agent guide carries the recipes in both directions. \*\*CC-16 renamed "Recipe conformance, docs CI"\*\* (was "Adapter conformance"; test mechanism proposed). CC-17: both directions, recipes only; Q-P3-03 and Q-P3-10 closed; Q-P3-19; new "Inbound airlocks" part. CC-19: Q-P3-11 premise. CC-20: generated recipes. Open-questions table updated \| DL-05 \|  
\| G6 \| Header note (D1 numbers, DL-05, D-14 decided); QS-16 names the Lambda inbound recipe; \*\*new QS-41\*\* recipe conformance (proposed) in the tree under QG-03; open questions Q-P3-17, Q-P3-21; BP-06 new \| DL-05 \|

\#\# Pass 1 (29 Nov, voice session): DL-10 to DL-25

\#\# G1. Requirements, quality goals and constraints

\| Section \| Change \| Decision \|  
\|---\|---\|---\|  
\| Header \| Version line, status words, lint-prefix note \| — \|  
\| 1.1 intro \| Adds "code an AI agent writes correctly without a special prompt" \| DL-14 \|  
\| 1.1 parity, \`catchTag(s)\` row \| Adds the lint rule \`no-catch-all-in-op\` \| DL-15 \|  
\| 1.1 parity, \`Cause\` row \| Adds outcome precedence defect \> failure \> abort with \`suppressed\`; \`settle\` returns \`{ kind }\`; marks the \`settle\` call shape open (D-01) \| DL-15; D-01 open \|  
\| 1.1 parity, Fibers row \| Rewritten: \`scope(fn, options?)\` options last, auto-register on \`s.spawn\`, join default, \`onExit: 'abort'\`, \`abandonAfter\` \+ \`AbandonedWork\`; detached work open \| DL-11, DL-17, DL-18, DL-25 \|  
\| 1.1 parity, new row "Fiber dump" \| \`liveOps()\` dev-only \| DL-19, DL-20 \|  
\| 1.1 parity, new row "Yielding in CPU loops" \| \`yieldNow()\` \+ \`loop-checks-signal\` \| DL-19 \|  
\| 1.1 parity, \`all\`/\`race\`/\`timeout\` row \| Adds \`no-promise-all-in-op\` \| DL-15 \|  
\| 1.1 parity, \`Scope\`/\`acquireRelease\` row \| Adds exactly-once, LIFO, \`SuppressedError\`-style cleanup errors \| DL-15 \|  
\| 1.1 parity, Schema row \| \`decode(schema)(input)\` (curried; project convention, R5 §4 item 8 spelling only) \| convention \|  
\| 1.1 parity, Stream row \| Notes Q-API-stream-01 and \-05 stay open \| earlier user decision \|  
\| 1.1 parity, Logging row \| Adds spans for named ops and retries as child spans \| DL-20 \|  
\| 1.1 parity, Testing row \| Adds "runner-neutral" \| DL-22 \|  
\| 1.1 parity, new row "Wrapping a third-party library" \| The airlock pattern \| DL-16 \|  
\| 1.1 parity, row "HTTP, RPC, SQL, CLI, Cluster, Workflow, AI" \| Split into three rows: SQL → airlock, no adapters by us; HTTP/RPC/AI/runtime entry points → adapters, list open (Q-P3-02); CLI, cluster, workflow, chat, event log, GraphQL → out of scope with recipe \| DL-16; rest open under D-14 \|  
\| 1.2 \| Rewritten. Ten goals QG-01..QG-10 become fifteen, QG-00..QG-14. New: QG-00 AI-native, QG-11 Readable, QG-12 Familiar names, QG-13 Maintainable by us, QG-14 Platform conventions. New columns: guardrail/measure, enforcement, status \| DL-12, DL-13 \|  
\| 1.2.1 \| Agreed goals with full text: QG-00, QG-10, QG-02, QG-11, QG-12, QG-03, QG-14 ("agreed 29 Nov") \| DL-14, DL-15, DL-20, DL-21, DL-23, DL-24, DL-25 \|  
\| 1.2.2 \| New: the seven guarantees QG-10.1 to QG-10.7 with compiler, lint and test columns \| DL-15 \|  
\| 1.2.3 \| Draft goals QG-04, QG-08, QG-09, QG-05, QG-01, QG-06, QG-07, QG-13 with the chat-draft guardrails ("draft — to review with user"). QG-08 adds per-export budget and \`op\`+\`use\` ≤ 1 kB; QG-09 adds tight-loop ≤ 2×, faster than Effect, no ok-path allocations; QG-05 adds one-line type errors and depth ≤ 2; QG-06 adds stability tags and API diff gate; QG-07 loses the eval gate to QG-00; QG-13 is new \| not decided \|  
\| 1.2.4 \| Priority line replaced by the confirmed order and a four-point conflict rule \| DL-13 \|  
\| 1.2.5 \| New: the meta-rule \| DL-12 \|  
\| 1.3 \| AI coding agents moved to the first row and marked primary; architects row mentions the migration; SRE row mentions \`AbandonedWork\`; new row for maintainers \| DL-14 \|  
\| 2, C-01 \| Adds: code compiles without the lint plugin; lint is the enforcement layer \| DL-12 \|  
\| 2, C-02 \| Adds the D-13 pending note (Node ≥ 24 recommended, not decided). The floor text itself is unchanged \| D-13 open \|  
\| 2, C-04 \| Adds where an airlock lives \| DL-16 \|  
\| 2, C-05 \| Adds: the migration never adds an Effect-based package \| DL-24 \|  
\| 2, C-08 \| Adds the D-18 reference \| — \|  
\| 2, new C-11 \| Tooling: Rstack first; \`@better-effect/test\` runner-neutral \| DL-22 \|  
\| 2, new C-12 \| Platform conventions, options last \| DL-25 \|  
\| 2, new C-13 \| Third-party packages: real, maintained, permissive, verified, never Effect-based (project rule \+ migration decision written as a constraint) \| DL-24; project rule \|  
\| Open questions \| New table: Q-P3-01 to Q-P3-07 \| — \|  
\| Best practices \| BP-01 updated (order agreed); BP-03 to BP-07 new \| — \|

Not applied in G1 (they depend on R5 decisions that are still open): R5 §4 items 6, 7, 9 to 14, 16 to 18 (parity rows for \`topic\`/\`gate\`, Redacted, memo handle, \`keyed\`, \`any\`/\`allSettled\`/\`Timeout\`, \`asResult\`, retry details, stream operator names, \`random()\`, \`fakeClock\` controls, export-count wording), item 19 (C-02 floor, D-13), item 20 (C-03 Temporal sentence), item 21 (licence, D-18). Item 15 is applied only as far as DL-16 and the project conversion rule go.

\#\# G3. Crosscutting concepts

\| Concept \| Change \| Decision \|  
\|---\|---\|---\|  
\| CC-01 Errors \| Adds outcome precedence with \`suppressed\`; \`no-catch-all-in-op\`, \`no-empty-catch\`. Open: the field carrying \`suppressed\`, and D-04 \| DL-15 \|  
\| CC-02 Cancellation \| Rewritten as five points: immediate signal, join, three-layer answer to signal-ignoring code, explicit \`abandonAfter\` \+ \`AbandonedWork\`, \`require-abandon-after\` at hard-deadline edges. New sequence diagram \| DL-11, DL-15, DL-17 \|  
\| CC-03 Dependencies \| Adds the three lint rules, including new \`no-ambient-deps\` \| DL-15 \|  
\| CC-04 Time \| unchanged \| — \|  
\| CC-05 Resources \| Adds exactly-once and \`SuppressedError\`-style cleanup errors; \`require-using\`, \`no-manual-release\`; notes D-13 open \| DL-15 \|  
\| CC-06 Retries \| Adds safe-to-re-run (\`no-shared-op-state\`) and the airlock transient default \| DL-15, DL-16 \|  
\| CC-07 Observability \| Adds spans for named ops, retries as child spans, zero cost off, \`name-your-ops\`. Keeps "automatic" (R5 §4 item 30 proposed removing it); naming mechanism open (Q-P3-06) \| DL-20 \|  
\| CC-08 Naming \| Rewritten: QG-12 familiar words, banned list checked by the API check, the exception-list rule, \`flatMap\` out of core for now, the new names (\`airlock\`, …), no abbreviations except \`ms\` \| DL-23, DL-25 \|  
\| CC-09 Type design \| Adds: airlocks export an explicit named union \| DL-16 \|  
\| CC-10 Tooling \| Rewritten: "lint is a convenience" replaced by lint as the enforcement layer; one pre-flight command; borrowed rule sets; agent-facing messages; Rstack first \| DL-12, DL-21, DL-22 \|  
\| CC-11 Stability \| unchanged; marked as serving a draft goal \| — \|  
\| CC-12 AI readiness \| Now serves QG-00; lists the agent-guide contents; the eval gate belongs to QG-00; dev MCP as a later item \| DL-14 \|  
\| CC-13 Ejectability \| unchanged; notes the eject test is agreed as QG-03.2 \| DL-24 \|  
\| CC-14 Proofs \| Adds the migration before/after numbers \| DL-24 \|  
\| CC-15 Defaults \| Adds the three new defaults to the list of named defaults \| DL-16, DL-17, DL-18 \|  
\| CC-16 Adapter conformance \| No SQL adapter kind any more; remaining kinds and a classifier conformance test are open \| DL-16 \|  
\| CC-17 Airlocks \| NEW: folder, module shape, explicit union checked against \`classify\`, call site, transient default retry, lint rules, agent recipe, parity table vs Effect, four open questions \| DL-16 \|  
\| CC-18 Enforcement model \| NEW: the meta-rule, decision flow diagram, guarantee → compiler/lint/test matrix \| DL-12, DL-15 \|  
\| CC-19 Structured concurrency options \| NEW: join default, \`onExit: 'abort'\`, \`abandonAfter\`, \`liveOps\`, \`yieldNow\`, the accepted no-fiber trade-offs \| DL-17, DL-18, DL-19 \|  
\| CC-20 Migration from Effect \| NEW: fully automatic default, bring-your-own mode, report, check, before/after harness, first sample; points to \`phase3/migration-automatic.md\` \| DL-24 \|  
\| Open questions \| New table: Q-P3-03 to Q-P3-12 (those that concern G3) \| — \|  
\| Best practices \| BP-01 kept; BP-02 extended; BP-03 to BP-08 new \| — \|

Not applied in G3: R5 §4 items 36 (rest), 37, 38, 39, 40, 41 (they depend on D-04, D-11, D-09, D-41, D-52, D-45, D-36).

\#\# G6. Quality requirements

\| Section \| Change \| Decision \|  
\|---\|---\|---\|  
\| 10.1 Quality tree \| Rebuilt for QG-00 to QG-14 in priority order; every scenario placed \| DL-13 \|  
\| 10.2 QS-01 to QS-10 \| Kept. New status column. QS-02 gains the ≤ 2 frames measure and proof; QS-03 points to QS-30; QS-05 moves from QG-07 to QG-00; QS-06 adds "returns only after all stopped (join)"; QS-08 also serves QG-03.2; QS-04 and QS-09 carry notes on unreconciled numbers and D-13 \| DL-11, DL-14, DL-15, DL-20, DL-24 \|  
\| New QS-11, QS-12 \| QG-00: agent debugs from the message; agent finds the one function (QS-05 covers "writes") \| DL-14 \|  
\| New QS-13, QS-14, QS-16 to QS-20 \| One scenario per guarantee QG-10.1 to QG-10.7 (QG-10.3 is QS-06 \+ QS-16; QS-15 unused) \| DL-15, DL-17, DL-18, DL-19 \|  
\| New QS-21 to QS-24 \| QG-02 parts: body runs only when run (no CI debugger test), source maps, spans and retries, \`liveOps\` dev-only \| DL-20 \|  
\| New QS-25 to QS-27 \| QG-11: wrapper depth and banned shapes, one way per task, one pre-flight command \| DL-21 \|  
\| New QS-28 \| QG-12: banned word and exception list \| DL-23 \|  
\| New QS-29 to QS-33 \| QG-03: mixed app; Stripe router migrated fully automatically with tests passing; check command; bring-your-own mode; report with before/after numbers \| DL-24 \|  
\| New QS-34, QS-35 \| QG-14: options last; rule-by-rule audit \| DL-25, DL-12 \|  
\| New QS-36 to QS-40 \| Draft scenarios for QG-08, QG-09, QG-05, QG-07, QG-13 \| not decided \|  
\| Open questions \| Q-P3-12, Q-P3-13 \| — \|  
\| Best practices \| BP-01 kept and extended; BP-02 to BP-05 new \| — \|

\#\# D1. Decision log

\| Change \| Detail \|  
\|---\|---\|  
\| New rows \| DL-12 to DL-25 (14 rows), all user decisions of the voice session of 29 Nov \|  
\| Columns \| DL, date, decision, decided by, replaces/closes, consequences (as in the first addendum) \|  
\| Section 2 \| What the session left open \|  
\| Section 3 \| R5 items affected, per DL row \|  
\| Existing rows DL-01 to DL-09 \| Not edited in pass 1\. Pass 2 (\`D1.md\`) confirms DL-01 to DL-04 and rewrites DL-05 \|

\#\# Follow-ups in documents not rewritten here

\| Doc \| What needs to change \| Why \|  
\|---\|---\|---\|  
\| G0 Index \| Status column (G1, G3, G6 → in discussion/agreed parts; new version date); open-questions agenda; mention of the phase 3 Markdown successors; feature stages S1 list gains \`airlock\`, \`yieldNow\` \| DL-13, DL-16, DL-19 \|  
\| G2 \| \*\*Done in pass 2 (\`G2.md\`).\*\* Was: §5.1: remove Drizzle and Kysely adapters; add \`airlock\`, \`yieldNow\`, \`AbandonedWork\`, \`liveOps\` to core; \`scope(fn, options?)\`; lint row (full rule set); §5.2 scope semantics; §7 hard-deadline edges and \`abandonAfter\` \| DL-15 to DL-20 \|  
\| G4 Glossary \| \*\*Pass 2: \`../glossary-additions.md\`\*\* (airlock inbound/outbound, classify, transient, recipe, adapter retired, AbandonedWork, abandonAfter, onExit, join, yieldNow, liveOps, settle pending D-01). Still to add: pre-flight command, agent guide, exception list. Was: New terms: airlock, classify, transient, AbandonedWork, abandonAfter, onExit, liveOps, yieldNow, pre-flight command, agent guide, exception list \| DL-16 to DL-23 \|  
\| G8 \| Platform-conventions rows with IDs and checks (\`phase3/G8-platform-conventions.md\`, written in parallel) \| DL-25 \|  
\| R1 \| \*\*Done in pass 2 (\`R1.md\`).\*\* Was: RISK-02 mitigation (join \+ \`abandonAfter\`, not "timeout resolves while work continues"); RISK-03 (\`yieldNow\`, \`loop-checks-signal\`); RISK-05 (fewer adapters); new risks: default transient retry on non-idempotent calls; fully automatic migration; classifier ageing \| DL-16, DL-17, DL-19, DL-24 \|  
\| R5 \| Rebuild. Pass 2 adds: D-14 closed by DL-05; D-05, D-24, D-25, D-27, D-28, D-33, D-34, D-35, D-44, D-54 to D-62, D-63, D-64 changed (\`../recipes-plan.md\` §6). Was: D-14, D-57, D-37, D-04, D-38, D-03, D-25, D-39, D-42, D-36, D-26, D-59 premises changed (see \`D1-addendum-2.md\` section 3\) \| all \|  
\| Phase 2 API specs \| \`core\` (scope options, \`airlock\`, \`yieldNow\`, \`AbandonedWork\`, \`liveOps\`, precedence), \`lint\` (new rules, names, severities, borrowed sets), \`codemod\` (fully automatic), \`adapter-kysely\` / \`adapter-drizzle\` / \`adapter-sql-common\` (superseded), \`adapter-lambda\` / \`adapter-workers\` / \`adapter-node\` (\`require-abandon-after\`, \`onExit\` name clash), options-last pass on all \| DL-15 to DL-25 \|  
\| CONVENTIONS.md \| Add the airlock convention (both directions, recipes only), scope options, the meta-rule; mark every adapter package and its proposals (N-C07-01..06) as recipe content; note the retired word \| DL-05, DL-12, DL-16, DL-18 \|  
\| G0 Index \| Pass 2 adds: D1 status "DL-01 to DL-05 confirmed, DL-10 to DL-25 decided, DL-06 to DL-09 proposed"; S4 stage loses adapters; agenda item 6 unchanged \| DL-05 \|  
\| \`phase3/lint-and-tooling-plan.md\`, \`migration-automatic.md\`, \`G8-platform-conventions.md\` \| Replace \`DL-next-x\` (D1 §2.1); apply \`../recipes-plan.md\` §4 (migration rows), §5 (lint rows); G8 V-rows on adapter files now apply to recipe code \| DL-05 \|  
\| Phase 2 API specs \`adapter-\*\` \| Superseded as packages (pass 2); not edited; their rules and statements become recipe tests (\`../recipes-plan.md\` §3) \| DL-05 \|  
\| Ledgers \| Behaviour \`beTarget\` re-spelling (260 statements); conversion rows naming removed packages (216 ids); disposition \`adapter\` (661 ids, Q-P3-18) \| DL-05 \|

\#\# New open questions (all files)

\| ID \| Question (short) \| In \|  
\|---\|---\|---\|  
\| Q-P3-01 \| QG-14 mandatory vs last in the order: which wins in a collision? \| G1 \|  
\| Q-P3-02 \| Which remaining adapters stay packages, which become airlock recipes? \| G1 \|  
\| Q-P3-03 \| Where does \`transaction(body)\` live without a SQL adapter? \| G1, G3 \|  
\| Q-P3-04 \| One name per lint rule: voice names vs \`phase2/api/lint.md\` names \| G1, G3 \|  
\| Q-P3-05 \| Severities the voice session did not state \| G1, G3, G6 \|  
\| Q-P3-06 \| How does an op get its name for automatic spans? \| G1, G3 \|  
\| Q-P3-07 \| Do the new core exports fit the ≤ 60 budget (draft QG-01)? \| G1 \|  
\| Q-P3-08 \| Default transient retry policy in numbers; opt-out \| G3 \|  
\| Q-P3-09 \| What counts as "known safe to repeat" for \`airlock-transient-safe\`? \| G3 \|  
\| Q-P3-10 \| Ready classifiers: recipe only, or importable? \| G3 \|  
\| Q-P3-11 \| \`onExit\` means two things (\`scope\` option vs \`runMain\` callback) \| G3 \|  
\| Q-P3-12 \| Does a worse "after" number or a failing original test fail the migration? \| G3, G6 \|  
\| Q-P3-13 \| QS-04 1.3× on 500 ops vs QG-05 draft 2× vs CC-09 1,000-op fixture \| G6 \|  
\| Q-P3-14 \| Inbound form of \`airlock()\`, or inbound recipes on \`run\`/\`settle\`/\`scope\` only? (pass 2\) \| G2, G3 \|  
\| Q-P3-15 \| Type-only helper for exhaustive failure maps in core, or one per recipe? (pass 2\) \| G2, G3, recipes-plan \|  
\| Q-P3-16 \| React: what replaces \`useOp\`? (pass 2\) \| G1, G2 \|  
\| Q-P3-17 \| How \`require-abandon-after\` finds hard-deadline edges in user-owned recipes (pass 2\) \| G1, G2, G3, G6 \|  
\| Q-P3-18 \| Rename the conversion disposition \`adapter\` (661 ids)? (pass 2\) \| recipes-plan \|  
\| Q-P3-19 \| SQL: deadlock/serialisation transient only at transaction level? (pass 2\) \| G1, G3, R1 \|  
\| Q-P3-20 \| Does "adapter" join the banned-word list? (pass 2\) \| G3, D1 \|  
\| Q-P3-21 \| Recipe pins: who bumps, how often; version stamp per recipe? (pass 2\) \| G3, G6, R1 \|

Closed in pass 2 by DL-05: Q-P3-02, Q-P3-03, Q-P3-10 (and, in \`migration-automatic.md\`, Q-MIG-02 and Q-MIG-06).

\#\# Best practices and caveats (to discuss)

\- BP-01 Successor files next to a Drive master. Source type: own rule (G0: Google Drive is the only master copy, docs are edited in place). Caveat: publishing Markdown successors creates two copies until the Drive docs are replaced or marked superseded. Question: do these files replace the Google Docs in Drive, or are the Google Docs updated from them?  
\- BP-02 "DL-next-x" was a placeholder numbering. Source type: own analysis. Done in pass 2 for G1, G3, G6 and this file (D1 §2.1 has the mapping). Caveat: the other phase 3 documents and the Drive addendum still use the placeholders; a search for \`DL-next-\` finds them.  
\- BP-03 Parallel phase 3 documents. Source type: own analysis. Caveat: \`phase3/G8-platform-conventions.md\`, \`phase3/lint-and-tooling-plan.md\` and \`phase3/migration-automatic.md\` were being written while these files were; they were not available to cross-check. Rule names, rule IDs and the migration design must be reconciled against G1 §1.2 and G3 CC-17 to CC-20 once all are done.  
\- BP-04 The Q-P3 series is new. Source type: own analysis. Caveat: the questions are not yet in \`reconcile/questions.json\` or R5; they need registering at the next R5 rebuild.  
\- BP-05 Successors pile up. Source type: own rule (G0: Drive is the master). Caveat: D1, G1, G2, G3, G6 and R1 now exist as Markdown successors while the Drive Google Docs are older. The question of BP-01 is now urgent: replace the Drive docs from these files in one pass, or keep editing two copies.

\#\# Pass 3 — arc42 review part 2 (voice, evening 29 Nov; applied in chat 20:30)

Source: \`VOICE-DECISIONS-2026-11-29.md\` §5. Backups of the pass-2 versions: \`phase3/.{G1,G2,G3,G6,D1,R1}.pre-review2.md\`.

\- \*\*G1:\*\*  
  \- All quality goals agreed: QG-04, \-08, \-09, \-05, \-01, \-06, \-13 move from "draft" to a new §1.2.3, "agreed in the evening review".  
  \- QG-07 is retired: merged into QG-00's enforcement.  
  \- New \*\*QG-15 Effect parity by default\*\*; its priority position is open (Q-P3-22).  
  \- QG-03.4 incremental migration with a temporary bridge.  
  \- QG-09: the Effect comparison moves to a separate public benchmark repo.  
  \- Constraints C-01..C-13 confirmed. D-13 is decided (Node ≥ 24). D-18 is decided (MIT, exception to ST-24). C-03 is sharpened to the WinterTC MCWA. C-06 gets the publishing rules.  
  \- Parity table changes:  
    \- never-throws \`run\`;  
    \- abort default;  
    \- wire matches Layer (lazy, typed build failures);  
    \- retry defaults match Effect;  
    \- \`deferred\` dropped;  
    \- \`fromPromise\` dropped;  
    \- new kit and CLI rows.  
  \- New questions Q-P3-22 and Q-P3-23. BP-07 rewritten; BP-09 added.  
\- \*\*D1:\*\*  
  \- DL-06, DL-08 and DL-09 confirmed.  
  \- DL-07 superseded by DL-27. DL-11 superseded by DL-28.  
  \- New §2a with DL-26 to DL-40.  
  \- §3 and §4 updated: D-13, D-18 and Q-C09-04 closed; D-63 re-decided.  
  \- BP-06 added.  
\- \*\*G2:\*\*  
  \- §3 confirmed, with the Effect-border paragraph.  
  \- §3.2 interfaces:  
    \- \`run\` never throws;  
    \- airlock-only input;  
    \- telemetry span on the context;  
    \- \`using\` lint;  
    \- streams.  
  \- §4 confirmed, plus parity, native-first and adoption rows.  
  \- §5.1 changes:  
    \- core drops \`runOrThrow\` and \`fromPromise\`;  
    \- \`onExit\` is explicit, with abort as the default;  
    \- wire is lazy and matches Layer;  
    \- schedule defaults match Effect;  
    \- sync drops \`deferred\`;  
    \- \`@better-effect/codemod\` becomes \`@better-effect/cli\`;  
    \- new \`@better-effect/kit\`.  
  \- §5.2 concurrency, op and context rows updated.  
  \- RT-01 marked "presented, not confirmed", with the comparison. RT-02 and RT-04 updated.  
  \- New question Q-P3-24.  
\- \*\*G3:\*\*  
  \- CC-01: never throws.  
  \- CC-02: the wait wording.  
  \- CC-04: DL-08 confirmed.  
  \- CC-05: the floor question is closed.  
  \- CC-06: retry defaults.  
  \- CC-11, CC-12, CC-13: status.  
  \- CC-15: the evening defaults.  
  \- CC-19: abort default and the \`explicit-scope-exit\` rule.  
  \- CC-20: rules 9 to 11 (incremental, CLI and harness loop, parity).  
  \- New question Q-P3-25 (R6 import at section 8).  
\- \*\*G6:\*\*  
  \- Status note updated; the tree gains QG-15 and moves QS-39 to QG-00.  
  \- QS-16, QS-18 and QS-29 updated.  
  \- The draft scenarios become agreed. QS-37 is changed to drop the comparison against Effect's own benchmarks.  
  \- New QS-42 (parity audit), QS-43 (incremental migration) and QS-44 (fresh-agent first op).  
  \- Q-P3-13 partly answered.  
\- \*\*R1:\*\* RISK-02 wording; new RISK-15 (reversals ripple downstream) and RISK-16 (parity copies rough edges).  
\- \*\*New documents:\*\*  
  \- \`phase3/effect-deviations.md\`: DV-01..DV-33, with an "enforced by" column, a matched-by-design list, a propagation list with counts, and the re-check questions for D-61, D-04 and DL-16.  
  \- \`phase3/runtime-compat-matrix.md\`: features F-01..F-18 × 11 targets, gaps G-01..G-11 with fallbacks, checks CK-01..CK-05, and questions Q-P3-26..28.  
\- \*\*Not yet propagated (next "do it" pass; listed in \`effect-deviations.md\` §3):\*\*  
  \- the lint plan;  
  \- the migration doc;  
  \- G8 conventions;  
  \- the API specs;  
  \- the behaviour spec (14 join statements back to abort; the defect statements);  
  \- ledgers and conversion bundles;  
  \- R5.

\#\# Pass 4 — arc42 review part 3 (voice, 29 Nov late evening \+ 30 Nov; applied in chat 30 Nov)

Source: \`VOICE-DECISIONS-2026-11-29.md\` §6. Base: the H6 state (propagation pass done). Backups: \`phase3/.{G1,G2,G3,D1}.pre-pass4.md\`, \`.G8.pre-pass4.md\`, \`.effect-deviations.pre-pass4.md\`.

\- \*\*D1:\*\* new §2b, DL-41 to DL-63; §3 lists what is closed and what is still open.  
\- \*\*G1:\*\*  
  \- QG-15 placed third.  
  \- New §1.2.6 MoSCoW tiers (the tier assignment is a draft: Q-P3-38).  
  \- QG-06: 0.x until the user declares readiness.  
  \- Q-P3-01, Q-P3-22 and Q-P3-23 closed.  
  \- \`suppressed\` → \`errors\`.  
\- \*\*G2:\*\*  
  \- RT-01 to RT-06 confirmed, with details.  
  \- §7 confirmed: one process-main recipe; \`onShutdown\`; eager wire; the shim on Fastly and Akamai; the Akamai limited tier; the React decision.  
  \- Core row: \`unwrap\`, \`any\`, one \`Result\`, op named at definition, \`name\` discriminant.  
  \- Q-P3-16 and Q-P3-24 closed.  
\- \*\*G3:\*\*  
  \- CC-01 to CC-20 marked confirmed, with the decisions:  
    \- \`errors\`;  
    \- \`consistent-dep-names\`;  
    \- the \`idempotent\` type;  
    \- op naming;  
    \- "adapter" banned;  
    \- C1–C4;  
    \- \`better-effect check\` with batches of about 10;  
    \- 0.x;  
    \- Renovate;  
    \- airlock retry numbers and the \`transient\` flag;  
    \- SQL deadlock at transaction level;  
    \- the website rules page;  
    \- \`onShutdown\`;  
    \- the migration test policy and the general rule "behaviour never changes".  
\- \*\*G6:\*\* QS-45 to QS-48 added; \`suppressed\` wording replaced.  
\- \*\*R1:\*\* RISK-17 added (large re-spellings).  
\- \*\*G8 conventions:\*\*  
  \- §3b now holds the R6 import, EA-01 to EA-15 (code-level rules with checks; service-level rules dropped).  
  \- §3c adds PC-117 MoSCoW, PC-118 naming C1–C4 and PC-119 \`onShutdown\`.  
  \- C1–C4 are marked decided.  
\- \*\*Deviations table:\*\*  
  \- DV-02 is now matched (Effect v4's Cause is a flat list).  
  \- DV-04 reworded.  
  \- DV-10, DV-11 and DV-14 decided.  
  \- New DV-34 to DV-38: the failed build is not cached; \`name\` instead of \`\_tag\`; \`unwrap\`; ops named at definition; the \`idempotent\` type.  
  \- §4 marked decided.  
