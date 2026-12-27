/**
 * @better-effect/core/types — the inferred helper types of core (API spec, 1 Dec 2026).
 *
 * Decided 1 Dec (DL-90, Q-P3-47): the core export cap (QG-01: 60) counts runtime exports plus the
 * hand-written types a user writes (32 + 21 = 53, "about 52" in the decision); the helper types
 * that the compiler infers in signatures move to this subpath. They are declared in `core.d.ts`
 * (one spec file per package) and re-exported here; the package's main entry does not export them.
 * The list below applies the rule "computed or inferred, not written by users"; it was drawn up by
 * the text pass of 1 Dec, not by the user (review welcome).
 */
export type {
  AnyOp, ValueOf, ErrorOf, Deps, SpecErrors, SpecDeps, RunArgs,
  FailureClass, TransientClass, TransientAirlockOptions, NoRetryAirlockOptions, Airlock,
  NamedErrorConstructor, ReturnedValue, ReturnedError, ReturnedDeps, NameOf, UnknownTags,
  HandlerReturn, ValueHandlers, Recovered, OpCollection, MemberOf, Intersect, DepsOfAll, ValuesOf, ResultsOf,
} from "./core.js";
