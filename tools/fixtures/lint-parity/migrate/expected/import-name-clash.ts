import { run as runOp, unwrap } from '@better-effect/core';

declare const double: (n: number) => unknown;

export const run = (n: number) => runOp(double(n), {}).then(unwrap);
