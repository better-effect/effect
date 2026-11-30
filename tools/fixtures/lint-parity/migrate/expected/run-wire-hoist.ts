import { op, provide, run } from '@better-effect/core';
import { wire } from '@better-effect/wire';
declare const main: unknown;
declare const impl: unknown;

const plain = { store: () => impl };
const plainWiring = wire(plain, { retryFailedBuild: false });
// oxfmt-ignore
export const exit = await run(op('run_wire_hoist_L6')(async ({ use }) => use(provide(main, await use(plainWiring.deps)))), {});
