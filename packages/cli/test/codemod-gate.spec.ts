import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  writeTree,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const FILE = 'src/doors.ts';
const PACKAGES = ['core', 'kernel', 'sync'];

const lines = (...rows: string[]): string => `${rows.join('\n')}\n`;

const CORE = "import { ok, op } from '@better-effect/core';";
const LATCH = "import { Latch } from 'effect';";
const BOTH = "import { Effect, Latch } from 'effect';";
const MADE = 'const g = Latch.makeUnsafe();';
const DOOR = "import { door } from './door.ts';";

const MANUAL = 'migrate-concurrency/manualGate';
const REPLACEMENT = 'migrate-imports/fallbackMemberWithReplacement';
const MEMBER = 'migrate-imports/fallbackMember';
const REEXPORT = 'migrate-imports/fallbackReExport';

interface Setup {
  readonly links?: readonly string[];
  readonly style?: 'kit' | 'packages';
  readonly files?: Readonly<Record<string, string>>;
}

async function migrate(source: string, setup: Setup = {}) {
  const dir = await makeProject({
    [FILE]: source,
    'src/door.ts': 'export declare const door: never;\n',
    'package.json': '{"type":"module"}',
    ...setup.files,
  });
  await linkWorkspace(dir, setup.links ?? PACKAGES);
  const plugin = await loadRealPlugin();
  const options = {
    cwd: dir,
    files: [FILE],
    plugin,
    ...(setup.style === undefined
      ? {}
      : { ruleOptions: { 'migrate-imports': { importStyle: setup.style } } }),
  };
  const first = await valueOfOp(runCodemod(options, realPorts));
  expect(first.errors).toStrictEqual([]);
  return {
    dir,
    options,
    plugin,
    text: await readFileText(dir, FILE),
    residual: first.residual.map((site) => `${site.rule}/${site.messageID}`),
  };
}

async function compiled(dir: string): Promise<string> {
  const checked = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '--exactOptionalPropertyTypes', '-p', 'tsconfig.json'],
    dir,
  );
  return checked.stdout + checked.stderr;
}

const rowsWith = (text: string, pattern: RegExp): readonly string[] =>
  text
    .split('\n')
    .map((row) => row.trim())
    .filter((row) => pattern.test(row));

async function expectConverted(source: string, pattern: RegExp, setup: Setup = {}) {
  const { dir, options, text, residual } = await migrate(source, setup);
  expect(residual).toStrictEqual([]);
  expect(rowsWith(text, /from 'effect/)).toStrictEqual([]);
  expect(await compiled(dir)).toBe('');
  const again = await valueOfOp(runCodemod(options, realPorts));
  expect(again.changedFiles).toStrictEqual([]);
  expect(await readFileText(dir, FILE)).toBe(text);
  return { rows: rowsWith(text, pattern), text };
}

async function expectKept(source: string, reports: readonly string[]): Promise<void> {
  const { text, residual } = await migrate(source);
  expect(residual).toStrictEqual(reports);
  expect(text).toBe(source);
}

const KEPT: readonly (readonly [string, string, readonly string[]])[] = [
  [
    '[LTG-51] a latch in an exported list',
    lines(LATCH, MADE, 'export const doors = [g];'),
    [MANUAL],
  ],
  ['[LTG-52] an imported latch', lines(LATCH, DOOR, 'Latch.openUnsafe(door);'), [MANUAL]],
  ['[LTG-90] a module alias', lines(LATCH, 'export const Door = Latch;'), [REPLACEMENT]],
  [
    '[LTG-91] a destructured module',
    lines(LATCH, 'export const { makeUnsafe } = Latch;'),
    [REPLACEMENT],
  ],
  ['[LTG-92] a dynamic key', lines(LATCH, 'export const made = Latch[pick()];'), [REPLACEMENT]],
  [
    '[LTG-93] a non-null module',
    lines(LATCH, 'export const g = Latch!.makeUnsafe();'),
    [REPLACEMENT],
  ],
  [
    '[LTG-94] an asserted module',
    lines(LATCH, 'export const g = (Latch as typeof Latch).makeUnsafe();'),
    [REPLACEMENT],
  ],
  [
    '[LTG-95] an exported type query',
    lines(LATCH, 'export type Make = typeof Latch.makeUnsafe;'),
    [MEMBER],
  ],
  ['[LTG-96] whenOpen on a local latch', lines(LATCH, MADE, 'Latch.whenOpen(g, job);'), [MANUAL]],
  ['[LTG-97] isLatch on a local latch', lines(LATCH, MADE, 'Latch.isLatch(g);'), [MANUAL]],
  [
    '[LTG-98] whenOpen with no maker',
    lines(LATCH, DOOR, 'Latch.whenOpen(door, job);'),
    [REPLACEMENT],
  ],
  ['[LTG-99] isLatch with no maker', lines(LATCH, DOOR, 'Latch.isLatch(door);'), [REPLACEMENT]],
  ['[LTG-100] a bare maker', lines(LATCH, 'export const make = Latch.makeUnsafe;'), [MEMBER]],
  [
    '[LTG-101] an escaped latch before a supported call',
    lines(LATCH, MADE, 'start(g);', 'Latch.openUnsafe(g);'),
    [MANUAL],
  ],
  [
    '[LTG-102] a union with the type of the module',
    lines("import type { Latch } from 'effect';", 'export type Door = typeof Latch | string;'),
    [REPLACEMENT],
  ],
  [
    '[LTG-103] a subpath namespace assigned to another name',
    lines("import * as Latches from 'effect/Latch';", 'export const Door = Latches;'),
    [REPLACEMENT],
  ],
  [
    '[LTG-104] a member of the root namespace',
    lines("import * as Fx from 'effect';", 'export const Door = Fx.Latch;'),
    [REPLACEMENT],
  ],
  [
    '[LTG-105] a second name of a renamed module',
    lines("import { Latch as Door } from 'effect';", 'export const Other = Door;'),
    [REPLACEMENT],
  ],
  [
    '[LTG-106] a satisfies module',
    lines(LATCH, 'export const Door = Latch satisfies object;'),
    [REPLACEMENT],
  ],
  ['[LTG-107] [regression] a re-export', lines("export { Latch } from 'effect';"), [REEXPORT]],
  [
    '[LTG-108] a type export of a named import',
    lines("import { Latch } from 'effect';", 'export type { Latch };'),
    [REPLACEMENT],
  ],
  [
    '[LTG-109] an extends clause',
    lines(LATCH, 'export interface Door extends Latch.Latch {}'),
    [REPLACEMENT],
  ],
  [
    '[LTG-110] an implements clause',
    lines(LATCH, 'export class Door implements Latch.Latch {}'),
    [REPLACEMENT],
  ],
  ['[LTG-111] a non-null member', lines(LATCH, 'export const g = Latch.makeUnsafe!();'), [MEMBER]],
  ['[LTG-112] a constructor', lines(LATCH, 'export const g = new Latch.makeUnsafe();'), [MEMBER]],
  ['[LTG-113] a void read', lines(LATCH, 'void Latch.makeUnsafe;'), [MEMBER]],
  [
    '[LTG-114] a runtime typeof',
    lines(LATCH, 'export const kind = typeof Latch.makeUnsafe;'),
    [MEMBER],
  ],
  ['[LTG-115] an empty key', lines(LATCH, "export const none = Latch[''];"), [REPLACEMENT]],
  [
    '[LTG-116] two reads in one expression',
    lines(LATCH, 'export const both = [Latch, Latch];'),
    [REPLACEMENT, REPLACEMENT],
  ],
  [
    '[LTG-125] a typed latch has a report at the type and at the maker',
    lines(LATCH, 'const g: Latch.Latch = Latch.makeUnsafe();'),
    [REPLACEMENT, MANUAL],
  ],
];

describe('codemod over latches', () => {
  it(
    '[LTG-50] two latches in a generator become gates',
    async () => {
      const source = lines(
        BOTH,
        'export const program = Effect.gen(function* () {',
        '  const first = Latch.makeUnsafe(true);',
        '  const second = yield* Effect.makeLatch();',
        '  yield* first.release;',
        '  yield* first.await;',
        '  yield* second.open;',
        '  yield* second.await;',
        '});',
      );
      const { rows } = await expectConverted(source, /\b(first|second)\b/);
      expect(rows).toStrictEqual([
        'const first = gate({ startOpen: true });',
        'const second = gate();',
        'if (first.closed) first.pulse();',
        'await first.wait({ signal });',
        'second.open();',
        'await second.wait({ signal });',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it.each(KEPT)(
    '%s stays as it is',
    async (_name, source, reports) => {
      await expectKept(source, reports);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[LTG-70] two op bodies and a member of isOpen are converted',
    async () => {
      const source = lines(
        CORE,
        LATCH,
        'const first = Latch.makeUnsafe();',
        'const second = Latch.makeUnsafe(true);',
        "export const one = op('one')(async ({ use, signal: stop }) => {",
        '  await use(first.await);',
        '  return ok(stop.aborted);',
        '});',
        "export const two = op('two')(async ({ use, ...others }) => {",
        '  await use(second.await);',
        '  return ok(Latch.isOpen(second).valueOf());',
        '});',
      );
      const { rows } = await expectConverted(source, /gate\(|wait\(|closed/);
      expect(rows).toStrictEqual([
        'const first = gate();',
        'const second = gate({ startOpen: true });',
        'await first.wait({ signal: stop });',
        'await second.wait({ signal });',
        'return ok((!second.closed).valueOf());',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[LTG-88] an explicit undefined and an optional flag compile with each maker',
    async () => {
      const source = lines(
        CORE,
        BOTH,
        'export function build(ready?: boolean) {',
        '  const a = Latch.makeUnsafe(undefined);',
        '  const b = Latch.makeUnsafe(ready);',
        '  const c = Effect.unsafeMakeLatch(ready);',
        "  return op('made')(async ({ use }) => {",
        '    const d = await use(Latch.make(ready));',
        '    const e = await use(Effect.makeLatch(ready));',
        '    a.openUnsafe();',
        '    return ok(ready);',
        '  });',
        '}',
      );
      const { rows } = await expectConverted(source, /^const [a-e] = /);
      expect(rows).toStrictEqual([
        'const a = gate();',
        'const b = gate({ startOpen: !!(ready) });',
        'const c = gate({ startOpen: !!(ready) });',
        'const d = gate({ startOpen: !!(ready) });',
        'const e = gate({ startOpen: !!(ready) });',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[LTG-89] ambient gate and signal keep their reads',
    async () => {
      const source = lines(
        CORE,
        LATCH,
        MADE,
        "export const work = op('work')(async ({ use }) => {",
        '  await use(g.await);',
        '  return ok([gate().toUpperCase(), gateOp().toUpperCase(), signal.toUpperCase()]);',
        '});',
      );
      const ambient = lines(
        'declare const gate: () => string;',
        'declare const gateOp: () => string;',
        'declare const signal: string;',
      );
      const { rows, text } = await expectConverted(source, /gate as|gateOp\(|wait\(/, {
        files: { 'ambient.d.ts': ambient },
      });
      expect(rows).toStrictEqual([
        "import { gate as gateOp2 } from '@better-effect/sync';",
        'const g = gateOp2();',
        'await g.wait({ signal: gateSignal });',
      ]);
      expect(text).toContain(
        'return ok([gate().toUpperCase(), gateOp().toUpperCase(), signal.toUpperCase()]);',
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[LTG-118] [regression] a Latch of another module is not touched',
    async () => {
      const source = lines(
        "import { Latch } from './own.ts';",
        'export const g = Latch.makeUnsafe();',
      );
      await expectKept(source, []);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[LTG-119] a parameter that hides Latch keeps its call beside a real maker',
    async () => {
      const own = 'export const own = (Latch: { makeUnsafe: () => number }) => Latch.makeUnsafe();';
      const source = lines(CORE, LATCH, MADE, 'g.openUnsafe();', own);
      const { rows } = await expectConverted(source, /\bg\b|own/);
      expect(rows).toStrictEqual(['const g = gate();', 'g.open();', own]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  const KIT: readonly (readonly [string, string, string, readonly string[]])[] = [
    [
      '[LTG-124] a plain maker',
      lines(LATCH, MADE, 'g.openUnsafe();'),
      'gate',
      ['const g = gate();', 'g.open();'],
    ],
    [
      '[LTG-137] a subpath maker alias and a root namespace maker',
      lines(
        "import { makeUnsafe as make } from 'effect/Latch';",
        "import * as Fx from 'effect';",
        'const g = make();',
        'const h = Fx.Latch.makeUnsafe();',
        'g.openUnsafe();',
        'h.closeUnsafe();',
      ),
      'gate',
      ['const g = gate();', 'const h = gate();', 'g.open();', 'h.close();'],
    ],
    [
      '[LTG-138] free gate and gateOp names',
      lines(
        LATCH,
        MADE,
        'g.openUnsafe();',
        'export const use = (): string => gate().toUpperCase() + gateOp().toUpperCase();',
      ),
      'gate as gateOp2',
      ['const g = gateOp2();', 'g.open();'],
    ],
  ];

  it.each(KIT)(
    '%s compiles with only the kit linked',
    async (_name, source, specifier, expectedRows) => {
      const ambient = lines(
        'declare const gate: () => string;',
        'declare const gateOp: () => string;',
      );
      const { rows, text } = await expectConverted(source, /^import .*gate/, {
        links: ['kit'],
        style: 'kit',
        files: { 'ambient.d.ts': ambient },
      });
      expect(rows).toStrictEqual([`import { ${specifier} } from '@better-effect/kit/sync';`]);
      for (const row of expectedRows) expect(text).toContain(row);
      if (_name.startsWith('[LTG-138]')) {
        expect(text).toContain('gate().toUpperCase() + gateOp().toUpperCase()');
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  const STYLES: readonly (readonly [string, string, 'kit' | 'packages', string])[] = [
    [
      '[LTG-126] an existing package style wins over the kit option',
      CORE,
      'kit',
      '@better-effect/sync',
    ],
    [
      '[LTG-127] an existing kit style wins over the packages option',
      "import { ok, op } from '@better-effect/kit/core';",
      'packages',
      '@better-effect/kit/sync',
    ],
  ];

  it.each(STYLES)(
    '%s, and a later file gets the default',
    async (_name, existing, style, from) => {
      const used = "export const work = op('work')(async () => ok(1));";
      const first = await migrate(lines(existing, LATCH, MADE, 'g.openUnsafe();', used), {
        links: ['core', 'kernel', 'sync', 'kit'],
        style,
      });
      expect(rowsWith(first.text, /^import .*\bgate\b/)).toStrictEqual([
        `import { gate } from '${from}';`,
      ]);
      await writeTree(first.dir, { 'src/later.ts': lines(LATCH, MADE, 'g.openUnsafe();') });
      await valueOfOp(
        runCodemod({ cwd: first.dir, files: ['src/later.ts'], plugin: first.plugin }, realPorts),
      );
      const later = await readFileText(first.dir, 'src/later.ts');
      expect(rowsWith(later, /^import .*\bgate\b/)).toStrictEqual([
        "import { gate } from '@better-effect/sync';",
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
