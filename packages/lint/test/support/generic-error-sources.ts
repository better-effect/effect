import type { ValidCase } from '../harness.ts';

export const lines = (...rows: string[]): string => rows.join('\n');

export const SAMPLE_FILE = 'src/sample.ts';

export const OP = "import { op } from '@better-effect/core';";

export const PLAIN_THROW = lines('export function check() {', "  throw new Error('x');", '}');

export const OP_BODY_THROW = lines(
  OP,
  "export const check = op()(async () => { throw new Error('x'); });",
);

export const DEC = 'declare const dec: (value: unknown) => (...args: unknown[]) => void;';

export function accepted(
  scenario: string,
  code: string,
  filename: string = SAMPLE_FILE,
): ValidCase {
  return { name: `[no-generic-error] ${scenario}`, code, filename };
}

export const FAILED_CLASS = (base: string): string => `export class Failed extends ${base} {}`;

export const KERNEL_SCOPE_FILE = 'packages/kernel/src/scope.ts';
export const KERNEL_OPTIONS: unknown[] = [{ kernelDirs: ['packages/kernel'] }];
