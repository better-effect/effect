import { op, provide, run } from '@better-effect/kit/core';
import type { ErrorOf } from '@better-effect/kit/core';
import type { WireErrors } from '@better-effect/kit/wire';
import { wire } from '@better-effect/kit/wire';
declare const main: unknown;
declare const impl: unknown;

const plain = { store: () => impl };
const plainWiring = wire(plain, { onBuildFailure: 'keep' });
// oxfmt-ignore
export const exit = await run(op<{ errors: ErrorOf<typeof main> | WireErrors<typeof plain> }>('run_wire_hoist_L6')(async ({ use }) => use(provide(main, await use(plainWiring)))), {});
