import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { repairLoop } from '../src/repair.ts';
import type { RepairResult } from '../src/repair.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  PIPELINE_TEST_TIMEOUT_MS,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const PRELUDE = [
  "import { Effect } from 'effect';",
  "import { recover } from '@better-effect/core';",
  "import type { Op } from '@better-effect/core';",
  '',
  'export class Boom {',
  "  readonly name = 'Boom';",
  '}',
  'export class Missing {',
  "  readonly name = 'Missing';",
  '}',
  'export class Late {',
  "  readonly name = 'Late';",
  '}',
  'export class Other {',
  "  readonly name = 'Other';",
  '}',
  'export class Gone {',
  "  readonly name = 'Gone';",
  '}',
  'declare const fanOut: (e: string) => Op<number[], Boom | Missing | Late, { fan: { go: number } }>;',
  'declare const lookup: (k: string) => Op<number[], Gone, { store: { get: number } }>;',
  '',
  'export const onBoom = (_: Boom) =>',
  '  Effect.gen(function* () {',
  '    return yield* Effect.fail(new Other());',
  '  });',
  '',
];

const SOURCE = [
  ...PRELUDE,
  'export const route = Effect.fn(function* (e: string) {',
  '  const routed = yield* fanOut(e).pipe(',
  "    Effect.catchTags({ Boom: (b) => onBoom(b), Missing: () => lookup('fallback') }),",
  '  );',
  '  return routed;',
  '});',
  '',
  'export const single = (e: string) =>',
  '  Effect.gen(function* () {',
  "    return yield* fanOut(e).pipe(Effect.catchTag('Boom', (b) => onBoom(b)));",
  '  });',
  '',
  'export const rescued = (e: string) =>',
  '  Effect.gen(function* () {',
  "    return yield* recover(fanOut(e), { Missing: () => lookup('fallback') });",
  '  });',
  '',
];

const LOCAL_SOURCE = [
  ...PRELUDE,
  'export const covered = (e: string) =>',
  '  Effect.gen(function* () {',
  "    const first = yield* lookup('first');",
  "    const again = () => lookup('again');",
  '    const routed = yield* fanOut(e).pipe(Effect.catchTags({ Missing: () => again() }));',
  '    return [...first, ...routed];',
  '  });',
  '',
  'export const uncovered = (e: string) =>',
  '  Effect.gen(function* () {',
  "    const again = () => lookup('again');",
  '    return yield* fanOut(e).pipe(Effect.catchTags({ Missing: () => again() }));',
  '  });',
  '',
];

const PINS_HEAD = [
  "import type { Deps, ErrorOf } from '@better-effect/core';",
  'type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;',
  'type Fan = { fan: { go: number } };',
  'type Store = { store: { get: number } };',
];

const CHECK = [
  ...PINS_HEAD,
  "import type { Boom, Gone, Late, Missing, Other, rescued, route, single } from './a.ts';",
  'type R = ReturnType<typeof route>;',
  'type S = ReturnType<typeof single>;',
  'type C = ReturnType<typeof rescued>;',
  '',
  'export const routeErrors: Same<ErrorOf<R>, Late | Other | Gone> = true;',
  'export const routeDeps: Same<Deps<R>, Fan & Store> = true;',
  'export const singleErrors: Same<ErrorOf<S>, Missing | Late | Other> = true;',
  'export const singleDeps: Same<Deps<S>, Fan> = true;',
  'export const rescuedErrors: Same<ErrorOf<C>, Boom | Late | Gone> = true;',
  'export const rescuedDeps: Same<Deps<C>, Fan & Store> = true;',
  '',
];

const LOCAL_CHECK = [
  ...PINS_HEAD,
  "import type { Boom, Gone, Late, covered } from './a.ts';",
  'type V = ReturnType<typeof covered>;',
  '',
  'export const coveredErrors: Same<ErrorOf<V>, Boom | Late | Gone> = true;',
  'export const coveredDeps: Same<Deps<V>, Fan & Store> = true;',
  '',
];

interface Migrated {
  readonly first: string;
  readonly second: string;
  readonly errors: readonly unknown[];
  readonly tsc: string;
  readonly repaired: RepairResult;
  readonly afterRepair: string;
}

async function migrate(source: readonly string[], check: readonly string[]): Promise<Migrated> {
  const dir = await makeProject({
    'src/a.ts': source.join('\n'),
    'src/check.ts': check.join('\n'),
    'package.json': '{"type":"module"}',
  });
  await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
  const options = { cwd: dir, files: ['src/a.ts'], plugin: await loadRealPlugin() };
  const one = await runCodemod(options, realPorts);
  const first = await readFileText(dir, 'src/a.ts');
  const checked = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  await runCodemod(options, realPorts);
  const second = await readFileText(dir, 'src/a.ts');
  const repaired = await repairLoop(await projectInfo(dir), realPorts);
  const afterRepair = await readFileText(dir, 'src/a.ts');
  return {
    first,
    second,
    errors: one.errors,
    tsc: checked.stdout + checked.stderr,
    repaired,
    afterRepair,
  };
}

let pending: Promise<Migrated> | undefined;
function migrated(): Promise<Migrated> {
  pending ??= migrate(SOURCE, CHECK);
  return pending;
}

let pendingLocal: Promise<Migrated> | undefined;
function migratedLocal(): Promise<Migrated> {
  pendingLocal ??= migrate(LOCAL_SOURCE, LOCAL_CHECK);
  return pendingLocal;
}

function messagesOf(tsc: string): readonly string[] {
  return [...tsc.matchAll(/error TS\d+: (.*)/g)].map(([, message]) => message ?? '');
}

const USE_MISMATCH =
  /use: (error|dep) not declared|Argument of type 'Op<[^\n]*parameter of type 'Op</;
const USE_OR_PIN = new RegExp(`${USE_MISMATCH.source}|Type 'true' is not assignable`);

describe('codemod over generators recovering an op through inline-arrow handlers', () => {
  it(
    '[T-1389] the multi-pass codemod writes the inline handler entries and the file type-checks',
    async () => {
      const { first, errors, tsc } = await migrated();
      expect(errors).toEqual([]);
      expect(first).not.toContain('typeof recover');
      expect(tsc).toBe('');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1389] a second codemod run changes nothing',
    async () => {
      const { first, second } = await migrated();
      expect(second).toBe(first);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1389] the repair stage has nothing left to add',
    async () => {
      const { first, repaired, afterRepair } = await migrated();
      expect(repaired.rounds).toBe(0);
      expect(repaired.changedFiles).toEqual([]);
      expect(afterRepair).toBe(first);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1389] a handler calling a local of the generator body keeps the fallback (invalid)',
    async () => {
      const { first, errors, tsc } = await migratedLocal();
      expect(errors).toEqual([]);
      expect(first).not.toContain('typeof again');
      const messages = messagesOf(tsc);
      expect(messages.length).toBeGreaterThan(0);
      for (const message of messages) {
        expect(message).toMatch(USE_OR_PIN);
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1389] the repair stage adds the error tags and stops at a dep only the local brings (exceptional)',
    async () => {
      const { afterRepair, repaired } = await migratedLocal();
      expect(afterRepair).not.toContain('typeof again');
      expect(repaired.exitCode).toBe(3);
      expect(repaired.remaining.map((diagnostic) => diagnostic.file)).toEqual(['src/a.ts']);
      expect(repaired.remaining.map((diagnostic) => diagnostic.message)).toEqual([
        expect.stringMatching(/use: dep not declared: store|Op<[^\n]*store/),
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
