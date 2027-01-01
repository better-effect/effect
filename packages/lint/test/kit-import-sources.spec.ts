import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import plugin from '../src/lint.plugin.ts';
import { isRecord } from '../src/kit/ast.ts';
import { migrateImportsRule } from '../src/rules/migrate-imports.ts';
import { PACKAGE_ORDER } from '../src/rules/migrate-imports/support.ts';
import { rulesOf, runRuleCases } from './harness.ts';
import type { InvalidCase, ValidCase } from './harness.ts';
import { report } from './support/cases.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const FILENAME = 'src/sample.ts';
const PACKAGES_STYLE = [{ importStyle: 'packages' }];
const added = (name: string, source: string): InvalidCase['errors'][number] =>
  report('autoAddImport', { name, source });

const EVERY_PACKAGE = lines(
  'export const a = retry(job, { times: 2 });',
  'export const b = memo(load, { key: (id: string) => id });',
  'export const c = wire(factories);',
  'export const d = fakeClock();',
  'export const e = run(job, {});',
  'export const f = decode(Req)(payload);',
);
const EVERY_PACKAGE_WRITTEN = lines(
  "import { run } from '@better-effect/kit/core';",
  "import { retry } from '@better-effect/kit/schedule';",
  "import { memo } from '@better-effect/kit/cache';",
  "import { wire } from '@better-effect/kit/wire';",
  "import { fakeClock } from '@better-effect/kit/test';",
  "import { decode } from '@better-effect/kit/schema';",
  EVERY_PACKAGE,
);

const ONLY_KIT = lines(
  "import { retry } from '@better-effect/kit/schedule';",
  'export const a = run(retry(job, { times: 2 }), {});',
);
const ONLY_KIT_WRITTEN = lines(
  "import { retry } from '@better-effect/kit/schedule';",
  "import { run } from '@better-effect/kit/core';",
  'export const a = run(retry(job, { times: 2 }), {});',
);

const BOTH_HEAD = [
  "import { op } from '@better-effect/core';",
  "import { retry } from '@better-effect/kit/schedule';",
];
const BOTH_BODY = [
  'export const a = memo(load, { key: (id: string) => id });',
  'export const b = retry(op()(async () => 1), { times: 2 });',
];
const BOTH = lines(...BOTH_HEAD, ...BOTH_BODY);
const BOTH_FROM_KIT = lines(
  ...BOTH_HEAD,
  "import { memo } from '@better-effect/kit/cache';",
  ...BOTH_BODY,
);
const BOTH_FROM_PACKAGE = lines(
  ...BOTH_HEAD,
  "import { memo } from '@better-effect/cache';",
  ...BOTH_BODY,
);

const KERNEL = lines(
  "import { notImplemented } from '@better-effect/kernel';",
  'export const a = run(notImplemented(), {});',
);
const KERNEL_WRITTEN = lines(
  "import { notImplemented } from '@better-effect/kernel';",
  "import { run } from '@better-effect/kit/core';",
  'export const a = run(notImplemented(), {});',
);

const valid: ValidCase[] = [
  {
    name: '[KI-376-1] [regression] the written kit imports are left alone',
    code: EVERY_PACKAGE_WRITTEN,
  },
  {
    name: '[KI-04] [regression] a name written from the kit under the option is left alone',
    code: ONLY_KIT_WRITTEN,
    options: PACKAGES_STYLE,
  },
  {
    name: '[KI-376-3] [regression] a name written from the kit next to both styles is left alone',
    code: BOTH_FROM_KIT,
  },
  {
    name: '[KI-06] [regression] a name written from the kit next to the kernel is left alone',
    code: KERNEL_WRITTEN,
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[KI-376-2] by default every package is imported from its kit subpath, never from the root',
    code: EVERY_PACKAGE,
    errors: [
      added('retry', '@better-effect/kit/schedule'),
      added('memo', '@better-effect/kit/cache'),
      added('wire', '@better-effect/kit/wire'),
      added('fakeClock', '@better-effect/kit/test'),
      added('run', '@better-effect/kit/core'),
      added('decode', '@better-effect/kit/schema'),
    ],
    output: EVERY_PACKAGE_WRITTEN,
  },
  {
    name: '[KI-02] [regression] the option packages writes a separate package into a file with no import',
    code: 'export const a = retry(job, { times: 2 });',
    options: PACKAGES_STYLE,
    errors: [added('retry', '@better-effect/schedule')],
    output: lines(
      "import { retry } from '@better-effect/schedule';",
      'export const a = retry(job, { times: 2 });',
    ),
  },
  {
    name: '[KI-03] [regression] a file with a separate package takes a core name from its separate package',
    code: lines(
      "import { retry } from '@better-effect/schedule';",
      'export const a = run(retry(job, { times: 2 }), {});',
    ),
    errors: [added('run', '@better-effect/core')],
    output: lines(
      "import { retry } from '@better-effect/schedule';",
      "import { run } from '@better-effect/core';",
      'export const a = run(retry(job, { times: 2 }), {});',
    ),
  },
  {
    name: '[KI-376-4] a file with only kit imports takes a new name from the kit under the option packages',
    code: ONLY_KIT,
    options: PACKAGES_STYLE,
    errors: [added('run', '@better-effect/kit/core')],
    output: ONLY_KIT_WRITTEN,
  },
  {
    name: '[KI-376-5] a file with both styles takes a new name from the kit by default',
    code: BOTH,
    errors: [added('memo', '@better-effect/kit/cache')],
    output: BOTH_FROM_KIT,
  },
  {
    name: '[KI-376-6] an import of the kernel alone chooses no style, so a new name comes from the kit',
    code: KERNEL,
    errors: [added('run', '@better-effect/kit/core')],
    output: KERNEL_WRITTEN,
  },
  {
    name: '[KI-11] [regression] a file with both styles takes a new name from a separate package under the option packages',
    code: BOTH,
    options: PACKAGES_STYLE,
    errors: [added('memo', '@better-effect/cache')],
    output: BOTH_FROM_PACKAGE,
  },
];

runRuleCases(
  'migrate-imports kit sources',
  migrateImportsRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

const pluginRules = rulesOf(plugin);

function configOf(rule: string, options: readonly unknown[]): Linter.Config[] {
  return [
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tseslint.parser },
      plugins: { be: { rules: pluginRules } },
      rules: { [`be/${rule}`]: ['error', ...options] },
    },
  ];
}

function kitExports(): readonly string[] {
  const manifest: unknown = JSON.parse(
    readFileSync(new URL('../../kit/package.json', import.meta.url), 'utf8'),
  );
  const exported = isRecord(manifest) ? manifest['exports'] : undefined;
  return isRecord(exported) ? Object.keys(exported) : [];
}

type Spelling = (name: string) => string;

const separate: Spelling = (name) => `@better-effect/${name}`;
const kit: Spelling = (name) => `@better-effect/kit/${name}`;

interface Twin {
  readonly id: string;
  readonly title: string;
  readonly rule: string;
  readonly options?: readonly unknown[];
  readonly code: (from: Spelling) => string;
}

const TWINS: readonly Twin[] = [
  {
    id: 'KI-07',
    title: 'no-floating-op reports a dropped run from kit/core as one from core',
    rule: 'no-floating-op',
    code: (from) =>
      lines(
        `import { op, run } from '${from('core')}';`,
        'const job = op()(async () => 1);',
        'export async function go(): Promise<void> {',
        '  run(job, {});',
        '}',
      ),
  },
  {
    id: 'KI-376-7',
    title: 'no-throw-in-op reports a throw in an op from kit/core as in one from core',
    rule: 'no-throw-in-op',
    code: (from) =>
      lines(
        `import { op } from '${from('core')}';`,
        'export const check = op()(async () => {',
        "  throw new Error('boom');",
        '});',
      ),
  },
  {
    id: 'KI-376-8',
    title: 'explicit-return-type reports an op factory of kit/core as one of core',
    rule: 'explicit-return-type',
    options: [{ onlyOps: true }],
    code: (from) =>
      lines(
        `import { op } from '${from('core')}';`,
        'export const load = () => op()(async () => 1);',
      ),
  },
  {
    id: 'KI-08',
    title: 'no-throwing-parse offers the decode of kit/schema as that of schema',
    rule: 'no-throwing-parse',
    code: (from) =>
      lines(
        `import { op } from '${from('core')}';`,
        "import * as v from 'valibot';",
        `import { decode } from '${from('schema')}';`,
        'export const read = op()(async ({ use }) => {',
        '  return v.parse(User, raw);',
        '});',
      ),
  },
  {
    id: 'KI-376-9',
    title: 'no-unannotated-factory finds the Factories type of kit/wire as that of wire',
    rule: 'no-unannotated-factory',
    code: (from) =>
      lines(
        `import { wire } from '${from('wire')}';`,
        `import type { Factories } from '${from('wire')}';`,
        'type AppDeps = { db: number };',
        'wire({ db: () => 1, repo: ({ db }) => db });',
      ),
  },
  {
    id: 'KI-09',
    title: 'no-mixed-breakers counts the breaker of kit/schedule as that of schedule',
    rule: 'no-mixed-breakers',
    code: (from) =>
      lines(
        `import { breaker } from '${from('schedule')}';`,
        "import CircuitBreaker from 'opossum';",
      ),
  },
  {
    id: 'KI-376-10',
    title: 'no-renamed-api renames a name from kit/core as one from core',
    rule: 'no-renamed-api',
    code: (from) => lines(`import { Tagged } from '${from('core')}';`, 'export const t = Tagged;'),
  },
  {
    id: 'KI-10',
    title: 'airlock-at-edges judges an airlock from kit/core as the core one',
    rule: 'airlock-at-edges',
    code: (from) =>
      lines(
        `import { airlock } from '${from('core')}';`,
        "export const readStore = airlock(async (key: string) => key, { classify: () => 'defect' });",
      ),
  },
];

const TYPED_NO_INFER = lines(
  "import type { Op } from '@better-effect/kit/core';",
  'declare function softened<A, E, R>(target: Op<A, E, R>, ms: number): NoInfer<Op<A, E | Error, R>>;',
  'export declare const load: Op<number, never, never>;',
  'softened(load, 10);',
);

function writeTypedKitProject(root: string, from: Spelling): void {
  writeFileSync(
    join(root, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: { strict: true, module: 'NodeNext', moduleResolution: 'NodeNext' },
      include: ['src/*.ts'],
    }),
  );
  const core = join(root, 'node_modules', '@better-effect', 'core');
  const kitPath = join(root, 'node_modules', '@better-effect', 'kit');
  mkdirSync(core, { recursive: true });
  mkdirSync(kitPath, { recursive: true });
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(
    join(core, 'package.json'),
    JSON.stringify({ name: '@better-effect/core', types: './index.d.ts' }),
  );
  writeFileSync(
    join(core, 'index.d.ts'),
    'export interface Op<A, E = never, R = never> { readonly value?: A; readonly error?: E; readonly deps?: R }',
  );
  writeFileSync(
    join(kitPath, 'package.json'),
    JSON.stringify({ name: '@better-effect/kit', exports: { './core': './core.d.ts' } }),
  );
  writeFileSync(join(kitPath, 'core.d.ts'), "export type { Op } from '@better-effect/core';");
  writeFileSync(
    join(root, 'src', 'sample.ts'),
    TYPED_NO_INFER.replace('@better-effect/kit/core', from('core')),
  );
}

function typedFloatingOpReports(root: string): readonly string[] {
  const config: Linter.Config[] = [
    {
      files: ['**/*.ts'],
      languageOptions: {
        parser: tseslint.parser,
        parserOptions: { projectService: true, tsconfigRootDir: root },
      },
      plugins: { be: { rules: pluginRules } },
      rules: { 'be/no-floating-op': 'error' },
    },
  ];
  return new Linter({ cwd: root })
    .verify(readFileSync(join(root, 'src', 'sample.ts'), 'utf8'), config, {
      filename: join(root, 'src', 'sample.ts'),
    })
    .map(({ messageId, line, column }) =>
      [messageId, '@', String(line), ':', String(column)].join(''),
    );
}

function reportsOf(twin: Twin, from: Spelling): readonly unknown[] {
  return new Linter()
    .verify(twin.code(from), configOf(twin.rule, twin.options ?? []), FILENAME)
    .map(({ messageId, line, column, fix, suggestions }) => ({
      messageId,
      line,
      column,
      fixable: fix !== undefined,
      suggestions: suggestions?.length ?? 0,
    }));
}

describe('kit subpaths as import sources', () => {
  it('[KI-05] [regression] each subpath that the rule writes is a key of exports in the kit manifest', () => {
    const output = new Linter().verifyAndFix(
      EVERY_PACKAGE,
      configOf('migrate-imports', []),
      FILENAME,
    ).output;
    const written = [...output.matchAll(/from '([^']+)'/g)].map((match) => match[1] ?? '');
    const exported = kitExports();

    expect(written).toHaveLength(PACKAGE_ORDER.length);
    expect(written.filter((source) => !source.startsWith('@better-effect/kit/'))).toStrictEqual([]);
    expect(
      written.filter((source) => !exported.includes(source.replace('@better-effect/kit', '.'))),
    ).toStrictEqual([]);
  });

  for (const twin of TWINS) {
    it(`[${twin.id}] ${twin.title}`, () => {
      const expected = reportsOf(twin, separate);

      expect(expected).not.toStrictEqual([]);
      expect(reportsOf(twin, kit)).toStrictEqual(expected);
    });
  }

  it('[KI-07] [regression] no-floating-op reports a dropped typed op behind NoInfer from kit/core', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'kit-import-sources-')));
    try {
      writeTypedKitProject(root, kit);
      const kitReports = typedFloatingOpReports(root);
      writeFileSync(
        join(root, 'src', 'sample.ts'),
        TYPED_NO_INFER.replace('@better-effect/kit/core', '@better-effect/core'),
      );
      const coreReports = typedFloatingOpReports(root);

      expect(coreReports).toStrictEqual(['floatingOp@4:1']);
      expect(kitReports).toStrictEqual(coreReports);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
