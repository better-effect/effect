export const lines = (...rows: string[]): string => rows.join('\n');

export const inOp = (...rows: string[]): string =>
  lines(
    "import { op } from '@better-effect/core';",
    'export const load = op()(async ({ use }) => {',
    ...rows.map((row) => `  ${row}`),
    '});',
  );

export const CLASSIFY = 'declare function classify(thrown: unknown): never;';
export const DIRECT_IN_OP: string = inOp('await Promise.allSettled([use(read)]);');
