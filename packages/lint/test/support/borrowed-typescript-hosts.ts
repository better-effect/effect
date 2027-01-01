import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Linter } from 'eslint';
import { isRecord } from '../../src/kit/ast.ts';

export const FLAT_ID = '@typescript-eslint/consistent-type-imports';
export const TYPESCRIPT_FILES = ['**/*.ts'];
export const TYPE_ONLY = "import { Foo } from './b.ts';\nexport const x: Foo = 1;\n";
export const TYPED = "import type { Foo } from './b.ts';\nexport const x: Foo = 1;\n";
export const VALUE_USE = "import { Foo } from './b.ts';\nexport const x = new Foo();\n";
export const FLOATING_PROMISES = [
  'export async function f(): Promise<void> {}',
  'f();',
  'void f();',
  '[1].forEach(async () => {});',
  '',
].join('\n');
export const VALID_PROMISES = [
  'export async function f(): Promise<void> {}',
  'await f();',
  '[1].forEach(() => {});',
  '',
].join('\n');
export const JS_EVAL = 'export const run = (source) => eval(source);\n';
export const SOURCES = { 'a.ts': TYPE_ONLY, 'b.ts': 'export type Foo = number;\n', 'c.ts': TYPED };
export const TSCONFIG = {
  compilerOptions: {
    strict: true,
    module: 'nodenext',
    allowImportingTsExtensions: true,
    noEmit: true,
  },
  include: ['*.ts'],
};

export const isLinterConfig = (value: unknown): value is Linter.Config => isRecord(value);

export function inScratch<T>(
  files: Readonly<Record<string, string>>,
  use: (folder: string) => T,
): T {
  const folder = mkdtempSync(path.join(tmpdir(), 'be-lint-type-imports-'));
  try {
    for (const [name, text] of Object.entries(files)) writeFileSync(path.join(folder, name), text);
    return use(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
