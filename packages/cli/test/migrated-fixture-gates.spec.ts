import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { afterAll, describe, expect, it } from '@rstest/core';
import { PLUGIN_PREFIX, presets } from '@better-effect/lint/internal';
import { parser } from 'typescript-eslint';
import { TEMPLATES } from '../src/generate.ts';
import { cleanupProjects, loadRealPlugin, makeProject, PACKAGES_DIR } from './support/project.ts';
import { isRecord } from './support/json-read.ts';

const CORE_SPECIFIER = "'@better-effect/core'";
const KIT_SPECIFIER = "'@better-effect/kit'";
const KIT_CORE = "'@better-effect/kit/core'";
const KIT_SYNC = "'@better-effect/kit/sync'";
const EXPECTED_GLOB = '{workspaceRoot}/tools/fixtures/lint-parity/migrate/expected/**/*';
const EXPECTED_DIR = join(
  PACKAGES_DIR,
  '..',
  'tools',
  'fixtures',
  'lint-parity',
  'migrate',
  'expected',
);
const MIGRATED_RULES = [
  'bound-hard-deadlines',
  'explicit-scope-exit',
  'name-your-ops',
  'unwrap-at-edges',
  'no-underscore-tag',
] as const;
const RULE_IDS = MIGRATED_RULES.map((name) => `${PLUGIN_PREFIX}/${name}`);

const GATE_RULES: Linter.RulesRecord = {
  '@better-effect/explicit-scope-exit': 'error',
  '@better-effect/name-your-ops': 'error',
  '@better-effect/no-underscore-tag': 'error',
  '@better-effect/bound-hard-deadlines': 'error',
  '@better-effect/unwrap-at-edges': 'error',
};

const GATE_SAMPLES: readonly {
  readonly rule: string;
  readonly path: string;
  readonly text: string;
}[] = [
  {
    rule: '@better-effect/bound-hard-deadlines',
    path: 'airlocks/lambda.ts',
    text: [
      "import { op, scope } from '@better-effect/core';",
      "const body = op('work')(async () => 1);",
      "export const task = scope(body, { onExit: 'abort' });",
    ].join('\n'),
  },
  {
    rule: '@better-effect/explicit-scope-exit',
    path: 'src/service.ts',
    text: [
      "import { op, scope } from '@better-effect/core';",
      "const body = op('work')(async () => 1);",
      'export const task = scope(body);',
    ].join('\n'),
  },
  {
    rule: '@better-effect/name-your-ops',
    path: 'src/unnamed.ts',
    text: [
      "import { op } from '@better-effect/core';",
      'export const work = op()(async () => 1);',
    ].join('\n'),
  },
  {
    rule: '@better-effect/unwrap-at-edges',
    path: 'src/unwrap.ts',
    text: [
      "import { op, unwrap } from '@better-effect/core';",
      "declare const incoming: { kind: 'ok'; value: number };",
      "export const work = op('work')(async () => unwrap(incoming));",
    ].join('\n'),
  },
  {
    rule: '@better-effect/no-underscore-tag',
    path: 'src/tag.ts',
    text: [
      "import { op } from '@better-effect/core';",
      "declare const incoming: { readonly _tag: 'Legacy' };",
      "export const work = op('work')(async () => incoming._tag);",
    ].join('\n'),
  },
];

const RETIRED_SPELLINGS: readonly {
  readonly name: string;
  readonly pattern: RegExp;
  readonly sample: string;
}[] = [
  { name: 'retry: false', pattern: /\bretry\s*:\s*false\b/, sample: 'retry: false' },
  { name: 'suppressed', pattern: /\bsuppressed\b/, sample: 'suppressed' },
  { name: 'OpFailure', pattern: /\bOpFailure\b/, sample: 'OpFailure' },
  { name: 'transient: []', pattern: /\btransient\s*:\s*\[\s*\]/, sample: 'transient: []' },
  { name: 'result.ok', pattern: /\bresult\.ok\b/, sample: 'result.ok' },
];

async function makeGate(cwd: string): Promise<ESLint> {
  expect(PLUGIN_PREFIX).toBeDefined();
  return new ESLint({
    cwd,
    overrideConfigFile: true,
    overrideConfig: [
      {
        files: ['**/*.ts'],
        languageOptions: { parser },
        plugins: { [PLUGIN_PREFIX]: await loadRealPlugin() },
        rules: GATE_RULES,
      },
    ],
  });
}

function readKitAsCore(text: string): string {
  return text
    .replaceAll(KIT_SYNC, "'@better-effect/sync'")
    .replaceAll(KIT_CORE, CORE_SPECIFIER)
    .replaceAll(KIT_SPECIFIER, CORE_SPECIFIER);
}

async function messagesFor(
  eslint: ESLint,
  cwd: string,
  path: string,
  text: string,
): Promise<readonly Linter.LintMessage[]> {
  const [result] = await eslint.lintText(readKitAsCore(text), { filePath: join(cwd, path) });
  return result?.messages ?? [];
}

function withoutImports(text: string): string {
  return text
    .split('\n')
    .filter((line) => !/^\s*import(?:\s+type)?\s/.test(line))
    .join('\n');
}

async function fixtureFiles(directory: string, prefix = ''): Promise<readonly string[]> {
  const entries = await readdir(join(directory, prefix), { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = join(prefix, entry.name);
      if (entry.isDirectory()) return fixtureFiles(directory, path);
      if (entry.isFile() && entry.name.endsWith('.ts')) return [path];
      return [];
    }),
  );
  return nested.flat().toSorted();
}

function hasExpectedGlob(project: unknown): boolean {
  const targets = isRecord(project) ? project['targets'] : undefined;
  const testTarget = isRecord(targets) ? targets['test'] : undefined;
  const inputs = isRecord(testTarget) ? testTarget['inputs'] : undefined;
  return Array.isArray(inputs) && inputs.includes(EXPECTED_GLOB);
}

afterAll(cleanupProjects);

describe('migration lint gates', () => {
  it('[CG-05] every expected fixture passes the migration gate', async () => {
    const cwd = await makeProject({});
    const eslint = await makeGate(cwd);
    const files = await fixtureFiles(EXPECTED_DIR);
    expect(files.length).toBeGreaterThan(0);
    const findings = await Promise.all(
      files.map(async (path) => ({
        path,
        messages: await messagesFor(
          eslint,
          cwd,
          join('expected', path),
          await readFile(join(EXPECTED_DIR, path), 'utf8'),
        ),
      })),
    );
    expect(findings.map(({ path, messages }) => [path, messages])).toStrictEqual(
      files.map((path) => [path, []]),
    );
  });

  it('[CG-06] both import styles render clean templates with the same non-import text', async () => {
    const cwd = await makeProject({});
    const eslint = await makeGate(cwd);
    for (const template of Object.values(TEMPLATES)) {
      const packageText = template.text({ importStyle: 'packages', extension: '.ts' });
      const kitText = template.text({ importStyle: 'kit', extension: '.ts' });
      expect(withoutImports(packageText)).toBe(withoutImports(kitText));
      for (const text of [packageText, kitText]) {
        const linted = readKitAsCore(text);
        expect(linted).not.toContain('@better-effect/kit');
        expect(await messagesFor(eslint, cwd, template.path, text)).toStrictEqual([]);
      }
    }
  });

  it('[CG-07] each migration rule reports for both package import styles', async () => {
    const cwd = await makeProject({});
    const eslint = await makeGate(cwd);
    for (const sample of GATE_SAMPLES) {
      for (const source of [sample.text, sample.text.replaceAll(CORE_SPECIFIER, KIT_SPECIFIER)]) {
        const messages = await messagesFor(eslint, cwd, sample.path, source);
        expect(messages.map((message) => message.ruleId)).toContain(sample.rule);
      }
    }
    expect(RULE_IDS.map((id) => presets['migrate-from-effect'][id])).toStrictEqual(
      MIGRATED_RULES.map(() => 'error'),
    );
  });

  it('[CG-08] [regression] expected fixtures and templates contain no retired migration spellings', async () => {
    const files = await fixtureFiles(EXPECTED_DIR);
    const fixtureTexts = await Promise.all(
      files.map(async (path) => await readFile(join(EXPECTED_DIR, path), 'utf8')),
    );
    const templateTexts = Object.values(TEMPLATES).flatMap((template) =>
      (['packages', 'kit'] as const).map((importStyle) => ({
        path: template.path,
        text: template.text({ importStyle, extension: '.ts' }),
      })),
    );
    const searchable = [...fixtureTexts, ...templateTexts.map(({ text }) => text)];
    for (const { pattern, sample } of RETIRED_SPELLINGS) {
      expect(pattern.test(sample)).toBe(true);
      expect(searchable.some((text) => pattern.test(text))).toBe(false);
    }
    const mainTemplate = TEMPLATES['airlocks/main.ts'];
    expect(/\bonExit\b/.test('onExit')).toBe(true);
    expect(
      /\bonExit\b/.test(mainTemplate.text({ importStyle: 'packages', extension: '.ts' })),
    ).toBe(false);
  });

  it('[CG-09] cli tests rerun when an expected fixture changes', async () => {
    const project: unknown = JSON.parse(
      await readFile(join(PACKAGES_DIR, 'cli', 'project.json'), 'utf8'),
    );
    expect(hasExpectedGlob(project)).toBe(true);
  });
});
