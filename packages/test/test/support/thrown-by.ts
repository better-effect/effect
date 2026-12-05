import { op, run } from '@better-effect/core';

export async function thrownBy(thunk: () => unknown): Promise<unknown> {
  const outcome = await run(
    op('thrown-by')(() => Promise.resolve(thunk())),
    {},
  );
  return outcome.kind === 'defect' ? outcome.defect : undefined;
}
