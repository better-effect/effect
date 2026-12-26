import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { compatTable } from '@better-effect/lint/internal';
import { afterAll, describe, expect, it } from '@rstest/core';
import { check, runCheckCommand } from '../src/check.ts';
import type { CheckOptions } from '../src/check.ts';
import { loadDefaultPlugin } from '../src/codemod.ts';
import {
  EFFECT_PRESETS,
  PLAIN_PRESETS,
  UPGRADE_PRESETS,
  choosePresets,
  detectPresets,
  mergedLevels,
  scopeOf,
  stricterLevel,
} from '../src/check/presets.ts';
import type { PresetLevel } from '../src/check/presets.ts';
import { nodeExec } from '../src/node-host.ts';
import type { PolishHarness, PolishRequest } from '../src/polish.ts';
import type { Ports } from '../src/ports.ts';
import type { CheckPreset, CheckResult } from '../src/types.ts';
import { upgrade } from '../src/upgrade.ts';
import {
  FAKE_BASE,
  INSTALLED,
  fakeStages,
  formatterWorld,
  withFindings,
} from './support/upgrade-format.ts';
import {
  FIXTURE_TSCONFIG,
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
  writeTree,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

const AGENT_TEST_TIMEOUT_MS = 300_000;

const PLAIN_PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});

const EFFECT_PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0', effect: '3.0.0' },
});

const SPAN_SOURCE = [
  "import { traced } from '@better-effect/otel';",
  'export function load(id: string): string {',
  '  return traced(`load-${id}`, () => id);',
  '}',
  '',
].join('\n');

const RACE_SOURCE = [
  "import { op, race } from '@better-effect/core';",
  "const a = op('a')(async () => 1);",
  "const b = op('b')(async () => 2);",
  'export const winner = race([a, b]);',
  '',
].join('\n');

const EFFECT_SOURCE = [
  "import { Schedule } from 'effect/Schedule';",
  'export const later = Schedule;',
  '',
].join('\n');

const CLEAN_SOURCE = 'export const clean = 1;\n';

const KEPT_SOURCE = [
  'export const limits = {',
  '  /** @deprecated kept for Effect behaviour; remove when no longer needed (compat: sequential-concurrency) */',
  '  concurrency: 1,',
  '};',
  '',
].join('\n');

const KEPT_WARNING = {
  rule: '@better-effect/no-legacy-sequential-concurrency',
  file: 'src/kept.ts',
  line: 2,
  message:
    "`concurrency: 1` keeps Effect's one-at-a-time default here. Fix: remove `concurrency: 1` when these calls may run in parallel",
};

const MIGRATE_ONLY: CheckOptions = {
  strict: false,
  json: false,
  duplicates: false,
  presets: ['migrate-from-effect'],
};

const DURATION_SOURCE = [
  "import { op } from '@better-effect/core';",
  "export const nap = op<{ errors: never }>('nap')(async ({ sleep }) => {",
  "  await sleep('5 seconds');",
  '});',
  '',
].join('\n');

const NAPPED_SOURCE = DURATION_SOURCE.replace("'5 seconds'", '5_000');

const STRICT_ONLY: readonly CheckPreset[] = ['strict'];
const BOTH: readonly CheckPreset[] = ['migrate-from-effect', 'strict'];

const NO_FLAGS: CheckOptions = { strict: false, json: false };

const ALLOW_JS_TSCONFIG = FIXTURE_TSCONFIG.replace(
  '"strict":true',
  '"strict":true,"allowJs":true,"jsx":"preserve"',
);

const FIXTURE_GIT_CONFIG =
  '[user]\n\tname = Fixture\n\temail = fixture@example.invalid\n[commit]\n\tgpgsign = false\n';

const NO_DUPLICATE_SCAN = { code: 127, stdout: '', stderr: '' };

const quickPorts: Ports = {
  ...realPorts,
  exec: {
    run: async (command, args, cwd) =>
      args[0]?.endsWith('run-jscpd.js') === true
        ? NO_DUPLICATE_SCAN
        : nodeExec.run(command, args, cwd),
  },
};

async function inProject(
  files: Readonly<Record<string, string>>,
  options: CheckOptions = NO_FLAGS,
  manifest: string = PLAIN_PACKAGE,
): Promise<CheckResult> {
  const dir = await makeProject({ ...files, 'package.json': manifest });
  return valueOfOp(check(await projectInfo(dir), options, realPorts));
}

const rulesIn = (result: CheckResult, file: string): readonly string[] =>
  result.findings.filter((found) => found.file === file).map((found) => found.rule);

const ruleNames = (result: CheckResult): readonly string[] =>
  result.findings.map((found) => found.rule);

afterAll(cleanupProjects);

describe('check: presets by Effect in scope', () => {
  it(
    '[CP-01] a project without Effect imports runs strict and reports a strict-only finding',
    async () => {
      const result = await inProject({ 'src/span.ts': SPAN_SOURCE });
      expect(result.presets).toStrictEqual(STRICT_ONLY);
      expect(rulesIn(result, 'src/span.ts')).toStrictEqual(['@better-effect/no-dynamic-span-name']);
      expect(result.exitCode).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CP-01] a plain project with no violation reports presets strict and no findings',
    async () => {
      const result = await inProject({ 'src/ok.ts': CLEAN_SOURCE });
      expect(result.presets).toStrictEqual(STRICT_ONLY);
      expect(result.findings).toStrictEqual([]);
      expect(result.exitCode).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CP-01] a race of ops in a project without Effect is not a race-semantics finding',
    async () => {
      const result = await inProject({ 'src/race.ts': RACE_SOURCE });
      expect(result.presets).toStrictEqual(STRICT_ONLY);
      expect(ruleNames(result)).not.toContain('@better-effect/race-semantics');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CP-02] a project with an effect/Schedule import runs both presets, strict listed second',
    async () => {
      const result = await inProject({
        'src/late.ts': EFFECT_SOURCE,
        'src/span.ts': SPAN_SOURCE,
      });
      expect(result.presets).toStrictEqual(BOTH);
      expect(rulesIn(result, 'src/late.ts')).toStrictEqual(['@better-effect/no-effect-import']);
      expect(rulesIn(result, 'src/span.ts')).toStrictEqual(['@better-effect/no-dynamic-span-name']);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CP-02] a race of ops next to an Effect import is a race-semantics finding',
    async () => {
      const result = await inProject({
        'src/race.ts': RACE_SOURCE,
        'src/late.ts': EFFECT_SOURCE,
      });
      expect(result.presets).toStrictEqual(BOTH);
      expect(rulesIn(result, 'src/race.ts')).toStrictEqual(['@better-effect/race-semantics']);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  const IMPORT_FORMS: readonly (readonly [string, string])[] = [
    [
      'an @effect/platform import',
      "import { Http } from '@effect/platform';\nexport const h = Http;\n",
    ],
    ['an export from effect', "export { Schedule } from 'effect/Schedule';\n"],
    ['a dynamic import', "export const load = async () => import('effect');\n"],
  ];
  for (const [name, source] of IMPORT_FORMS) {
    it(
      `[CP-02] ${name} counts`,
      async () => {
        const result = await inProject({ 'src/form.ts': source, 'src/ok.ts': CLEAN_SOURCE });
        expect(result.presets).toStrictEqual(BOTH);
        expect(result.progress.filesWithEffect).toBe(1);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  it(
    '[CP-03] a string, effect-utils, @effects/x, node_modules, dist and a .d.ts file do not count',
    async () => {
      const result = await inProject({
        'src/string.ts': "export const label = 'the effect of the change';\n",
        'src/utils.ts': "import { helper } from 'effect-utils';\nexport const used = helper;\n",
        'src/scoped.ts': "import { other } from '@effects/x';\nexport const used = other;\n",
        'src/types.d.ts':
          "import { Schedule } from 'effect/Schedule';\nexport type Kept = Schedule;\n",
        'node_modules/lib/index.ts': EFFECT_SOURCE,
        'dist/out.ts': EFFECT_SOURCE,
        'src/race.ts': RACE_SOURCE,
      });
      expect(result.presets).toStrictEqual(STRICT_ONLY);
      expect(result.progress.filesWithEffect).toBe(0);
      expect(ruleNames(result)).not.toContain('@better-effect/no-effect-import');
      expect(ruleNames(result)).not.toContain('@better-effect/race-semantics');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CP-03] effect in package.json dependencies without an import runs strict only',
    async () => {
      const result = await inProject({ 'src/race.ts': RACE_SOURCE }, NO_FLAGS, EFFECT_PACKAGE);
      expect(result.presets).toStrictEqual(STRICT_ONLY);
      expect(ruleNames(result)).not.toContain('@better-effect/race-semantics');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CP-04] a scoped plain file in an Effect project gets strict only',
    async () => {
      const result = await inProject(
        { 'src/plain.ts': SPAN_SOURCE, 'src/late.ts': EFFECT_SOURCE },
        { ...NO_FLAGS, files: ['src/plain.ts'] },
      );
      expect(result.presets).toStrictEqual(STRICT_ONLY);
      expect(rulesIn(result, 'src/late.ts')).toStrictEqual([]);
      expect(rulesIn(result, 'src/plain.ts')).toStrictEqual([
        '@better-effect/no-dynamic-span-name',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CP-04] a scoped Effect file, or its folder, gets both presets',
    async () => {
      const files = {
        'src/plain.ts': SPAN_SOURCE,
        'src/effect/late.ts': EFFECT_SOURCE,
      };
      const dir = await makeProject({ ...files, 'package.json': PLAIN_PACKAGE });
      const project = await projectInfo(dir);
      const byFile = await valueOfOp(
        check(project, { ...NO_FLAGS, files: ['src/effect/late.ts'] }, realPorts),
      );
      const byFolder = await valueOfOp(
        check(project, { ...NO_FLAGS, files: ['src/effect'] }, realPorts),
      );
      const whole = await valueOfOp(check(project, NO_FLAGS, realPorts));
      expect(byFile.presets).toStrictEqual(BOTH);
      expect(byFolder.presets).toStrictEqual(BOTH);
      expect(whole.presets).toStrictEqual(BOTH);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CP-04] check --fix --yes on a plain file applies a shared autofix and prints presets: strict',
    async () => {
      const dir = await makeProject({
        'package.json': PLAIN_PACKAGE,
        'src/plain.ts': DURATION_SOURCE,
        'src/late.ts': EFFECT_SOURCE,
      });
      const outcome = await valueOfOp(
        runCheckCommand(['--fix', '--yes', 'src/plain.ts'], await projectInfo(dir), realPorts),
      );
      expect(await readFileText(dir, 'src/plain.ts')).toBe(NAPPED_SOURCE);
      expect(await readFileText(dir, 'src/late.ts')).toBe(EFFECT_SOURCE);
      expect(outcome.lines).toContain('presets: strict');
      expect(outcome.lines.some((line) => line.includes('no-effect-import'))).toBe(false);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[CP-04] scopeOf turns the file arguments into project-relative posix paths', () => {
    expect(scopeOf('/project', [])).toStrictEqual([]);
    expect(scopeOf('/project', ['src/a.ts', './src/b.ts', '/project/src/c.ts'])).toStrictEqual([
      'src/a.ts',
      'src/b.ts',
      'src/c.ts',
    ]);
  });

  it('[CP-04] choosePresets uses both presets only when an Effect file is in scope', () => {
    expect(choosePresets([], [])).toStrictEqual(STRICT_ONLY);
    expect(choosePresets(['src/a.ts'], [])).toStrictEqual(BOTH);
    expect(choosePresets(['src/a.ts'], ['src/b.ts'])).toStrictEqual(STRICT_ONLY);
    expect(choosePresets(['src/a.ts'], ['src/a.ts'])).toStrictEqual(BOTH);
    expect(choosePresets(['src/effect/a.ts'], ['src/effect'])).toStrictEqual(BOTH);
    expect(choosePresets(['src/effect/a.ts'], ['src/effect-other'])).toStrictEqual(STRICT_ONLY);
  });

  it(
    '[CP-04] detectPresets picks both presets for the whole project and strict for a plain file scope',
    async () => {
      const dir = await makeProject({
        'package.json': PLAIN_PACKAGE,
        'src/plain.ts': CLEAN_SOURCE,
        'src/late.ts': EFFECT_SOURCE,
      });
      const whole = await valueOfOp(detectPresets(dir, realPorts, []));
      expect(whole.presets).toStrictEqual(BOTH);
      expect(whole.effectFiles).toStrictEqual(['src/late.ts']);
      const plain = await valueOfOp(detectPresets(dir, realPorts, ['src/plain.ts']));
      expect(plain.presets).toStrictEqual(STRICT_ONLY);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[CP-05] stricterLevel keeps error over warn over off, in both orders', () => {
    const pairs: readonly (readonly [PresetLevel, PresetLevel, PresetLevel])[] = [
      ['error', 'warn', 'error'],
      ['error', 'off', 'error'],
      ['warn', 'off', 'warn'],
      ['error', 'error', 'error'],
      ['off', 'off', 'off'],
    ];
    for (const [left, right, expected] of pairs) {
      expect(stricterLevel(left, right)).toBe(expected);
      expect(stricterLevel(right, left)).toBe(expected);
    }
  });

  it('[CP-05] mergedLevels lists a rule that is in both presets once, at the stricter level', () => {
    const standIn = {
      configs: {
        strict: [
          {
            rules: {
              '@better-effect/both': 'error',
              '@better-effect/only-strict': 'warn',
              '@better-effect/downgraded': 'warn',
              '@better-effect/array-form': ['error', { max: 1 }],
            },
          },
        ],
        'migrate-from-effect': [
          {
            rules: {
              '@better-effect/both': 'error',
              '@better-effect/downgraded': 'error',
              '@better-effect/only-migrate': 'warn',
              '@better-effect/switched-off': 'off',
            },
          },
        ],
      },
    };
    const expected = [
      ['array-form', 'error'],
      ['both', 'error'],
      ['downgraded', 'error'],
      ['only-migrate', 'warn'],
      ['only-strict', 'warn'],
      ['switched-off', 'off'],
    ];
    const forward = mergedLevels(standIn, BOTH);
    const backward = mergedLevels(standIn, ['strict', 'migrate-from-effect']);
    expect(forward.size).toBe(6);
    expect([...forward].toSorted(([left], [right]) => left.localeCompare(right))).toStrictEqual(
      expected,
    );
    expect([...backward].toSorted(([left], [right]) => left.localeCompare(right))).toStrictEqual(
      expected,
    );
  });

  it('[CP-05] a preset that the plugin has no config for adds no rules', () => {
    const onlyStrict = { configs: { strict: [{ rules: { '@better-effect/a': 'error' } }] } };
    expect(mergedLevels(onlyStrict, ['migrate-from-effect']).size).toBe(0);
    expect([...mergedLevels(onlyStrict, STRICT_ONLY)]).toStrictEqual([['a', 'error']]);
    expect(mergedLevels({}, STRICT_ONLY).size).toBe(0);
    expect(mergedLevels({ configs: 'none' }, BOTH).size).toBe(0);
  });

  it('[CP-05] mergedLevels reads the real plugin: 60 shared plugin rules, none with different levels, nine strict-only rules', async () => {
    const plugin = await loadDefaultPlugin();
    const known = Object.keys(plugin.rules ?? {});
    const asRuns = (levels: ReadonlyMap<string, PresetLevel>): readonly string[] =>
      [...levels]
        .filter(
          ([name, level]) =>
            level !== 'off' && known.includes(name) && !name.startsWith('migrate-'),
        )
        .map(([name]) => name)
        .toSorted();
    const migrate = mergedLevels({ ...plugin }, ['migrate-from-effect']);
    const strict = mergedLevels({ ...plugin }, STRICT_ONLY);
    const both = mergedLevels({ ...plugin }, BOTH);
    const migrateRuns = asRuns(migrate);
    const strictRuns = asRuns(strict);
    const shared = migrateRuns.filter((name) => strictRuns.includes(name));
    expect(shared).toHaveLength(60);
    expect(shared.filter((name) => migrate.get(name) !== strict.get(name))).toStrictEqual([]);
    const compatIDs: readonly string[] = compatTable().map((row) => row.ruleId);
    expect(migrateRuns.filter((name) => !strictRuns.includes(name))).toStrictEqual(
      ['no-effect-import', 'no-wire-deps', 'race-semantics', ...compatIDs].toSorted(),
    );
    expect(strictRuns.filter((name) => !migrateRuns.includes(name))).toStrictEqual([
      'airlock-at-edges',
      'explicit-return-type',
      'no-dynamic-span-name',
      'no-leaky-failure-body',
      'no-tag-on-data',
      'no-unbounded-capacity',
      'no-unlisted-secret',
      'no-untyped-failure',
      'suggest-extract',
    ]);
    expect(asRuns(both)).toHaveLength(72 + compatIDs.length);
    expect(both.get('preserve-caught-error')).toBe('warn');
    expect(
      [...both]
        .filter(([name]) => name !== 'preserve-caught-error')
        .every(([name, level]) => level === (compatIDs.includes(name) ? 'warn' : 'error')),
    ).toBe(true);
  });

  it(
    '[CP-06] --format=json prints presets and findings as one object, also with no findings',
    async () => {
      const dir = await makeProject({ 'package.json': PLAIN_PACKAGE, 'src/ok.ts': CLEAN_SOURCE });
      const outcome = await valueOfOp(
        runCheckCommand(['--format=json'], await projectInfo(dir), realPorts),
      );
      expect(outcome).toStrictEqual({
        exitCode: 0,
        lines: ['{"presets":["strict"],"findings":[]}'],
      });
      const late = await makeProject({
        'package.json': PLAIN_PACKAGE,
        'src/late.ts': EFFECT_SOURCE,
      });
      const found = await valueOfOp(
        runCheckCommand(['--format=json'], await projectInfo(late), realPorts),
      );
      expect(found.lines).toHaveLength(1);
      expect(JSON.parse(found.lines[0] ?? '')).toStrictEqual({
        presets: BOTH,
        findings: [
          expect.objectContaining({ rule: '@better-effect/no-effect-import', file: 'src/late.ts' }),
        ],
      });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CP-07] the text report has one presets line before the progress line',
    async () => {
      const dir = await makeProject({
        'package.json': PLAIN_PACKAGE,
        'src/late.ts': EFFECT_SOURCE,
      });
      const outcome = await valueOfOp(runCheckCommand([], await projectInfo(dir), realPorts));
      const at = outcome.lines.findIndex((line) => line.startsWith('presets: '));
      expect(outcome.lines.filter((line) => line.startsWith('presets: '))).toStrictEqual([
        'presets: migrate-from-effect, strict',
      ]);
      expect(outcome.lines[at + 1]).toMatch(/^1 of \d+ files still use Effect$/);
      expect(outcome.lines.slice(at + 2)).toHaveLength(1);
      const plain = await makeProject({ 'package.json': PLAIN_PACKAGE, 'src/ok.ts': CLEAN_SOURCE });
      const clean = await valueOfOp(runCheckCommand([], await projectInfo(plain), realPorts));
      expect(clean.lines[0]).toBe('presets: strict');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CP-07] [regression] be-check.jsonl holds only findings',
    async () => {
      const dir = await makeProject({
        'package.json': PLAIN_PACKAGE,
        'src/late.ts': EFFECT_SOURCE,
      });
      const project = await projectInfo(dir);
      const result = await valueOfOp(check(project, NO_FLAGS, realPorts));
      await valueOfOp(runCheckCommand([], project, realPorts));
      const text = await readFileText(dir, 'be-check.jsonl');
      const entries = text.trimEnd().split('\n');
      expect(entries).toHaveLength(result.findings.length + result.warnings.length);
      expect(text).not.toContain('presets');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CP-08] the DOGFOOD line names the presets of the final run, after the agent removed the last Effect import',
    async () => {
      const dir = await makeProject({
        'package.json': PLAIN_PACKAGE,
        '.gitignore': 'node_modules/\nbe-check.jsonl\n',
        'src/late.ts': EFFECT_SOURCE,
      });
      const git = (...args: readonly string[]): string =>
        execFileSync('git', [...args], { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
      git('init', '-q', '-b', 'main');
      appendFileSync(join(dir, '.git', 'config'), FIXTURE_GIT_CONFIG);
      git('add', '-A');
      git('commit', '-q', '-m', 'base');
      const harness: PolishHarness = {
        name: 'claude-code',
        promptFile: 'built-in:scripted',
        promptHash: 'scripted',
        version: async () => Promise.resolve('1.0.0'),
        fix: async (request: PolishRequest) =>
          writeTree(request.repo, { 'src/late.ts': 'export const later = 1;\n' }),
      };
      const bin = await makeProject({ claude: '', codex: '' });
      const outcome = await valueOfOp(
        runCheckCommand(['--fix', '--yes', '--agent=claude'], await projectInfo(dir), quickPorts, {
          harness,
          env: { PATH: bin },
        }),
      );
      expect(outcome.lines.at(-1)).toBe(
        'check --fix: DOGFOOD findings=1 fixed-by-tool=0 fixed-by-agent-step=1 left=0 presets=strict',
      );
    },
    AGENT_TEST_TIMEOUT_MS,
  );

  it(
    '[CP-09] a plain file with a finding does not count as a file that uses Effect',
    async () => {
      const plain = await inProject({ 'src/span.ts': SPAN_SOURCE });
      expect(plain.findings).toHaveLength(1);
      expect(plain.progress).toStrictEqual({ files: 1, filesWithEffect: 0 });
      const mixed = await inProject({ 'src/span.ts': SPAN_SOURCE, 'src/late.ts': EFFECT_SOURCE });
      expect(mixed.progress).toStrictEqual({ files: 2, filesWithEffect: 1 });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CP-10] options.presets wins over the scan and is reported',
    async () => {
      const forced = await inProject(
        { 'src/race.ts': RACE_SOURCE },
        { ...NO_FLAGS, presets: ['migrate-from-effect'] },
      );
      expect(forced.presets).toStrictEqual(['migrate-from-effect']);
      expect(rulesIn(forced, 'src/race.ts')).toStrictEqual(['@better-effect/race-semantics']);
      const plain = await inProject(
        { 'src/late.ts': EFFECT_SOURCE },
        { ...NO_FLAGS, presets: STRICT_ONLY },
      );
      expect(plain.presets).toStrictEqual(STRICT_ONLY);
      expect(ruleNames(plain)).not.toContain('@better-effect/no-effect-import');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[CP-10] [regression] the preset constants name the strict, both and upgrade choices', () => {
    expect(PLAIN_PRESETS).toStrictEqual(STRICT_ONLY);
    expect(EFFECT_PRESETS).toStrictEqual(BOTH);
    expect(UPGRADE_PRESETS).toStrictEqual(['migrate-from-effect']);
  });

  it('[CP-10] upgrade passes migrate-from-effect to its check stage', async () => {
    const seen: CheckOptions[] = [];
    const stages = {
      ...fakeStages([], { findings: 0 }, { codemodChanged: [], generated: [], install: INSTALLED }),
      init: async () => Promise.resolve({ detections: [], lines: [] }),
      check: async (_project: unknown, options: CheckOptions) => {
        seen.push(options);
        return Promise.resolve(withFindings(0));
      },
    };
    await valueOfOp(upgrade({ ...FAKE_BASE, stages }, formatterWorld([], []).ports));
    expect(seen.map((options) => options.presets)).toStrictEqual([['migrate-from-effect']]);
  });

  it(
    '[CP-11] [regression] --format=agent output and the exit codes are unchanged',
    async () => {
      const late = await makeProject({
        'package.json': PLAIN_PACKAGE,
        'src/late.ts': EFFECT_SOURCE,
      });
      const agent = await valueOfOp(
        runCheckCommand(['--format=agent'], await projectInfo(late), realPorts),
      );
      expect(agent.exitCode).toBe(1);
      expect(agent.lines).toHaveLength(2);
      expect(agent.lines[0]).toMatch(/^src\/late\.ts:1: @better-effect\/no-effect-import: /);
      expect(agent.lines[1]).toContain('better-effect check --format=agent');
      const plain = await makeProject({ 'package.json': PLAIN_PACKAGE, 'src/ok.ts': CLEAN_SOURCE });
      const clean = await valueOfOp(
        runCheckCommand(['--format=agent'], await projectInfo(plain), realPorts),
      );
      expect(clean.exitCode).toBe(0);
      expect(clean.lines.some((line) => line.startsWith('presets'))).toBe(false);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CP-11] [regression] a project that imports Effect still reports no-effect-import',
    async () => {
      const result = await inProject({ 'src/late.ts': EFFECT_SOURCE });
      expect(rulesIn(result, 'src/late.ts')).toStrictEqual(['@better-effect/no-effect-import']);
      expect(result.exitCode).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CP-12] an Effect import in a .js, .mjs or .jsx file counts',
    async () => {
      const result = await inProject({
        'tsconfig.json': ALLOW_JS_TSCONFIG,
        'src/a.js': EFFECT_SOURCE,
        'src/b.mjs': EFFECT_SOURCE,
        'src/c.jsx': EFFECT_SOURCE,
        'src/ok.ts': CLEAN_SOURCE,
      });
      expect(result.presets).toStrictEqual(BOTH);
      expect(result.progress.filesWithEffect).toBe(3);
      expect(rulesIn(result, 'src/a.js')).toStrictEqual(['@better-effect/no-effect-import']);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    "[CP-12] require('effect') in a .cjs file counts",
    async () => {
      const result = await inProject({
        'tsconfig.json': ALLOW_JS_TSCONFIG,
        'src/old.cjs':
          "const { Schedule } = require('effect/Schedule');\nmodule.exports = { Schedule };\n",
        'src/ok.ts': CLEAN_SOURCE,
      });
      expect(result.presets).toStrictEqual(BOTH);
      expect(result.progress.filesWithEffect).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[CP-13] [regression] a preset name that is not migrate-from-effect or strict does not compile', () => {
    const named: readonly CheckPreset[] = ['migrate-from-effect', 'strict'];
    // @ts-expect-error -- CP-13: 'strcit' is not a CheckPreset
    const misspelt: readonly CheckPreset[] = ['strcit'];
    const options: CheckOptions = { ...NO_FLAGS, presets: named };
    expect(options.presets).toStrictEqual(BOTH);
    expect(misspelt).toStrictEqual(['strcit']);
  });

  it(
    '[CP-14] a kept compat piece alone is one warning and leaves the check clean',
    async () => {
      const result = await inProject({ 'src/kept.ts': KEPT_SOURCE }, MIGRATE_ONLY);
      expect(result.warnings).toStrictEqual([KEPT_WARNING]);
      expect(result.findings).toStrictEqual([]);
      expect(result.clean).toBe(true);
      expect(result.exitCode).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CP-15] a kept compat piece next to a race of ops is a warning and the race is the only finding',
    async () => {
      const result = await inProject(
        { 'src/kept.ts': KEPT_SOURCE, 'src/race.ts': RACE_SOURCE },
        MIGRATE_ONLY,
      );
      expect(result.warnings).toStrictEqual([KEPT_WARNING]);
      expect(ruleNames(result)).toStrictEqual(['@better-effect/race-semantics']);
      expect(result.clean).toBe(false);
      expect(result.exitCode).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CP-16] the text report writes the kept piece as a warning and counts one error',
    async () => {
      const dir = await makeProject({
        'package.json': PLAIN_PACKAGE,
        'src/kept.ts': KEPT_SOURCE,
        'src/late.ts': EFFECT_SOURCE,
      });
      const outcome = await valueOfOp(runCheckCommand([], await projectInfo(dir), realPorts));
      expect(outcome.lines).toContain(
        `warning: src/kept.ts:2: ${KEPT_WARNING.rule}: ${KEPT_WARNING.message}`,
      );
      expect(
        outcome.lines.filter((line) => line.startsWith('1 errors, 1 warnings, ')),
      ).toHaveLength(1);
      expect(outcome.exitCode).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CP-17] [regression] a comment in a checked file does not turn a preset error into a warning',
    async () => {
      const result = await inProject(
        {
          'src/race.ts': `/* eslint @better-effect/race-semantics: "warn" */\n${RACE_SOURCE}`,
        },
        MIGRATE_ONLY,
      );
      expect(ruleNames(result)).toStrictEqual(['@better-effect/race-semantics']);
      expect(result.warnings).toStrictEqual([]);
      expect(result.exitCode).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
