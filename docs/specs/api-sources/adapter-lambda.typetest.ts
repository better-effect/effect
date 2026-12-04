// @better-effect/adapter-lambda — compile-time fixtures, checked against @types/aws-lambda.
import type { Handler, Context } from "aws-lambda";
import { NamedError, type Op } from "./core.js";
import { lambdaHandler, LAMBDA_DEFAULTS, type LambdaContext } from "./adapter-lambda.js";

class Gone extends NamedError("Gone")<{ id: string }> {}
type Deps = { url: string };
declare const work: (n: number) => Op<string, Gone, Deps>;
declare const needsOther: Op<string, never, { db: string }>;

// The result is assignable to the community Handler type; its Context fits our structural one.
const h = lambdaHandler({ deps: (): Deps => ({ url: "x" }), handle: (n: number) => work(n) });
const asHandler: Handler<number, string> = h;
void asHandler;
declare const ctx: Context;
const lc: LambdaContext = ctx;
void lc;

// onFailure receives the typed failure and must return the handler's output type.
lambdaHandler({ deps: (): Deps => ({ url: "x" }), handle: (n: number) => work(n), onFailure: (e) => e.id });
// @ts-expect-error onFailure must return a string here
lambdaHandler({ deps: (): Deps => ({ url: "x" }), handle: (n: number) => work(n), onFailure: (e) => e.id.length });

// Ops must be satisfiable by the built deps.
// @ts-expect-error `db` is not a built dep
lambdaHandler({ deps: (): Deps => ({ url: "x" }), handle: () => needsOther });

const m: 1000 = LAMBDA_DEFAULTS.deadlineMarginMs;
void m;
