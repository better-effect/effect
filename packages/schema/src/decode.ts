// decode: a Standard Schema validator as an op.
import { op } from "@better-effect/core";
import type { Op } from "@better-effect/core";
import { assertStandard, parseError, untilAborted } from "./internal.ts";
import type { ParseError } from "./parse-error.ts";
import type { InferOutput, StandardSchema } from "./types.ts";

export type Decoder<Out> = (input: unknown) => Op<Out, ParseError>;

export function decode<S extends StandardSchema>(
  schema: S,
): Decoder<InferOutput<S>> {
  assertStandard(schema, "decode");
  return (input) =>
    op<{ errors: ParseError }>("decode")(async (ctx) => {
      // The validator is read when the op runs, so a replaced `validate` is the one called.
      const result = await untilAborted(
        ctx.signal,
        schema["~standard"].validate(input),
      );
      if (result.issues !== undefined) {
        return ctx.fail(parseError(result.issues));
      }
      return result.value as InferOutput<S>;
    });
}
