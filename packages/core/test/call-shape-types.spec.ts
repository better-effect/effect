import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { COMPILE_TIMEOUT_MS, compileScratch } from '../../kernel/test/support/scratch-compile.ts';
import type { ScratchProject } from '../../kernel/test/support/scratch-compile.ts';

const CORE_DIR = fileURLToPath(new URL('..', import.meta.url));
const REPOSITORY_DIR = join(CORE_DIR, '..', '..');
const SCRATCH_PROJECT: ScratchProject = {
  scratchRoot: join(CORE_DIR, 'node_modules'),
  typetestConfigPath: join(CORE_DIR, 'test', 'tsconfig.typetest.json'),
  baseConfigPath: join(REPOSITORY_DIR, 'tsconfig.base.json'),
  tscPath: join(REPOSITORY_DIR, 'node_modules', 'typescript', 'lib', 'tsc.js'),
};

describe('core/call-shape-types', () => {
  it(
    '[CST-01] an op call takes one object, and deps are required when the op needs some @DL-136',
    () => {
      const source = `
import type { Op } from '../../src/index.ts';
interface Db { query: (sql: string) => string }
interface User { name: string }
interface NotFound { readonly name: 'NotFound' }
declare const loadUser: (id: string) => Op<User, NotFound, { db: Db }>;
declare const db: Db;
declare const signal: AbortSignal;
loadUser('1')({ deps: { db } });
loadUser('1')({ deps: { db }, signal });
loadUser('1')();
loadUser('1')({ deps: { db }, signal }, { signal });
`;
      expect(compileScratch(SCRATCH_PROJECT, source).codes).toStrictEqual(['TS2554', 'TS2554']);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[CST-02] a hand-written one-object function is an op @DL-136',
    () => {
      const source = `
import type { CallOptions, Op, Result } from '../../src/index.ts';
type Deps = { n: number };
type Plain = (options: CallOptions<Deps> & { readonly deps: Deps }) => Promise<Result<number, never>>;
type Other = (options: CallOptions<Deps> & { readonly deps: Deps }) => Promise<Result<number, never>>;
const hand: Plain = async (options) => ({ kind: 'ok', value: options.deps.n + 1 });
const assigned: Op<number, never, Deps> = hand;
declare const other: Other;
const fromOther: Op<number, never, Deps> = other;
const back: Other = fromOther;
void assigned;
void back;
`;
      expect(compileScratch(SCRATCH_PROJECT, source)).toStrictEqual({ status: 0, codes: [] });
    },
    COMPILE_TIMEOUT_MS,
  );
});
