import type { Deps, ErrorOf } from '@better-effect/kit/core';
import { op } from '@better-effect/kit/core';
// oxfmt-ignore
export const h = op<{ errors: ErrorOf<ReturnType<typeof sink>>; deps: Deps<ReturnType<typeof sink>> }>('h')(async ({ use, now }) => {
  const out = await use(sink({ ms: (now()) - 5 }));
  return out;
});
