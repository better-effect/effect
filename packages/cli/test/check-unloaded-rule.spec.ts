import { afterAll, describe, expect, it } from '@rstest/core';
import { check, runCheckCommand } from '../src/check.ts';
import type { ExecResult, Ports } from '../src/ports.ts';
import type { CheckFinding } from '../src/types.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

const PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});

const OPTIONS = { strict: false, json: false, duplicates: false } as const;

const CLEAN_LINE = 'export const value = 1;';
const TAG_LINE = 'export const read = (value: { _tag: string }): string => value._tag;';
const TAG_RULE = '@better-effect/no-underscore-tag';

const source = (...lines: readonly string[]): string => [...lines, ''].join('\n');

const napSource = (...above: readonly string[]): string =>
  source(
    "import { op } from '@better-effect/core';",
    "export const nap = op<{ errors: never }>('nap')(async ({ sleep }) => {",
    ...above,
    "  await sleep('5 seconds');",
    '});',
  );

const quietPorts: Ports = {
  ...realPorts,
  exec: {
    run: async (): Promise<ExecResult> => Promise.resolve({ code: 0, stdout: '', stderr: '' }),
  },
};

async function projectWith(text: string): Promise<string> {
  return makeProject({ 'package.json': PACKAGE, 'src/a.ts': text });
}

async function findingsOf(text: string): Promise<readonly CheckFinding[]> {
  const dir = await projectWith(text);
  const result = await valueOfOp(check(await projectInfo(dir), OPTIONS, realPorts));
  return result.findings;
}

async function placesOf(text: string): Promise<readonly string[]> {
  const findings = await findingsOf(text);
  return findings.map((found) => `${found.file}:${String(found.line)} ${found.rule}`);
}

async function fixedText(text: string): Promise<string> {
  const dir = await projectWith(text);
  await valueOfOp(
    runCheckCommand(['--fix', '--yes'], await projectInfo(dir), quietPorts, { env: { PATH: '' } }),
  );
  return readFileText(dir, 'src/a.ts');
}

afterAll(cleanupProjects);

describe('check and disable comments', { timeout: PIPELINE_TEST_TIMEOUT_MS }, () => {
  it('[UR-01] a disable of a rule of another plugin is no finding', async () => {
    const text = source(
      '// eslint-disable-next-line @typescript-eslint/no-explicit-any',
      'export const value: any = 1;',
    );

    await expect(findingsOf(text)).resolves.toStrictEqual([]);
  });

  it('[UR-02] a disable under the public name silences the finding', async () => {
    const text = source(`// eslint-disable-next-line ${TAG_RULE} -- wire format`, TAG_LINE);

    await expect(findingsOf(text)).resolves.toStrictEqual([]);
  });

  it('[UR-03] a disable of a rule name that the tool does not hold is no finding', async () => {
    const text = source('// eslint-disable-next-line @better-effect/no-such-rule', CLEAN_LINE);

    await expect(findingsOf(text)).resolves.toStrictEqual([]);
  });

  it('[UR-04] an inline config of a rule of another plugin is no finding', async () => {
    const text = source('/* eslint @typescript-eslint/no-explicit-any: "error" */', CLEAN_LINE);

    await expect(findingsOf(text)).resolves.toStrictEqual([]);
  });

  it('[UR-05] a foreign disable header keeps the real finding and adds no other', async () => {
    const text = source(
      '/* eslint-disable @typescript-eslint/unbound-method, @typescript-eslint/no-explicit-any */',
      TAG_LINE,
    );

    await expect(placesOf(text)).resolves.toStrictEqual([`src/a.ts:2 ${TAG_RULE}`]);
  });

  it('[UR-06] [regression] a finding of a preset rule is reported', async () => {
    await expect(placesOf(source(TAG_LINE))).resolves.toStrictEqual([`src/a.ts:1 ${TAG_RULE}`]);
  });

  it('[UR-07] [regression] a file that cannot be parsed is reported as not analysed', async () => {
    const text = source('/* eslint-disable @typescript-eslint/no-explicit-any */', 'const = ;');

    const findings = await findingsOf(text);

    expect(
      findings.map((found) => ({
        ...found,
        message: found.message.startsWith('Could not be analysed: '),
      })),
    ).toStrictEqual([{ rule: 'CK-01', file: 'src/a.ts', line: 2, message: true }]);
  });

  it('[UR-08] a fix leaves a line that a disable under the public name covers', async () => {
    const text = napSource(
      '  // eslint-disable-next-line @better-effect/no-duration-string -- the server asks for it',
    );

    await expect(fixedText(text)).resolves.toBe(text);
  });

  it('[UR-09] a fix keeps a blanket disable comment that silences nothing', async () => {
    const text = source('// eslint-disable-next-line -- another tool reports here', CLEAN_LINE);

    await expect(fixedText(text)).resolves.toBe(text);
  });

  it('[UR-10] [regression] a fix keeps a named disable comment that silences nothing', async () => {
    const text = source(`// eslint-disable-next-line ${TAG_RULE}`, CLEAN_LINE);

    await expect(fixedText(text)).resolves.toBe(text);
  });
});
