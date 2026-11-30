import type { Deps, ErrorOf } from '@better-effect/core';
import { op, resource, settle, shield } from '@better-effect/core';
// oxfmt-ignore
export const cleaned = op<{ errors: ErrorOf<typeof makeTemp> | ErrorOf<ReturnType<typeof write>>; deps: Deps<typeof makeTemp> & Deps<ReturnType<typeof write>> & Deps<ReturnType<typeof removeDir>> }>('cleaned')(async ({ use }) => {
  await using dir = await use(resource(makeTemp, async (dir2) => { void await use(settle(shield(removeDir(dir2)))); }));
  return await use(write(dir.value));
});
