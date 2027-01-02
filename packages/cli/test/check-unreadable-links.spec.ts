import type { ValueOf } from '@better-effect/core';
import { mkdir, readlink, symlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { check, runCheckCommand } from '../src/check.ts';
import { LEFT_HELPER_UNREACHABLE } from '../src/check/fix-sites.ts';
import type { CheckFixHooks, FixGenerator } from '../src/check/fix.ts';
import type { ExecResult, Ports } from '../src/ports.ts';
import { KERNEL_REFERENCE, PACKAGE_JSON } from './support/check-fix-sites.ts';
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

const DURATION_SOURCE = [
  "import { op } from '@better-effect/core';",
  "export const nap = op<{ errors: never }>('nap')(async ({ sleep }) => {",
  "  await sleep('5 seconds');",
  '});',
  '',
].join('\n');

const FIXED = DURATION_SOURCE.replace("'5 seconds'", '5_000');

const SITE_SOURCE = [
  "import { airlock } from '@better-effect/core';",
  'declare const classify: (thrown: unknown) => Error;',
  'export const subject = airlock({ classify });',
  '',
].join('\n');

const HELPER = 'test/support/classifying-airlock.ts';
const SHARED_HELPER = `packages/kernel/${HELPER}`;
const MISSING_TARGET = 'missing-target.ts';
const DURATION_RULE = '@better-effect/no-duration-string';
const INTERNAL = 'better-effect check: internal error: ';

const DANGLING_MESSAGE =
  'Could not be analysed: this link points to a file that does not exist. Repair the link or remove it.';
const LOOP_MESSAGE =
  'Could not be analysed: this link is part of a symlink loop. Repair the link or remove it.';

type Kind = 'dangling' | 'loop';

const MESSAGES: Readonly<Record<Kind, string>> = {
  dangling: DANGLING_MESSAGE,
  loop: LOOP_MESSAGE,
};

const quietExec = {
  run: async (): Promise<ExecResult> => Promise.resolve({ code: 0, stdout: '', stderr: '' }),
};
const quiet: Ports = { ...realPorts, exec: quietExec };

afterAll(cleanupProjects);

const targetOf = (kind: Kind, path: string): string =>
  kind === 'loop' ? (path.split('/').at(-1) ?? path) : MISSING_TARGET;

async function link(dir: string, path: string, target: string): Promise<void> {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await symlink(target, join(dir, path));
}

async function projectWith(
  files: Readonly<Record<string, string>>,
  links: Readonly<Record<string, string>>,
): Promise<string> {
  const dir = await makeProject({ 'package.json': PACKAGE, ...files });
  for (const [path, target] of Object.entries(links)) await link(dir, path, target);
  return dir;
}

const linkedTo = async (dir: string, path: string): Promise<string> => readlink(join(dir, path));

async function checked(dir: string): Promise<ValueOf<ReturnType<typeof check>>> {
  const options = { strict: false, json: false, duplicates: false };
  return valueOfOp(check(await projectInfo(dir), options, realPorts));
}

async function run(
  dir: string,
  args: readonly string[],
  hooks: CheckFixHooks = {},
): Promise<ValueOf<ReturnType<typeof runCheckCommand>>> {
  return valueOfOp(runCheckCommand(args, await projectInfo(dir), quiet, hooks));
}

type Finding = ValueOf<ReturnType<typeof check>>['findings'][number];

const byFile = (findings: readonly Finding[]): readonly Finding[] =>
  findings.toSorted((left, right) => (left.file < right.file ? -1 : 1));

const places = (findings: readonly Finding[]): readonly string[] =>
  byFile(findings).map((finding) => `${finding.file} ${finding.rule}`);

const linkFinding = (file: string, kind: Kind): Finding => ({
  rule: 'CK-01',
  file,
  message: MESSAGES[kind],
});

const linkLine = (file: string, kind: Kind): string => `${file}: CK-01: ${MESSAGES[kind]}`;

async function durationFinding(): Promise<Finding> {
  const dir = await projectWith({ 'src/a.ts': DURATION_SOURCE }, {});
  const { findings } = await checked(dir);
  expect(places(findings)).toStrictEqual([`src/a.ts ${DURATION_RULE}`]);
  const [found] = findings;
  expect(found).toBeDefined();
  return found ?? { rule: DURATION_RULE, file: 'src/a.ts', message: '' };
}

function withLink(
  lines: readonly string[],
  at: number,
  added: string,
  errors: number,
): readonly string[] {
  const before = `${String(errors)} errors, `;
  const after = `${String(errors + 1)} errors, `;
  return lines
    .toSpliced(at, 0, added)
    .map((line) => (line.startsWith(before) ? line.replace(before, after) : line));
}

const startingWith = (lines: readonly string[], prefix: string): readonly string[] =>
  lines.filter((line) => line.startsWith(prefix));

const changedLine = (file: string): string =>
  `check --fix: ${file} changed after the fixes were computed; no files changed. Run better-effect check --fix again.`;

const made: FixGenerator = {
  id: 'made',
  generate: async ({ read }) => [
    { file: 'src/new.ts', text: `${(await read('src/new.ts')) ?? ''}export const made = 1;\n` },
  ],
};

describe(
  'check with a source link that cannot be read',
  { timeout: PIPELINE_TEST_TIMEOUT_MS },
  () => {
    const BESIDE: readonly (readonly [string, Kind])[] = [
      ['CKL-01', 'dangling'],
      ['CKL-02', 'loop'],
    ];

    for (const [id, kind] of BESIDE) {
      it(`[${id}] a ${kind} link is one finding beside the finding of another file`, async () => {
        const found = await durationFinding();
        const clean = await projectWith({ 'src/a.ts': DURATION_SOURCE }, {});
        const dir = await projectWith(
          { 'src/a.ts': DURATION_SOURCE },
          { 'src/new.ts': targetOf(kind, 'src/new.ts') },
        );
        const expected = [found, linkFinding('src/new.ts', kind)];

        const first = await checked(dir);
        const second = await checked(dir);
        const baseline = await run(clean, []);
        const outcome = await run(dir, []);

        expect(byFile(first.findings)).toStrictEqual(expected);
        expect(byFile(second.findings)).toStrictEqual(expected);
        expect(first.exitCode).toBe(1);
        expect(outcome.lines).toStrictEqual(
          withLink(baseline.lines, 1, linkLine('src/new.ts', kind), 1),
        );
        expect(outcome.exitCode).toBe(1);
      });
    }

    const FIXES: readonly (readonly [string, Kind, readonly string[]])[] = [
      ['CKL-03', 'dangling', []],
      ['CKL-04', 'loop', []],
      ['CKL-05', 'loop', ['src']],
    ];

    for (const [id, kind, scope] of FIXES) {
      it(`[${id}] --fix --yes ${scope.join(' ')} writes the fixes beside a ${kind} link and keeps it`, async () => {
        const clean = await projectWith({ 'src/a.ts': FIXED }, {});
        const target = targetOf(kind, 'src/new.ts');
        const dir = await projectWith({ 'src/a.ts': DURATION_SOURCE }, { 'src/new.ts': target });

        const outcome = await run(dir, ['--fix', '--yes', ...scope]);
        const baseline = await run(clean, []);

        expect(outcome.lines).toStrictEqual([
          'fixed: src/a.ts (lint)',
          ...withLink(baseline.lines, 0, linkLine('src/new.ts', kind), 0),
        ]);
        expect(outcome.exitCode).toBe(1);
        await expect(readFileText(dir, 'src/a.ts')).resolves.toBe(FIXED);
        await expect(linkedTo(dir, 'src/new.ts')).resolves.toBe(target);
      });
    }

    const DURING: readonly (readonly [string, Kind])[] = [
      ['CKL-06', 'dangling'],
      ['CKL-07', 'loop'],
    ];

    for (const [id, kind] of DURING) {
      it(`[${id}] a ${kind} link that appears during the question gives the changed-file line and the report`, async () => {
        const clean = await projectWith({ 'src/a.ts': DURATION_SOURCE }, {});
        const target = targetOf(kind, 'src/new.ts');
        const dir = await projectWith({ 'src/a.ts': DURATION_SOURCE }, {});
        const ask = async (): Promise<string> => {
          await link(dir, 'src/new.ts', target);
          return 'y';
        };

        const outcome = await run(dir, ['--fix'], {
          interaction: { interactive: true, ask },
          generators: [made],
        });
        const baseline = await run(clean, []);

        expect(outcome.lines).toStrictEqual([
          changedLine('src/new.ts'),
          ...withLink(baseline.lines, 1, linkLine('src/new.ts', kind), 1),
        ]);
        expect(outcome.exitCode).toBe(1);
        await expect(readFileText(dir, 'src/a.ts')).resolves.toBe(DURATION_SOURCE);
        await expect(linkedTo(dir, 'src/new.ts')).resolves.toBe(target);
      });
    }

    it('[CKL-08] a link with glob characters in its name does not hide the file that the pattern matches', async () => {
      const found = await durationFinding();
      const dir = await projectWith(
        { 'src/i.ts': DURATION_SOURCE },
        { 'src/[i].ts': MISSING_TARGET },
      );

      const result = await checked(dir);

      expect(byFile(result.findings)).toStrictEqual([
        linkFinding('src/[i].ts', 'dangling'),
        { ...found, file: 'src/i.ts' },
      ]);
    });

    it('[CKL-09] a link that is the only source of the project is the one finding of the report', async () => {
      const dir = await projectWith({}, { 'src/new.ts': MISSING_TARGET });

      const result = await checked(dir);

      expect(result.findings).toStrictEqual([linkFinding('src/new.ts', 'dangling')]);
      expect(result.progress.files).toBe(0);
      expect(result.exitCode).toBe(1);
    });

    it('[CKL-10] names each of three links once, also one in a folder that starts with a dot', async () => {
      const found = await durationFinding();
      const dir = await projectWith(
        { 'src/a.ts': DURATION_SOURCE },
        {
          'src/new.ts': MISSING_TARGET,
          'src/.hidden/b.ts': 'b.ts',
          'src/z.ts': MISSING_TARGET,
        },
      );

      const result = await checked(dir);

      expect(byFile(result.findings)).toStrictEqual([
        linkFinding('src/.hidden/b.ts', 'loop'),
        found,
        linkFinding('src/new.ts', 'dangling'),
        linkFinding('src/z.ts', 'dangling'),
      ]);
    });

    it('[CKL-11] names links in the airlocks folder, also a loop at the path of a template', async () => {
      const found = await durationFinding();
      const dir = await projectWith(
        { 'src/a.ts': DURATION_SOURCE },
        { 'airlocks/gone.ts': MISSING_TARGET, 'airlocks/http.ts': 'http.ts' },
      );

      const result = await checked(dir);

      expect(byFile(result.findings)).toStrictEqual([
        linkFinding('airlocks/gone.ts', 'dangling'),
        linkFinding('airlocks/http.ts', 'loop'),
        found,
      ]);
    });

    it('[CKL-12] [regression] a link to a readable file is analysed', async () => {
      const found = await durationFinding();
      const dir = await projectWith(
        { 'shared/nap.txt': DURATION_SOURCE },
        { 'src/new.ts': '../shared/nap.txt' },
      );

      const result = await checked(dir);

      expect(result.findings).toStrictEqual([{ ...found, file: 'src/new.ts' }]);
    });

    it('[CKL-13] [regression] a link named as a source that leads to a folder still ends the command', async () => {
      const dir = await projectWith(
        { 'src/a.ts': DURATION_SOURCE, 'shared/keep.txt': 'keep\n' },
        { 'src/new.ts': '../shared' },
      );

      const outcome = await run(dir, []);

      expect(outcome.exitCode).toBe(7);
      expect(outcome.lines).toHaveLength(1);
      expect(outcome.lines[0]?.startsWith(INTERNAL)).toBe(true);
      expect(outcome.lines[0]).toContain('EISDIR: ');
    });

    const BY_NAME: readonly (readonly [string, string, Kind])[] = [
      ['CKL-14', 'test/setup.ts', 'loop'],
      ['CKL-15', 'rstest.config.ts', 'loop'],
      ['CKL-16', 'rstest.config.ts', 'dangling'],
      ['CKL-17', 'eslint.config.ts', 'loop'],
      ['CKL-18', 'eslint.config.ts', 'dangling'],
    ];

    for (const [id, file, kind] of BY_NAME) {
      it(`[${id}] ${file} as a ${kind} link is one finding and the report is finished`, async () => {
        const found = await durationFinding();
        const dir = await projectWith(
          { 'src/a.ts': DURATION_SOURCE },
          { [file]: targetOf(kind, file) },
        );
        const clean = await projectWith({ 'src/a.ts': DURATION_SOURCE }, {});

        const result = await checked(dir);
        const baseline = await run(clean, []);
        const outcome = await run(dir, []);

        expect(byFile(result.findings)).toStrictEqual(byFile([found, linkFinding(file, kind)]));
        expect(result.exitCode).toBe(1);
        expect(startingWith(outcome.lines, INTERNAL)).toStrictEqual([]);
        expect(startingWith(outcome.lines, `${file}:`)).toStrictEqual([linkLine(file, kind)]);
        expect(startingWith(outcome.lines, 'src/a.ts:')).toStrictEqual(
          startingWith(baseline.lines, 'src/a.ts:'),
        );
        expect(outcome.exitCode).toBe(1);
      });
    }

    const HELPERS: readonly (readonly [
      string,
      string,
      string,
      string,
      Readonly<Record<string, string>>,
    ])[] = [
      ['CKL-19', 'the own helper', HELPER, 'test/a.spec.ts', { 'tsconfig.spec.json': '{}' }],
      [
        'CKL-20',
        'a shared helper of another package',
        SHARED_HELPER,
        'packages/core/test/a.spec.ts',
        {
          'packages/core/tsconfig.spec.json': KERNEL_REFERENCE,
          'packages/kernel/tsconfig.spec.json': '{}',
        },
      ],
    ];

    for (const [id, name, helper, spec, configs] of HELPERS) {
      it(`[${id}] --fix --yes with ${name} as a loop fixes the other file and leaves the site`, async () => {
        const dir = await projectWith(
          {
            ...configs,
            'package.json': PACKAGE_JSON,
            'src/a.ts': DURATION_SOURCE,
            [spec]: SITE_SOURCE,
          },
          { [helper]: 'classifying-airlock.ts' },
        );

        const outcome = await run(dir, ['--fix', '--yes']);

        expect(outcome.lines.slice(0, 2)).toStrictEqual([
          'fixed: src/a.ts (lint)',
          `check --fix: ${spec}:3 @better-effect/airlock-at-edges: left for the agent: ${LEFT_HELPER_UNREACHABLE}`,
        ]);
        expect(startingWith(outcome.lines, `${helper}:`)).toStrictEqual([linkLine(helper, 'loop')]);
        expect(outcome.exitCode).toBe(1);
        await expect(readFileText(dir, 'src/a.ts')).resolves.toBe(FIXED);
        await expect(readFileText(dir, spec)).resolves.toBe(SITE_SOURCE);
        await expect(linkedTo(dir, helper)).resolves.toBe('classifying-airlock.ts');
      });
    }

    const KEPT: readonly (readonly [string, string, string, string, string])[] = [
      ['CKL-21', 'the folder airlocks is a loop', 'airlocks', 'airlocks', 'ELOOP'],
      ['CKL-22', 'the folder test is a loop', 'test', 'test', 'ELOOP'],
      ['CKL-23', '.eslintrc.json is a dangling link', '.eslintrc.json', 'missing.json', 'ENOENT'],
    ];

    for (const [id, name, path, target, code] of KEPT) {
      it(`[${id}] [regression] ${name}: the command still ends with ${code}`, async () => {
        const dir = await projectWith({ 'src/a.ts': DURATION_SOURCE }, { [path]: target });

        const outcome = await run(dir, []);

        expect(outcome.exitCode).toBe(7);
        expect(outcome.lines).toHaveLength(1);
        expect(outcome.lines[0]?.startsWith(INTERNAL)).toBe(true);
        expect(outcome.lines[0]).toContain(` failed: ${code}: `);
      });
    }
  },
);
