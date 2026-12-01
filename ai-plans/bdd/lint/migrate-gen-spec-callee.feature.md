# Feature: an op spec is never derived from a callee that is not (yet) an op (T-1580, gap G5)

Source: feedback-worker runs 1b and 3 (T-1500), `routes/feedback.ts` and `routes/reply.ts`: `yield* decodeFeedbackRequest(body)` gave `op<{ errors: ErrorOf<ReturnType<typeof decodeFeedbackRequest>>; deps: Deps<ReturnType<typeof decodeFeedbackRequest>> }>`, but the callee was still a plain function that returns an Effect. `Deps<...>` of it is `unknown`, which fails `OpSpec` (TS2344) and types the decoded value as `unknown`. Mirrored verbatim in `packages/lint/test/rules/migrate-gen-spec-callee.spec.ts` (header). The GREEN is T-1581.

Rule: `ErrorOf<ReturnType<typeof f>>` / `Deps<ReturnType<typeof f>>` is written only when `f` is, or will certainly become, an op. Otherwise the spec states what is known in plain words, or the site waits.
- Known to be an op: declared in the same file as `op(...)(...)` (or `op<S>(...)(...)`), or imported and listed in the option `opImports` (the CLI importer scan, T-1410, fills it with the LOCAL names this file binds to exports that already are `op(...)(...)`).
- Plain function with a declared return type `Effect.Effect<A, E, R>` and `R` equal to `never`: the errors entry is `E` written out; there is no deps entry (an op with no dependencies states none).
- Imported, `opImports` given, name not in it: nothing is known yet. No spec is written; the site reports `pendingCalleeSpec` and keeps its text, so a later pass (after the exporting module became an op) or the repair stage completes it.
- Imported, no `opImports` option at all: the rule has no cross-file knowledge (plain lint run), so it keeps today's `ReturnType<typeof f>` entries.
- Same-file plain function (arrow or function declaration) with no readable return type, with `R` other than `never`, or a bare parameter of an enclosing function used as the callee: nothing is known, `pendingCalleeSpec`.
- Out of scope, unchanged: a body-local closure (T-1395: no spec entry, the site still migrates and repair adds what tsc reports); member calls such as `svc.load()`; combinator calls.

New option of `migrate-gen`: `opImports?: string[]` (strings only, other shapes are a schema error). New message id `pendingCalleeSpec`: "The spec of this op depends on a callee that is not an op yet. Fix: none needed here; convert the callee first (or add its error type), then run this rule again."

Scenario (valid, pinned): `const decodeNote = op<{ errors: BadRequestError }>('decodeNote')(...)` and a generator that does `yield* decodeNote(body)` give the `ErrorOf/Deps<ReturnType<typeof decodeNote>>` spec.
Scenario (valid): an imported `decodeFeedbackRequest` listed in `opImports` gives the same entries.
Scenario (valid, pinned): the same import with no `opImports` option keeps the same entries.
Scenario (valid): a same-file `const decodeFeedback = (payload: unknown): Effect.Effect<Feedback, BadRequestError | ExternalServiceError> => ...` called by `yield*` and by `new ExternalServiceError()` in the generator gives `errors: BadRequestError | ExternalServiceError` (each class once) and no deps entry; the annotation itself is rewritten to `Op<...>` by the existing `autoEffectType` report.
Scenario (invalid): an imported callee with `opImports: []` (or a list without its name) reports `pendingCalleeSpec`, no fix.
Scenario (invalid): a same-file unannotated plain arrow callee reports `pendingCalleeSpec`, no fix.
Scenario (invalid): a same-file callee annotated `Effect.Effect<A, E, Clock>` (non-never `R`) reports `pendingCalleeSpec`, no fix.
Scenario (exceptional): a parameter of the enclosing function used as the callee (`(decode) => Effect.gen(function* () { return yield* decode(x); })`) reports `pendingCalleeSpec`, no fix.
Scenario (exceptional): once the callee is listed in `opImports` the pending site migrates on the next run (same text as the listed scenario above).

Unit tests are generated from this BDD description.
