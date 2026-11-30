// encode and codec.
import { op } from "@better-effect/core";
import type { Op } from "@better-effect/core";
import { assertStandard, parseError, untilAborted } from "./internal.ts";
import type { ParseError } from "./parse-error.ts";
import type {
  InferInput,
  InferOutput,
  StandardIssue,
  StandardSchema,
} from "./types.ts";

export type Encoder<In, Out> = (value: Out) => Op<In, ParseError>;

type EncodeFn = (value: unknown) => unknown;

// Pairs a codec with its function; the validator itself is shared, so decode keeps working.
const encoders = new WeakMap<object, EncodeFn>();

export function codec<S extends StandardSchema>(
  schema: S,
  encodeWith: (value: InferOutput<S>) => InferInput<S> | Promise<InferInput<S>>,
): StandardSchema<InferInput<S>, InferOutput<S>> {
  assertStandard(schema, "codec");
  const paired: StandardSchema<InferInput<S>, InferOutput<S>> = {
    "~standard": schema["~standard"] as StandardSchema<
      InferInput<S>,
      InferOutput<S>
    >["~standard"],
  };
  encoders.set(paired, encodeWith as EncodeFn);
  return paired;
}

interface BackwardPayload {
  readonly value: unknown;
  readonly issues: readonly {
    readonly path?: readonly PropertyKey[];
    readonly message?: unknown;
    readonly code?: unknown;
  }[];
}
type BackwardRun = (
  payload: { value: unknown; issues: never[] },
  context: { direction: "backward"; async: boolean },
) => BackwardPayload | Promise<BackwardPayload>;

// A zod schema runs its codecs backwards when asked through its own `_zod.run`; no import of zod is needed.
function backwardRun(schema: StandardSchema): BackwardRun | undefined {
  if (schema["~standard"].vendor !== "zod") return undefined;
  const internals: unknown = Reflect.get(schema, "_zod");
  if (typeof internals !== "object" || internals === null) return undefined;
  const run: unknown = Reflect.get(internals, "run");
  return typeof run === "function"
    ? (run.bind(internals) as BackwardRun)
    : undefined;
}

// Raw zod issues carry no final message yet: say what went wrong from the issue code.
function readable(raw: BackwardPayload["issues"]): StandardIssue[] {
  return raw.map((issue) => ({
    message:
      typeof issue.message === "string"
        ? issue.message
        : typeof issue.code === "string"
          ? `Invalid input (${issue.code})`
          : "Invalid input",
    path: issue.path ?? [],
  }));
}

export function encode<S extends StandardSchema>(
  schema: S,
): Encoder<InferInput<S>, InferOutput<S>> {
  assertStandard(schema, "encode");
  return (value) =>
    op<{ errors: ParseError }>("encode")(async (ctx) => {
      const own = encoders.get(schema);
      if (own !== undefined) {
        return (await untilAborted(ctx.signal, own(value))) as InferInput<S>;
      }
      const backward = backwardRun(schema);
      if (backward !== undefined) {
        const payload = await untilAborted(
          ctx.signal,
          backward(
            { value, issues: [] },
            { direction: "backward", async: true },
          ),
        );
        if (payload.issues.length > 0) {
          return ctx.fail(parseError(readable(payload.issues)));
        }
        return payload.value as InferInput<S>;
      }
      // No encode and no codec: the value is validated and passed on unchanged (open question, see the task file).
      const result = await untilAborted(
        ctx.signal,
        schema["~standard"].validate(value),
      );
      if (result.issues !== undefined) {
        return ctx.fail(parseError(result.issues));
      }
      return value as unknown as InferInput<S>;
    });
}
