# Phase 3 summary: quality goals, conventions, lint, automatic migration (29 Nov 2026)

Executed from the voice brief "better-effect: text-chat to-do from voice (29 Nov 2026)". User decisions: `VOICE-DECISIONS-2026-11-29.md`. Nothing beyond those decisions was decided; every new gap is an open question below.

## Outputs (Drive folder Better-effect/phase3, and job-state `phase3/`)

| File | What it is |
|---|---|
| `VOICE-DECISIONS-2026-11-29.md` | The user's voice decisions, authoritative source for this phase |
| `arc42/G1.md` | Successor of G1: parity table, QG-00…QG-14 (7 agreed, 8 draft), the 7 correctness guarantees, meta-rule, stakeholders, constraints C-01…C-13 |
| `arc42/G3.md` | Successor of G3: CC-01…CC-16 updated, new CC-17 Airlocks, CC-18 Enforcement model, CC-19 Structured-concurrency options, CC-20 Migration from Effect |
| `arc42/G6.md` | Successor of G6: quality tree QG-00…QG-14, scenarios QS-01…QS-40 |
| `arc42/D1-addendum-2.md` | 14 decision rows (DL-next-c…p) for the voice decisions, plus R5 impact |
| `arc42/CHANGES.md` | What changed vs the Drive Google Docs, follow-ups |
| `G8-platform-conventions.md` | QG-14: W3C TAG design principles as 65 rules + 10 of ours, each with an ID and a check; 36 violations in the current API specs with fixes |
| `lint-and-tooling-plan.md` | Rstack tooling verified; 51-rule lint catalogue with agent-facing messages; borrowed rule sets; one pre-flight command; presets |
| `migration-automatic.md` | Fully automatic Effect → better-effect migration: 100 groups, 13,139 of 13,139 code rows automated by default, BYO-package mode, report, check, before/after harness, Stripe router as first sample |

## Key findings
- **Rslint** (`@rslint/core` 0.10.1, MIT) hosts our syntax rules, unicorn and 68/71 typescript-eslint strict rules, but its JS-plugin rules get no type information yet. Plan: tsc → Rslint → small typescript-eslint pass for 4 type-aware rules → whole-program checks, one command, one-line findings with the fix.
- **Rstest** 0.12.6 (MIT) covers what we need (per-test signal, fake timers, `using`, coverage). Bun/Deno as runtimes are undocumented.
- **API specs break the conventions in 36 places**, e.g. 12 members take `signal` positionally, `scope` has no options parameter yet, `semaphore(5)` vs `channel({ capacity })`, abbreviations, one word with two meanings (`drain`, `settle`).
- **Migration**: behaviour differences from Effect's defaults (sequential collections, race = first success, children stopped at parent exit, timeout waits for cleanup) are written out explicitly so migrated code behaves the same; three ledger errors found (FIX-MIG-01…03). Stripe router: 182 uses of 56 Effect APIs; today's tool would leave 57 guided, the new design 0. Indicative baseline: bundle 132,572 B min / 35,699 B gz, 30/30 tests, tsc 1.09 s check (Node 22 run; not admissible, needs Node 24).

## Open questions from this phase (to add to R5)

### User choices with a recommendation
| ID | Question | Recommended |
|---|---|---|
| C1 | Factory naming: bare nouns `channel()`, `create…` prefix, or classes with `new` | bare nouns |
| C2 | Abbreviations allowed besides `ms` | short reviewed list (`op`, `deps`, `db`, `err`); initialisms are not abbreviations |
| C3 | Timestamps: epoch ms numbers, `Date`, or both | epoch ms numbers (fixes CONVENTIONS "timestamps Date" conflict) |
| C4 | Failure discriminant: `_tag` (on our banned list), platform `name`, or `kind` | `name` (large cost, stated in G8) |
| Q-LT-01 | Lint naming: all `no-…` or the voice names (`forward-signal`, `require-using`, `name-your-ops`) | voice names |
| Q-LT-02 | Ship the extra typescript-eslint pass for type-aware rules now | yes |
| Q-LT-04 | D-37 "5 rules in recommended" superseded by the 43-rule recommended preset (meta-rule) | yes |
| Q-LT-09 | Exact pins for pre-1.0 tools, stay on Rstest 0.12 until 1.0 | yes |
| Q-MIG-01 | Migration preserves Effect's runtime defaults explicitly, or adopts ours | preserve |
| Q-MIG-03 | SQL default: Kysely or Drizzle | Kysely (Drizzle for D1/Durable Objects) |
| Q-MIG-05 | Untyped errors: `UnknownFailure` or defect | `UnknownFailure` |
| Q-MIG-07 | Transitive Effect dependency: fail the check or warn | per file |
| Q-MIG-10 | Durable workflows default: DBOS | per file |

### Gaps found while writing (full text in each file)
- Q-P3-01…14 (arc42): QG-14 "mandatory" vs last in priority; which adapters remain after airlocks; `transaction(body)`; lint name clashes; missing severities; how an op gets its span name (`traced` vs automatic); `onExit` already used by `runMain`; type-check budget numbers disagree (1.3× / 2×, 500 / 1,000 ops); airlock defaults and "known safe to repeat"; classifier recipes vs importable; migration pass threshold; 60-export budget.
- Q-LT-01…12 (lint/tooling), Q-PC-01 (`mapOp` contracts, API review), Q-MIG-01…11 (migration).

## Still to discuss with the user
1. The draft quality goals: QG-04, QG-08, QG-09, QG-05, QG-01, QG-06, QG-07, QG-13.
2. The choices above (C1–C4, Q-LT, Q-MIG).
3. R5 decisions, starting with D-01 (`settle`: recommended `use(settle(x))`).
4. Then propagate into the API specs: the 36 convention fixes, `airlock`, `scope(fn, { onExit, abandonAfter })`, `yieldNow`, `liveOps`, lint catalogue, codemod P-01…P-14, ledger fixes FIX-MIG-01…03.

## Best practices and caveats (to discuss)
- Treat every number from this phase as indicative until re-run on Node 24 with pinned tools (source type: own caveat; the workspace runs Node 22.23.5).
- Re-test Rslint type information on every release; the lint-engine split exists only because of that gap (source type: finding this session).
- Keep user decisions in one authoritative file per session (`VOICE-DECISIONS-…`) so agents cannot drift (source type: own working practice).
