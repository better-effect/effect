import { op, provide, run } from '@better-effect/core';
import type { ErrorOf } from '@better-effect/core';
import type { WireErrors } from '@better-effect/wire';
import { wire } from '@better-effect/wire';
declare const main: unknown;
declare const impl: unknown;

const plain = { store: () => impl, ...{ log: () => impl } };
const plainWiring = wire(plain, { retryFailedBuild: false });
// oxfmt-ignore
export const exit = await run(op<{ errors: ErrorOf<typeof main> | WireErrors<typeof plain> }>('run_factory_spread_L6')(async ({ use }) => use(provide(main, await use(plainWiring.deps)))), {});
