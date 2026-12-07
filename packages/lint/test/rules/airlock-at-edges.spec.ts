import assert from 'node:assert/strict';
import { eslintCompatPlugin } from '@oxlint/plugins';
import { afterAll, describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import tseslint from 'typescript-eslint';
import { airlockAtEdgesRule } from '../../src/rules/airlock-at-edges.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { makeProjects, removeProjects } from '../support/airlock-projects.ts';
import { reportAt } from '../support/cases.ts';
import { optionsError } from '../support/options.ts';

const NAME = 'airlock-at-edges';
const MESSAGE_ID = 'airlockOutsideEdge';
const UNREADABLE_ID = 'borderConfigUnreadable';
const CORE = "import { airlock } from '@better-effect/core';";
const NAMESPACE = "import * as be from '@better-effect/core';";
const CALL =
  "export const readStore = airlock(async (key: string) => key, { classify: () => 'defect' });";
const SYNC_CORE = "import { airlockSync } from '@better-effect/core';";
const SYNC_CALL = 'export const parsed = airlockSync(() => 1, () => undefined);';
const FILE = 'src/memo.ts';
const KERNEL_OPTIONS: unknown[] = [{ allowDirs: ['packages/kernel'] }];
const GATEWAY_OPTIONS: unknown[] = [{ airlockDirs: ['src/gateways'] }];
const WINDOWS_ROOT = 'C:\\repo';

const projects = makeProjects();

afterAll(() => {
  removeProjects(projects);
});

const lines = (...rows: readonly string[]): string => rows.join('\n');
const source = lines(CORE, CALL);
const callFrom = (specifier: string): string =>
  lines(`import { airlock } from '${specifier}';`, CALL);
const syncSource = lines(SYNC_CORE, SYNC_CALL);
const syncCallFrom = (specifier: string): string =>
  lines(`import { airlockSync } from '${specifier}';`, SYNC_CALL);
const hit = (line: number, column: number) => reportAt(MESSAGE_ID, line, column);

const BEHAVIOURS = {
  'AA-01': 'a call outside a border folder is reported',
  'AA-02': 'a call in a border folder and a call of what it exports are fine',
  'AA-03': 'a call in an allowed folder is fine',
  'AA-04': 'a path that only looks like a border folder is reported',
  'AA-05': 'a renamed import is followed',
  'AA-06': 'the member of a namespace import is followed, written with a dot or a key',
  'AA-07': "the kernel's airlock is judged too",
  'AA-08': 'another airlock is not judged',
  'AA-09': 'a test file gets no exemption',
  'AA-10': 'a call inside a function is reported',
  'AA-11': 'airlockDirs adds border folders to the detected one',
  'AA-13': 'the real airlock imported by a relative path is judged',
  'AA-14': 'const aliases are followed',
  'AA-15': 'an optional call is a call',
  'AA-16': 'what is not a call of airlock is not judged',
  'AA-18': 'an angle-bracket type assertion is followed',
  'AA-19': '[regression] airlockSync in a border or allowed folder, as a type or elsewhere is fine',
  'AA-20': 'a call of airlockSync outside a border folder is reported',
  'AA-21': 'a renamed, namespace or relative import of airlockSync is followed',
  'AA-22': 'a file that calls both doors gets one report for each call',
  'AA-23': 'the border is found from the TypeScript project of the file',
  'AA-24': 'a project whose configuration cannot be read is reported with the reason',
} as const;

type Behaviour = keyof typeof BEHAVIOURS;

const shown = (filename: string): string =>
  filename.startsWith(projects.root) ? projects.labelOf(filename) : filename;

const title = (id: Behaviour, validity: string, filename: string, code: string): string =>
  `[${id}] ${BEHAVIOURS[id]} (${validity}), ${shown(filename)}: ${code.split('\n').slice(0, 2).join(' ')}`;

const pinned = (entry: InvalidCase, id: Behaviour): InvalidCase => ({
  ...entry,
  name: `[${id}][regression] ${BEHAVIOURS[id]} (invalid), ${shown(entry.filename ?? FILE)}`,
});

const allowed = (id: Behaviour, filename: string, code: string): ValidCase => ({
  name: title(id, 'valid', filename, code),
  filename,
  code,
});

const reported = (
  id: Behaviour,
  filename: string,
  code: string,
  errors: InvalidCase['errors'],
): InvalidCase => ({
  name: title(id, 'invalid', filename, code),
  filename,
  code,
  errors,
});

const valid: readonly ValidCase[] = [
  allowed('AA-02', 'src/airlocks/store.ts', source),
  allowed('AA-02', projects.at('nx', 'src/airlocks/http/fetch.ts'), source),
  allowed(
    'AA-02',
    FILE,
    lines(
      "import { readStore } from './airlocks/store.ts';",
      "export const value = readStore('key');",
    ),
  ),
  {
    ...allowed('AA-03', 'packages/kernel/src/memo.ts', callFrom('@better-effect/kernel')),
    options: KERNEL_OPTIONS,
  },
  allowed(
    'AA-08',
    FILE,
    lines(
      'function airlock(x: number): number {',
      '  return x;',
      '}',
      'export const y = airlock(1);',
    ),
  ),
  allowed(
    'AA-08',
    FILE,
    lines("import { airlock } from 'other-lib';", 'export const y = airlock(1);'),
  ),
  allowed(
    'AA-08',
    FILE,
    lines(CORE, 'export const f = (airlock: (n: number) => number): number => airlock(1);'),
  ),
  allowed(
    'AA-08',
    FILE,
    lines(
      "import type { airlock } from '@better-effect/core';",
      'declare const f: typeof airlock;',
      'export const y = f;',
    ),
  ),
  allowed(
    'AA-08',
    FILE,
    lines("import { op } from '@better-effect/core';", 'export const y = op()(async () => 1);'),
  ),
  allowed('AA-08', 'packages/cache/src/memo.ts', callFrom('./airlock.ts')),
  allowed('AA-08', 'packages/cache/src/memo.ts', callFrom('../../core/src/other.ts')),
  { ...allowed('AA-11', 'src/gateways/store.ts', source), options: GATEWAY_OPTIONS },
  { ...allowed('AA-11', 'src/airlocks/store.ts', source), options: GATEWAY_OPTIONS },
  allowed('AA-23', projects.at('tool', 'scripts/airlocks/x.ts'), source),
  allowed('AA-23', projects.at('plain', 'src/airlocks/x.ts'), source),
  allowed('AA-23', projects.at('bare', 'airlocks/x.ts'), source),
  allowed('AA-23', projects.at('nested', 'inner/lib/airlocks/x.ts'), source),
  allowed('AA-23', projects.at('nested', 'src/airlocks/x.ts'), source),
  allowed('AA-23', projects.at('included', 'app/airlocks/x.ts'), source),
  allowed('AA-23', projects.at('manifest', 'src/airlocks/x.ts'), source),
  allowed(
    'AA-16',
    FILE,
    lines(CORE, 'export const lock = airlock;', 'export const list = [airlock];'),
  ),
  allowed('AA-16', FILE, lines(CORE, 'let lock = airlock;', 'export const y = lock({});')),
  allowed(
    'AA-16',
    FILE,
    lines(
      CORE,
      'export const f = (): unknown => { const lock = (x: number) => x; return lock(1); };',
    ),
  ),
  allowed('AA-16', FILE, lines('const a: any = a;', 'export const y = a();')),
  allowed('AA-16', FILE, lines(NAMESPACE, 'const { op: lock } = be;', 'export const y = lock();')),
  allowed('AA-19', 'src/airlocks/config.ts', syncSource),
  allowed('AA-19', 'packages/cache/src/airlocks/config/read.ts', syncSource),
  {
    ...allowed('AA-19', 'packages/kernel/src/memo.ts', syncCallFrom('@better-effect/kernel')),
    options: KERNEL_OPTIONS,
  },
  allowed(
    'AA-19',
    FILE,
    lines(
      "import type { airlockSync } from '@better-effect/core';",
      'declare const door: typeof airlockSync;',
      'export const y = door(() => 1, () => undefined);',
    ),
  ),
  allowed('AA-19', FILE, syncCallFrom('other-lib')),
  allowed('AA-19', 'packages/cache/src/memo.ts', syncCallFrom('./airlock-sync.ts')),
];

const invalid: readonly InvalidCase[] = [
  reported('AA-01', FILE, source, [reportAt(MESSAGE_ID, 2, 26, { borders: 'src/airlocks' })]),
  {
    ...reported('AA-04', 'packages/kernel-tools/src/x.ts', source, [hit(2, 26)]),
    options: KERNEL_OPTIONS,
  },
  reported('AA-04', 'src/airlocks.ts', source, [hit(2, 26)]),
  pinned(reported('AA-04', 'src/airlocks-x/x.ts', source, [hit(2, 26)]), 'AA-04'),
  reported('AA-04', 'packages/cache/test/airlocks/example.spec.ts', source, [hit(2, 26)]),
  {
    ...reported('AA-04', 'packages/cache/test/fixtures/packages/kernel/src/example.ts', source, [
      hit(2, 26),
    ]),
    options: KERNEL_OPTIONS,
  },
  reported('AA-04', 'src/airlocks/../memo.ts', source, [hit(2, 26)]),
  reported(
    'AA-05',
    FILE,
    lines(
      "import { airlock as lock } from '@better-effect/core';",
      "export const guarded = lock({ classify: () => 'defect' })(async () => 1);",
    ),
    [hit(2, 24)],
  ),
  reported(
    'AA-06',
    FILE,
    lines(
      NAMESPACE,
      "export const viaDot = be.airlock(async () => 1, { classify: () => 'defect' });",
      "export const viaKey = be['airlock'](async () => 1, { classify: () => 'defect' });",
    ),
    [hit(2, 23), hit(3, 23)],
  ),
  reported('AA-07', FILE, callFrom('@better-effect/kernel'), [hit(2, 26)]),
  reported('AA-09', 'test/memo.spec.ts', source, [hit(2, 26)]),
  reported(
    'AA-10',
    FILE,
    lines(
      CORE,
      'export function make(): unknown {',
      "  return airlock(async () => 1, { classify: () => 'defect' });",
      '}',
    ),
    [hit(3, 10)],
  ),
  {
    ...reported('AA-11', 'src/other/store.ts', source, [
      { messageId: MESSAGE_ID, data: { borders: 'src/airlocks, src/gateways' } },
    ]),
    options: GATEWAY_OPTIONS,
  },
  reported('AA-13', 'packages/core/test/memo.spec.ts', callFrom('../src/airlock.ts'), [hit(2, 26)]),
  reported('AA-13', 'packages/core/test/memo.spec.ts', callFrom('../src/index.ts'), [hit(2, 26)]),
  reported('AA-13', 'packages/core/test/memo.spec.ts', callFrom('../src'), [hit(2, 26)]),
  reported('AA-13', 'packages/core/src/memo.ts', callFrom('./airlock.js'), [hit(2, 26)]),
  reported(
    'AA-13',
    'packages/core/test/memo.spec.ts',
    lines("import * as be from '../src/index.ts';", 'export const y = be.airlock({});'),
    [hit(2, 18)],
  ),
  reported('AA-14', FILE, lines(CORE, 'const lock = airlock;', 'export const y = lock({});'), [
    hit(3, 18),
  ]),
  reported(
    'AA-14',
    FILE,
    lines(
      NAMESPACE,
      'const core = be;',
      'const { airlock: lock } = core;',
      'const again = lock as typeof lock;',
      'export const y = again({});',
    ),
    [hit(5, 18)],
  ),
  reported(
    'AA-18',
    FILE,
    lines(CORE, 'const second = <typeof airlock>airlock;', 'export const y = second({});'),
    [hit(3, 18)],
  ),
  reported('AA-15', FILE, lines(CORE, 'export const y = airlock?.({});'), [hit(2, 18)]),
  reported('AA-20', FILE, syncSource, [
    reportAt(MESSAGE_ID, 2, 23, { borders: 'src/airlocks, packages/*/src/airlocks' }),
  ]),
  reported('AA-20', FILE, syncCallFrom('@better-effect/kernel'), [hit(2, 23)]),
  reported('AA-20', 'test/memo.spec.ts', syncSource, [hit(2, 23)]),
  reported(
    'AA-20',
    FILE,
    lines(
      SYNC_CORE,
      'export function read(): unknown {',
      '  return airlockSync(() => 1, () => undefined);',
      '}',
    ),
    [hit(3, 10)],
  ),
  reported(
    'AA-21',
    FILE,
    lines(
      "import { airlockSync as door } from '@better-effect/core';",
      'export const y = door(() => 1, () => undefined);',
    ),
    [hit(2, 18)],
  ),
  reported(
    'AA-21',
    FILE,
    lines(NAMESPACE, 'export const y = be.airlockSync(() => 1, () => undefined);'),
    [hit(2, 18)],
  ),
  reported('AA-21', 'packages/kernel/test/memo.spec.ts', syncCallFrom('../src/airlock-sync.ts'), [
    hit(2, 23),
  ]),
  reported('AA-21', 'packages/core/test/memo.spec.ts', syncCallFrom('../src/index.ts'), [
    hit(2, 23),
  ]),
  reported(
    'AA-22',
    FILE,
    lines("import { airlock, airlockSync } from '@better-effect/core';", CALL, SYNC_CALL),
    [hit(2, 26), hit(3, 23)],
  ),
  pinned(reported('AA-23', projects.at('tool', 'airlocks/x.ts'), source, [hit(2, 26)]), 'AA-23'),
  pinned(reported('AA-23', projects.at('tool', 'scripts/x.ts'), source, [hit(2, 26)]), 'AA-23'),
  pinned(reported('AA-23', projects.at('plain', 'src/x.ts'), source, [hit(2, 26)]), 'AA-23'),
  pinned(
    reported('AA-23', projects.at('bare', 'src/airlocks/x.ts'), source, [hit(2, 26)]),
    'AA-23',
  ),
  pinned(
    reported('AA-23', projects.at('nested', 'inner/src/airlocks/x.ts'), source, [hit(2, 26)]),
    'AA-23',
  ),
  reported('AA-24', projects.at('broken', 'src/x.ts'), source, [reportAt(UNREADABLE_ID, 2, 26)]),
  reported('AA-24', projects.at('unreadable', 'src/x.ts'), source, [
    reportAt(UNREADABLE_ID, 2, 26),
  ]),
];

runRuleCases(
  'airlock-at-edges',
  airlockAtEdgesRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

const isRuleModule = (value: unknown): value is Rule.RuleModule =>
  typeof value === 'object' && value !== null && 'create' in value;

function idsAt(
  cwd: string,
  filename: string,
  options: readonly unknown[],
): readonly (string | undefined)[] {
  const plugin = eslintCompatPlugin({
    meta: { name: 'better-effect-lint-drive' },
    rules: { [NAME]: airlockAtEdgesRule },
  });
  const rule = plugin.rules[NAME];
  assert(isRuleModule(rule), `${NAME} has no create function`);
  const messages = new Linter({ cwd }).verify(
    callFrom('@better-effect/kernel'),
    [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser },
        plugins: { h: { rules: { [NAME]: rule } } },
        rules: { [`h/${NAME}`]: ['error', ...options] },
      },
    ],
    filename,
  );
  return messages.map((message) => message.messageId);
}

function onDrive(filename: string): readonly (string | undefined)[] {
  return idsAt(WINDOWS_ROOT, filename, KERNEL_OPTIONS);
}

describe(`${NAME} options and drives`, () => {
  it('[AA-12] ESLint validates the options (exceptional)', () => {
    const errorOf = (options: readonly unknown[]): string | undefined =>
      optionsError(NAME, airlockAtEdgesRule, options);
    expect(errorOf([])).toBeUndefined();
    expect(
      errorOf([{ airlockDirs: ['x'], allowDirs: ['packages/kernel'], airlockModules: ['a'] }]),
    ).toBeUndefined();
    expect(errorOf([{ airlockDirs: [] }])).toBeUndefined();
    expect(errorOf([{ airlockDirs: 3 }])).toContain('should be array');
    expect(errorOf([{ airlockModules: 'a' }])).toContain('should be array');
    expect(errorOf([{ airlockDirs: [''] }])).toContain('should NOT be shorter than 1 characters');
    expect(errorOf([{ borderDirs: ['x'] }])).toContain('should NOT have additional properties');
    expect(errorOf([{ allowDirs: [''] }])).toContain('should NOT be shorter than 1 characters');
    expect(errorOf([{ edgeDirs: ['x'] }])).toContain('should NOT have additional properties');
  });

  it('[AA-17] a project on a Windows drive is judged in ESLint (invalid)', () => {
    expect(onDrive('C:\\repo\\packages\\kernel\\src\\x.ts')).toEqual([]);
    expect(onDrive('C:\\repo\\packages\\cache\\src\\x.ts')).toEqual([MESSAGE_ID]);
    expect(onDrive('C:\\repo\\packages\\kernel\\..\\cache\\x.ts')).toEqual([MESSAGE_ID]);
  });

  it('[AA-24] a call in an airlockDirs or allowDirs folder is not reported while the configuration is unreadable (exceptional)', () => {
    const options = [{ airlockDirs: ['src/gateways'], allowDirs: ['packages/kernel'] }];
    for (const project of ['broken', 'unreadable'] as const) {
      const cwd = projects.at(project);
      expect(idsAt(cwd, projects.at(project, 'src/gateways/x.ts'), options), project).toEqual([]);
      expect(
        idsAt(cwd, projects.at(project, 'packages/kernel/src/x.ts'), options),
        project,
      ).toEqual([]);
      expect(idsAt(cwd, projects.at(project, 'src/x.ts'), options), project).toEqual([
        UNREADABLE_ID,
      ]);
    }
  });
});
