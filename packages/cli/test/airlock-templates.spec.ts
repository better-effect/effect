import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { execPath } from 'node:process';
import { afterAll, describe, expect, it } from '@rstest/core';
import { checkAirlockTemplates } from '../src/check/airlock-templates.ts';
import { check, runCheckCommand } from '../src/check.ts';
import { TEMPLATES, generateModules } from '../src/generate.ts';
import { CLI_VERSION } from '../src/upgrade/run.ts';
import { httpFiles, httpText } from './support/http-files.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  PACKAGES_DIR,
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  makeProject,
  projectInfo,
  quietTscPorts,
  readFileText,
  realPorts,
} from './support/project.ts';

const RULE = 'be/airlock-differs-from-template';
const STYLE = { importStyle: 'packages', extension: '.ts' } as const;
const OLD = '// better-effect template airlocks/unknown.ts 0.0.1\n';
const FILE = 'airlocks/unknown.ts';
const EDITED = `${OLD}${TEMPLATES[FILE].text(STYLE)}export const mine = 1;\n`;
const SLEEPS =
  "import { sleep } from '@better-effect/core';\nexport const wait = () => sleep('5 seconds');\n";
const EMPTY = 'export const names = [] as readonly string[];\n';
const BASE = { 'package.json': '{"name":"p"}', 'src/a.ts': 'export const a = 1;\n' };
const AIRLOCKS = Object.entries(TEMPLATES)
  .filter(([id]) => id.startsWith('airlocks/') && id !== 'airlocks/policies.ts')
  .map(([, template]) => template);
const OXFMT = join(PACKAGES_DIR, '..', 'node_modules', 'oxfmt', 'bin', 'oxfmt');
const CONFIGS = {
  defaults: {},
  single80: { singleQuote: true, printWidth: 80 },
  double80: { printWidth: 80 },
  bare120: { semi: false, trailingComma: 'none', printWidth: 120, useTabs: true },
  avoid: { arrowParens: 'avoid' },
  avoid80: { arrowParens: 'avoid', printWidth: 80, quoteProps: 'consistent' },
};
const CODE_EDITS = [
  ['date.getUTCMonth()', 'date.getUTCMonth'],
  ['* 100 + shortYear', '* (100 + shortYear)'],
  ['const response =', 'let response ='],
  ['if (!TRANSIENT_STATUSES', 'if (TRANSIENT_STATUSES'],
  ["'Jan Feb", "'JanFeb"],
  ['readonly transient', 'transient'],
  ['(form) => form.exec(header)?.groups', 'form.exec(header)?.groups'],
  ['source?.cancel()', '(source?.cancel)()'],
  ['year - 100', 'year + 100'],
] as const;
const FORM_EDITS = [
  ['return date;', 'return (date);'],
  ['(form) =>', 'form =>'],
  ['503, 504]', '503, 504,]'],
  ['HTTPFailure = HTTPUnavailable', 'HTTPFailure = | HTTPUnavailable'],
  ['const http =', '/* mine */ const http ='],
  ['export function send', '/** Mine. */\nexport function send'],
] as const;

const olderAirlocks = (suffix: string): Readonly<Record<string, string>> =>
  Object.fromEntries(
    AIRLOCKS.map((template) => [template.path, `${OLD}${template.text(STYLE)}${suffix}`]),
  );

async function drift(files: Readonly<Record<string, string>>): Promise<readonly string[]> {
  const dir = await makeProject(files);
  const found = await valueOfOp(checkAirlockTemplates(await projectInfo(dir), realPorts));
  return found.map(({ file }) => file);
}

async function reported(edits: readonly (readonly [string, string])[]): Promise<readonly string[]> {
  const files = Object.entries(httpFiles(STYLE));
  const found: string[] = [];
  for (const [from, to] of edits) {
    expect(httpText(STYLE)).toContain(from);
    const [path, text] = files.find(([, held]) => held.includes(from)) ?? ['', ''];
    if ((await drift({ [path]: OLD + text.replace(from, to) })).length > 0) found.push(to);
  }
  return found;
}

afterAll(cleanupProjects);

describe('check: generated airlocks against the latest template', () => {
  for (const [id, strict] of [
    ['ATD-01', false],
    ['ATD-14', true],
  ] as const) {
    it(
      `[${id}] an edited airlock is one warning and exit code 0, strict ${String(strict)}`,
      async () => {
        const dir = await makeProject({ ...BASE, [FILE]: EDITED });
        const result = await valueOfOp(
          check(await projectInfo(dir), { strict, json: false, duplicates: false }, realPorts),
        );
        expect(result.findings).toStrictEqual([]);
        expect(result.warnings.map(({ rule, file }) => [rule, file])).toStrictEqual([[RULE, FILE]]);
        expect(result.warnings[0]?.message).toContain(`written from 0.0.1, latest ${CLI_VERSION}`);
        expect(result.exitCode).toBe(0);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  for (const [id, args] of [
    ['ATD-02', []],
    ['ATD-15', ['--format=json']],
    ['ATD-16', ['--format=agent']],
    ['ATD-17', ['--fix', '--yes']],
  ] as const) {
    it(
      `[${id}] check ${args.join(' ')} keeps the bytes and the mtime`,
      async () => {
        const dir = await makeProject({ ...BASE, [FILE]: EDITED });
        const before = await stat(join(dir, FILE), { bigint: true });
        const outcome = await valueOfOp(
          runCheckCommand(args, await projectInfo(dir), quietTscPorts),
        );
        const after = await stat(join(dir, FILE), { bigint: true });
        expect(outcome.exitCode).toBe(0);
        expect(await readFileText(dir, FILE)).toBe(EDITED);
        expect(after.mtimeNs).toBe(before.mtimeNs);
        expect(await readFileText(dir, 'be-check.jsonl')).toContain(RULE);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  it('[ATD-03] [regression] an older version line alone is no difference', async () => {
    expect(await drift(olderAirlocks(''))).toStrictEqual([]);
  });

  for (const [id, name, config] of [
    ['ATD-04', 'defaults', CONFIGS.defaults],
    ['ATD-18', 'single80', CONFIGS.single80],
    ['ATD-19', 'double80', CONFIGS.double80],
    ['ATD-20', 'bare120', CONFIGS.bare120],
    ['ATD-21', 'avoid', CONFIGS.avoid],
    ['ATD-22', 'avoid80', CONFIGS.avoid80],
  ] as const) {
    it(
      `[${id}] [regression] a formatted airlock is no difference: ${name}`,
      async () => {
        const dir = await makeProject({
          ...olderAirlocks(''),
          '.oxfmtrc.json': JSON.stringify(config),
        });
        const ran = await realPorts.exec.run(
          execPath,
          [OXFMT, ...AIRLOCKS.map((template) => join(dir, template.path))],
          dir,
        );
        expect([ran.code, ran.stderr]).toStrictEqual([0, '']);
        const found = await valueOfOp(checkAirlockTemplates(await projectInfo(dir), realPorts));
        expect(found.map(({ file }) => file)).toStrictEqual([]);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  it('[ATD-05] a file with no version line is not compared', async () => {
    expect(await drift({ [FILE]: 'export const mine = 1;\n' })).toStrictEqual([]);
  });

  it('[ATD-06] [regression] the kit style and the .js extension are no difference', async () => {
    const files = Object.fromEntries(
      AIRLOCKS.map((template) => [
        template.path,
        OLD + template.text({ importStyle: 'kit', extension: '.js' }),
      ]),
    );
    expect(await drift(files)).toStrictEqual([]);
  });

  it(
    '[ATD-1538-1] [regression] the message names both versions and holds no command',
    async () => {
      const dir = await makeProject({ ...BASE, [FILE]: EDITED });
      const found = await valueOfOp(checkAirlockTemplates(await projectInfo(dir), realPorts));
      expect(found.map(({ file }) => file)).toStrictEqual([FILE]);
      expect(found[0]?.message).toBe(
        `This file differs from the latest template (written from 0.0.1, latest ${CLI_VERSION}). The file is yours: check never overwrites it with the template.`,
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[ATD-08] a generated airlock starts with the version line, a helper does not', async () => {
    const dir = await makeProject({
      ...BASE,
      'src/b.ts': "import '../airlocks/unknown.ts';\nimport './migrated/flip.ts';\n",
    });
    await generateModules(await projectInfo(dir), ['src/b.ts'], realPorts);
    expect(await readFileText(dir, FILE)).toBe(
      `// better-effect template ${FILE} ${CLI_VERSION}\n${TEMPLATES[FILE].text(STYLE)}`,
    );
    expect(await readFileText(dir, 'src/migrated/flip.ts')).toBe(
      TEMPLATES['src/migrated/flip.ts'].text(STYLE),
    );
  });

  it('[ATD-09] a changed value in any airlock is a difference', async () => {
    expect(await drift(olderAirlocks('export const x = 1;\n'))).toStrictEqual(
      AIRLOCKS.map(({ path }) => path),
    );
  });

  it('[ATD-10] an edit that changes the code is a difference', async () => {
    expect(await reported(CODE_EDITS)).toStrictEqual(CODE_EDITS.map(([, to]) => to));
  });

  it('[ATD-11] [regression] redundant syntax and comments are no difference', async () => {
    expect(await reported(FORM_EDITS)).toStrictEqual([]);
  });

  it(
    '[ATD-12] check --fix --yes applies no edit to a generated airlock and names it',
    async () => {
      const held = OLD + SLEEPS;
      const dir = await makeProject({ ...BASE, [FILE]: held, 'airlocks/own.ts': SLEEPS });
      const before = await stat(join(dir, FILE), { bigint: true });
      const outcome = await valueOfOp(
        runCheckCommand(['--fix', '--yes'], await projectInfo(dir), quietTscPorts),
      );
      const after = await stat(join(dir, FILE), { bigint: true });
      expect(await readFileText(dir, FILE)).toBe(held);
      expect(after.mtimeNs).toBe(before.mtimeNs);
      expect(await readFileText(dir, 'airlocks/own.ts')).not.toContain('5 seconds');
      expect(outcome.lines.join('\n')).toContain(
        `check --fix: ${FILE} (lint): a generated airlock`,
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[ATD-13] a repair that a generated airlock did not get has no line that calls it mechanical',
    async () => {
      const held = OLD + EMPTY;
      const dir = await makeProject({ ...BASE, [FILE]: held, 'airlocks/own.ts': EMPTY });
      const outcome = await valueOfOp(
        runCheckCommand(['--fix', '--yes'], await projectInfo(dir), quietTscPorts),
      );
      const printed = outcome.lines.join('\n');
      expect(await readFileText(dir, FILE)).toBe(held);
      expect(await readFileText(dir, 'airlocks/own.ts')).not.toBe(EMPTY);
      expect(printed).toContain(`check --fix: ${FILE} (empty-assertion): a generated airlock`);
      expect(printed).toContain(
        'check --fix: airlocks/own.ts:1 @typescript-eslint/consistent-type-assertions: mechanical',
      );
      expect(printed).not.toContain(`check --fix: ${FILE}:2 `);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[ATD-23] a version line with no recipe id is not compared', async () => {
    const edited = `${TEMPLATES[FILE].text(STYLE)}export const mine = 1;\n`;
    expect(await drift({ [FILE]: `// better-effect template 0.0.1\n${edited}` })).toStrictEqual([]);
  });

  it(
    '[ATD-24] each generated airlock names its own id, and check reads that line back',
    async () => {
      const imports = AIRLOCKS.map(({ path }) => `import '../${path}';\n`).join('');
      const dir = await makeProject({ ...BASE, 'src/b.ts': imports });
      await generateModules(await projectInfo(dir), ['src/b.ts'], realPorts);
      const written = await Promise.all(
        AIRLOCKS.map(async ({ path }) => ({ path, text: await readFileText(dir, path) })),
      );
      expect(written.map(({ text }) => text.split('\n')[0])).toStrictEqual(
        AIRLOCKS.map(({ path }) => `// better-effect template ${path} ${CLI_VERSION}`),
      );
      const edited = Object.fromEntries(
        written.map(({ path, text }) => [path, `${text}export const x = 1;\n`]),
      );
      expect(await drift(edited)).toStrictEqual(AIRLOCKS.map(({ path }) => path));
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
