import { join } from 'node:path';
import { panic } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import {
  AGENT_TEST_TIMEOUT_MS,
  STRICT_ONLY,
  dogfoodLine,
  drive,
  lateFiles,
  quickPorts,
  runAgent,
} from './support/fix-agent-fixtures.ts';
import { cleanupProjects, makeProject } from './support/project.ts';

const PACKAGE = JSON.stringify({ dependencies: { '@better-effect/core': '1.0.0' } });
const SOURCE = 'export const clean = 1;\n';
const ESLINT_FILE = 'eslint.config.mjs';
const ESLINT_CONFIG =
  "export default [{ files: ['**/*.ts'], rules: { 'no-var': 'error', radix: ['warn'], 'no-eval': 'off' } }];\n";
const ESLINT_LINE = 'rules of eslint.config.mjs that check did not run (2): no-var, radix';
const BROKEN_CONFIG = "throw new Error('config is broken');\n";
const OXLINT_FILE = '.oxlintrc.json';
const OXLINT_CONFIG = JSON.stringify({
  categories: { correctness: 'off' },
  rules: { 'typescript/no-explicit-any': 'deny', 'no-var': 'error', yoda: 'off' },
  overrides: [
    {
      files: ['**/*.ts'],
      rules: { 'eslint/eqeqeq': 'warn', 'no-var': 'error', 'no-alert': 'off' },
    },
  ],
});
const LINTED_CONFIG = JSON.stringify({
  categories: { correctness: 'off' },
  rules: { '@better-effect/no-dynamic-span-name': 'error', 'no-var': 'error' },
});

async function runIn(files: Readonly<Record<string, string>>, args: readonly string[] = []) {
  const dir = await makeProject({ 'package.json': PACKAGE, 'src/clean.ts': SOURCE, ...files });
  return runAgent(dir, args, {}, quickPorts);
}

const picked = (lines: readonly string[]): readonly string[] =>
  lines.filter((line) => line.startsWith('rules of ') || line.startsWith('warning: check '));

const incomplete = (keys: string): string =>
  `warning: check does not expand ${keys} in .oxlintrc.json. The list of rules it did not run may be incomplete.`;

const OX_LINE = 'rules of .oxlintrc.json that check did not run (1): no-var';

afterAll(cleanupProjects);

describe('check: the rules that did not run', () => {
  it(
    '[RNR-01] names each rule that the ESLint config turns on',
    async () => {
      const { exitCode, lines } = await runIn({ [ESLINT_FILE]: ESLINT_CONFIG });
      expect(picked(lines)).toStrictEqual([ESLINT_LINE]);
      expect(exitCode).toBe(0);
    },
    AGENT_TEST_TIMEOUT_MS,
  );

  it(
    '[RNR-02] names the rules and the overrides of the oxlint config by their ESLint ids',
    async () => {
      const { lines } = await runIn({ [OXLINT_FILE]: OXLINT_CONFIG });
      expect(picked(lines)).toStrictEqual([
        'rules of .oxlintrc.json that check did not run (3): @typescript-eslint/no-explicit-any, eqeqeq, no-var',
      ]);
    },
    AGENT_TEST_TIMEOUT_MS,
  );

  it(
    '[RNR-03] does not name a rule that check runs',
    async () => {
      const { lines } = await runIn({ [OXLINT_FILE]: LINTED_CONFIG });
      expect(picked(lines)).toStrictEqual([OX_LINE]);
    },
    AGENT_TEST_TIMEOUT_MS,
  );

  it(
    '[RNR-04] [regression] prints no line for a project with no lint config',
    async () => {
      expect(picked((await runIn({})).lines)).toStrictEqual([]);
    },
    AGENT_TEST_TIMEOUT_MS,
  );

  it(
    '[RNR-05] a config that throws gives one warning with the cause',
    async () => {
      const { exitCode, lines } = await runIn({ [ESLINT_FILE]: BROKEN_CONFIG });
      expect(picked(lines)).toStrictEqual([
        'warning: check could not read the ESLint config: config is broken',
      ]);
      expect(exitCode).toBe(0);
    },
    AGENT_TEST_TIMEOUT_MS,
  );

  it(
    '[RNR-06] [regression] the json and agent formats do not change',
    async () => {
      for (const format of ['--format=json', '--format=agent']) {
        const plain = await runIn({}, [format]);
        const configured = await runIn({ [ESLINT_FILE]: ESLINT_CONFIG }, [format]);
        expect(configured, format).toStrictEqual(plain);
      }
    },
    AGENT_TEST_TIMEOUT_MS,
  );

  it(
    '[RNR-07] an agent run names the rules right before the DOGFOOD line',
    async () => {
      const files = { ...lateFiles(1), [ESLINT_FILE]: ESLINT_CONFIG };
      const { outcome } = await drive({ files });
      expect(outcome.lines.at(-2)).toBe(ESLINT_LINE);
      expect(outcome.lines.at(-1)).toBe(dogfoodLine([1, 0, 1, 0], STRICT_ONLY));
      expect(outcome.exitCode).toBe(0);
    },
    AGENT_TEST_TIMEOUT_MS,
  );

  it(
    '[RNR-08] warns about inherited and category rules even with no explicit rules',
    async () => {
      const inherited = { extends: ['./base.json'] };
      const disabled = { categories: { correctness: 'off' } };
      const cases = [
        { config: inherited, expected: [incomplete('extends or categories')] },
        { config: { categories: { correctness: 'error' } }, expected: [incomplete('categories')] },
        { config: disabled, expected: [] },
        { config: {}, expected: [incomplete('categories')] },
        {
          config: { categories: { correctness: 0, style: 'warn' } },
          expected: [incomplete('categories')],
        },
        {
          config: { ...disabled, ...inherited, rules: { 'no-var': 2 } },
          expected: [incomplete('extends'), OX_LINE],
        },
      ];
      for (const { config, expected } of cases) {
        const input = JSON.stringify(config);
        const { lines, exitCode } = await runIn({ [OXLINT_FILE]: input });
        expect(picked(lines), input).toStrictEqual(expected);
        expect(exitCode, input).toBe(0);
      }
    },
    AGENT_TEST_TIMEOUT_MS,
  );

  it(
    '[RNR-09] keeps the other config when one config fails',
    async () => {
      const broken = await runIn({ [ESLINT_FILE]: BROKEN_CONFIG, [OXLINT_FILE]: LINTED_CONFIG });
      expect(picked(broken.lines)).toStrictEqual([
        'warning: check could not read the ESLint config: config is broken',
        OX_LINE,
      ]);
      const commented = await runIn({
        [ESLINT_FILE]: ESLINT_CONFIG,
        [OXLINT_FILE]: '{ /* x */ }',
      });
      expect(picked(commented.lines)).toStrictEqual([
        expect.stringMatching(/^warning: check could not read \.oxlintrc\.json: .+/),
        ESLINT_LINE,
      ]);
      expect([broken.exitCode, commented.exitCode]).toStrictEqual([0, 0]);
    },
    AGENT_TEST_TIMEOUT_MS,
  );

  it(
    '[RNR-10] --fix without an agent merges the rules of both configs once',
    async () => {
      const files = { [ESLINT_FILE]: ESLINT_CONFIG, [OXLINT_FILE]: OXLINT_CONFIG };
      const { lines, exitCode } = await runIn(files, ['--fix', '--yes', 'src/clean.ts']);
      expect(picked(lines)).toStrictEqual([
        'rules of eslint.config.mjs, .oxlintrc.json that check did not run (4): @typescript-eslint/no-explicit-any, eqeqeq, no-var, radix',
      ]);
      expect(exitCode).toBe(0);
    },
    AGENT_TEST_TIMEOUT_MS,
  );

  it(
    '[RNR-11] discovers parent ESLint configs and reads oxlint only at the project root',
    async () => {
      const dir = await makeProject({
        [ESLINT_FILE]: ESLINT_CONFIG,
        [OXLINT_FILE]: OXLINT_CONFIG,
        'child/package.json': PACKAGE,
        'child/src/clean.ts': SOURCE,
      });
      const { lines } = await runAgent(join(dir, 'child'), [], {}, quickPorts);
      expect(picked(lines)).toStrictEqual([
        'rules of ../eslint.config.mjs that check did not run (2): no-var, radix',
      ]);
    },
    AGENT_TEST_TIMEOUT_MS,
  );
});

const RADIX_CONFIG = "export default [{ files: ['**/*.ts'], rules: { radix: 'error' } }];\n";
const RADIX_LINE = 'rules of eslint.config.mjs that check did not run (1): radix';
const ESLINT_WARNING = 'warning: check could not read the ESLint config: ';
const OXLINT_WARNING = 'warning: check could not read .oxlintrc.json: ';
const BOTH_CONFIGS = { [ESLINT_FILE]: RADIX_CONFIG, [OXLINT_FILE]: LINTED_CONFIG };

async function rejectedRead(
  file: string,
  files: Readonly<Record<string, string>> = BOTH_CONFIGS,
  args: readonly string[] = [],
  cause: unknown = new Error('EACCES'),
  allowed = 0,
) {
  const dir = await makeProject({ 'package.json': PACKAGE, 'src/clean.ts': SOURCE, ...files });
  let reads = 0;
  const fs = {
    ...quickPorts.fs,
    readText: async (path: string) => {
      if (path === join(dir, file)) {
        reads += 1;
        if (reads > allowed) return panic(cause);
      }
      return quickPorts.fs.readText(path);
    },
  };
  return runAgent(dir, args, {}, { ...quickPorts, fs });
}

describe('check keeps a partial rule report', { timeout: AGENT_TEST_TIMEOUT_MS }, () => {
  it('[RNR-12] a root ESLint read fails during CK-04', async () => {
    const { lines, exitCode } = await rejectedRead(ESLINT_FILE);
    expect(picked(lines)).toStrictEqual([`${ESLINT_WARNING}EACCES`, OX_LINE]);
    expect(exitCode).toBe(0);
  });

  it('[RNR-13] a root oxlint read fails during CK-04', async () => {
    const { lines, exitCode } = await rejectedRead(OXLINT_FILE);
    expect(picked(lines)).toStrictEqual([`${OXLINT_WARNING}EACCES`, RADIX_LINE]);
    expect(exitCode).toBe(0);
  });

  it('[RNR-14] --fix retains a CK-04 finding in a readable config', async () => {
    const files = { ...BOTH_CONFIGS, [ESLINT_FILE]: `// 'effect'\n${RADIX_CONFIG}` };
    const { lines, exitCode } = await rejectedRead(OXLINT_FILE, files, ['--fix', '--yes']);
    expect(picked(lines)).toStrictEqual([`${OXLINT_WARNING}EACCES`, RADIX_LINE]);
    expect(lines).toContain(
      'eslint.config.mjs:1: CK-04: `effect` is still referenced here (externals, aliases, plugins or setup); remove the reference.',
    );
    expect(exitCode).toBe(1);
  });

  it('[RNR-15] [regression] machine formats and unrelated reads still fail', async () => {
    const files = { ...BOTH_CONFIGS, 'vite.config.js': '' };
    for (const format of ['--format=json', '--format=agent', '--format=text']) {
      const file = format === '--format=text' ? 'vite.config.js' : OXLINT_FILE;
      const outcome = await rejectedRead(file, files, [format]);
      expect(outcome, format).toStrictEqual({
        exitCode: 7,
        lines: ['better-effect check: internal error: EACCES'],
      });
    }
  });

  it('[RNR-16] an ESLint failure can have an unusable message', async () => {
    const causes = [
      'Object.create(null)',
      "Object.defineProperty(new Error(), 'message', { get() { throw new Error('getter'); } })",
      'Object.assign(new Error(), { message: 42 })',
      'new Error()',
    ];
    for (const cause of causes) {
      const files = { ...BOTH_CONFIGS, [ESLINT_FILE]: `throw ${cause};\n` };
      const { lines, exitCode } = await runIn(files);
      expect(picked(lines), cause).toStrictEqual([`${ESLINT_WARNING}unknown error`, OX_LINE]);
      expect(exitCode, cause).toBe(0);
    }
  });

  it('[RNR-17] a late oxlint failure can have an unusable message', async () => {
    const hostile = Object.defineProperty(new Error(), 'message', {
      get: () => panic(new Error('getter')),
    });
    const causes: readonly unknown[] = [
      Object.create(null),
      hostile,
      Object.assign(new Error(), { message: 42 }),
      new Error(),
    ];
    for (const cause of causes) {
      const { lines, exitCode } = await rejectedRead(OXLINT_FILE, BOTH_CONFIGS, [], cause, 1);
      expect(picked(lines)).toStrictEqual([`${OXLINT_WARNING}unknown error`, RADIX_LINE]);
      expect(exitCode).toBe(0);
    }
  });

  it('[RNR-18] [regression] multiline causes keep the readable text', async () => {
    const cause = new Error('first\r\nsecond');
    const { lines, exitCode } = await rejectedRead(OXLINT_FILE, BOTH_CONFIGS, [], cause, 1);
    expect(picked(lines)).toStrictEqual([`${OXLINT_WARNING}first second`, RADIX_LINE]);
    expect(exitCode).toBe(0);
  });

  it('[RNR-19] escapes line breaks after counting and sorting the original ids', async () => {
    const rules = { 'one\ntwo': 2, 'one\rtwo': 2, 'one\r\ntwo': 2, 'one\\ntwo': 2 };
    const config = JSON.stringify({ categories: { correctness: 0 }, rules });
    const { lines, exitCode } = await runIn({ [OXLINT_FILE]: config });
    expect(picked(lines)).toStrictEqual([
      'rules of .oxlintrc.json that check did not run (4): one\\ntwo, one\\r\\ntwo, one\\rtwo, one\\ntwo',
    ]);
    expect(exitCode).toBe(0);
  });

  it('[RNR-20] escapes the relative config path only for display', async () => {
    const { lines, exitCode } = await runIn({
      [`nested\nfolder/${ESLINT_FILE}`]: RADIX_CONFIG,
      'nested\nfolder/src/clean.ts': SOURCE,
    });
    expect(picked(lines)).toStrictEqual([
      'rules of nested\\nfolder/eslint.config.mjs that check did not run (1): radix',
    ]);
    expect(exitCode).toBe(0);
  });
});
