const PREAMBLE: readonly string[] = [
  "import * as core from '@better-effect/core';",
  "import { op, run, settle } from '@better-effect/core';",
  'declare const ready: boolean;',
  'declare const cached: number | undefined;',
  'declare const total: number;',
  'declare function done(value: number): void;',
  'declare function save(x: number): Promise<void>;',
  'declare const job: Parameters<typeof run>[0];',
  'declare const replacement: { use: (n: number) => Promise<void> };',
  'type Builder = (name: string) => (body: (c: { use: (n: number) => Promise<void> }) => Promise<void>) => void;',
  'export const sub = op()(async () => 1);',
];

export const compoundSource = (...lines: readonly string[]): string =>
  [...PREAMBLE, ...lines].join('\n');
