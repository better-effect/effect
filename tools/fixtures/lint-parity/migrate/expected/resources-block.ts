import type { Deps, ErrorOf } from '@better-effect/kit/core';
import { op, resource } from '@better-effect/kit/core';
// oxfmt-ignore
export const seeded = op<{ errors: ErrorOf<typeof makeTemp> | ErrorOf<ReturnType<typeof write>>; deps: Deps<typeof makeTemp> & Deps<ReturnType<typeof write>> }>('seeded')(async ({ use }) => {
  await using dir = await use(resource(makeTemp, (dir2) => { rm(dir2); }));
  const file = join(dir.value, 'secret.txt');
  return await use(write(file));
});
