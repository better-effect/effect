export const lines = (...rows: string[]): string => rows.join('\n');
export const source = (...rows: string[]): string =>
  lines(
    "import { op, race } from '@better-effect/core';",
    "const loadUser = op('loadUser')(async () => 'ann');",
    ...rows,
  );
export const SLEEP_OP =
  "const sleepOp = (ms: number) => op('sleepOp')(async (ctx) => ctx.sleep(ms));";
export const NAP = "const nap = op('nap')(async (ctx) => ctx.sleep(1_000));";
export const LIMIT = 'const LIMIT = 5;';
export const LIMIT_NAP = "const nap = op('nap')(async (ctx) => ctx.sleep(LIMIT * 1_000));";
export const INLINE_NAP = "op('nap')(async (ctx) => { await ctx.sleep(250); })";

export const HELPER_RACE = source(SLEEP_OP, 'export const out = race([loadUser, sleepOp(5_000)]);');
export const COMPUTED_RACE = source(LIMIT, LIMIT_NAP, 'export const out = race([loadUser, nap]);');
