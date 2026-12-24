export const EFFECT_A = [
  "import { Effect, pipe } from 'effect';",
  'export const load = (id: string) =>',
  '  pipe(',
  '    Effect.tryPromise({ try: () => fetch(id), catch: (e) => new Error(String(e)) }),',
  '    Effect.map((r) => r.status),',
  '  );',
  'export const main = Effect.gen(function* () {',
  "  const s = yield* load('x');",
  '  return s + 1;',
  '});',
  'export const go = () => Effect.runPromise(main);',
  '',
].join('\n');

export const EFFECT_B = [
  "import { Effect } from 'effect';",
  'export const plain = () => Effect.runPromise(Effect.succeed(1));',
  '',
].join('\n');

export const AFTER_B = [
  "import { op, run, unwrap } from '@better-effect/kit/core';",
  "export const plain = () => run(op('b_L2')(async () => 1), {}).then(unwrap);",
  '',
].join('\n');
