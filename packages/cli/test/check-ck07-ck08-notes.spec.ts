import type { ValueOf } from '@better-effect/core';
import { MAPPING } from '@better-effect/lint/internal';
import { afterAll, describe, expect, it } from '@rstest/core';
import { check, runCheckCommand } from '../src/check.ts';
import { readReport } from '../src/check/migration-report.ts';
import { nodeFs } from '../src/node-host.ts';
import type { Ports } from '../src/ports.ts';
import { REPORT_DIR } from '../src/report-model.ts';
import type { FileRecord, SiteRecord } from '../src/report-model.ts';
import type { CheckFinding, CheckResult } from '../src/types.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  makeProject,
  projectInfo,
  quietTscPorts,
  realPorts,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

const OPTIONS = { strict: false, json: false, duplicates: false } as const;

const REPORT_PATH = `${REPORT_DIR}/report.json`;

const PACKAGE = JSON.stringify({ name: 'noted', dependencies: { '@better-effect/core': '1.0.0' } });

const SOURCE = [
  "import { op } from '@better-effect/core';",
  "export const ready = op<{ errors: never }>('ready')(async () => true);",
  '',
].join('\n');

const EFFECT_SOURCE = "export { Schedule } from 'effect/Schedule';\n";

const NPM_LOCKFILE = JSON.stringify({
  lockfileVersion: 3,
  packages: {
    '': { dependencies: { carrier: '2.0.0' } },
    'node_modules/carrier': { version: '2.0.0', dependencies: { '@effect/platform': '0.2.0' } },
    'node_modules/@effect/platform': { version: '0.2.0' },
  },
});

const MENTIONS: Readonly<Record<string, string>> = {
  'README.md': ['# App', '', 'We still call Effect.tryPromise here.', ''].join('\n'),
  'docs/guide.md': ['Write `Effect.gen(...)`, never a bare Effect.gen.', ''].join('\n'),
};

const NO_MENTIONS = [
  'MyEffect.gen and _Effect.gen are our own names.',
  'Effect.generate, Effect.gen2 and Effect.gen$ are longer names.',
  '',
].join('\n');

const REASON_RACE = 'the loser is not interrupted';
const REASON_SCOPE = 'the scope has no direct form';

function site(
  line: number,
  outcome: SiteRecord['outcome'],
  fallback?: NonNullable<SiteRecord['fallback']>,
): SiteRecord {
  return {
    id: `src/a.ts:${String(line)}:1`,
    line,
    column: 1,
    from: { module: 'effect', name: 'Effect.gen' },
    to: { kind: 'native' },
    row: { id: 'row', ref: 'ref' },
    group: 'MG-01',
    outcome,
    confidence: 'low',
    semantics: [],
    decisions: [],
    ...(fallback === undefined ? {} : { fallback }),
  };
}

function reportOf(sites: readonly SiteRecord[]): string {
  const file: FileRecord = {
    file: 'src/a.ts',
    changed: true,
    sha256Before: 'before',
    sha256After: 'after',
    sites,
  };
  return JSON.stringify({ schemaVersion: 1, files: [file] });
}

const OLD_FALLBACK_SITE = {
  ...site(12, 'fallback'),
  fallback: { kind: 'F1', reason: REASON_RACE },
};

const FALLBACK_REPORT = JSON.stringify({
  schemaVersion: 1,
  files: [
    {
      file: 'src/a.ts',
      sites: [
        site(4, 'fallback', { kind: 'f1', reason: REASON_RACE }),
        site(6, 'exact'),
        site(9, 'fallback', { kind: 'f2', reason: REASON_SCOPE }),
        OLD_FALLBACK_SITE,
      ],
    },
  ],
});

const FOREIGN_REPORTS: readonly (readonly [string, string])[] = [
  ['no fallback site', reportOf([site(6, 'exact')])],
  ['broken JSON', '{ "files": ['],
  ['the value null', 'null'],
  ['a list at the top', '[]'],
  ['a string at the top', '"files"'],
  ['an empty object', '{}'],
  ['files that are no list', '{ "files": {} }'],
  ['files that are no records', '{ "files": [null, 7] }'],
  ['sites that are no list', '{ "files": [{ "file": "src/a.ts", "sites": "none" }] }'],
  ['sites that are no records', '{ "files": [{ "file": "src/a.ts", "sites": [null, "x", {}] }] }'],
];

const NOTED_PROJECT: Readonly<Record<string, string>> = {
  'package.json': PACKAGE,
  'src/late.ts': EFFECT_SOURCE,
  'package-lock.json': NPM_LOCKFILE,
};

const NOTE_SOURCES: Readonly<Record<string, string>> = {
  'README.md': 'Effect.gen was here.\n',
  [REPORT_PATH]: reportOf([site(4, 'fallback', { kind: 'f1', reason: REASON_RACE })]),
};

async function checked(
  files: Readonly<Record<string, string>>,
  ports: Ports = realPorts,
): Promise<CheckResult> {
  const dir = await makeProject({ 'package.json': PACKAGE, 'src/a.ts': SOURCE, ...files });
  return valueOfOp(check(await projectInfo(dir), OPTIONS, ports));
}

async function printed(
  files: Readonly<Record<string, string>>,
  args: readonly string[],
): Promise<ValueOf<ReturnType<typeof runCheckCommand>>> {
  const dir = await makeProject(files);
  return valueOfOp(runCheckCommand(args, await projectInfo(dir), quietTscPorts));
}

function notesOf(result: CheckResult, rule: string): readonly CheckFinding[] {
  return (result.notes ?? [])
    .filter((note) => note.rule === rule)
    .toSorted((left, right) => {
      const nameResult = left.file.localeCompare(right.file);
      const lineDelta = (left.line ?? 0) - (right.line ?? 0);
      return nameResult !== 0 ? nameResult : lineDelta;
    });
}

function placesOf(notes: readonly CheckFinding[]): readonly string[] {
  return notes.map((note) => `${note.file}:${String(note.line)}`);
}

function expectUntouched(result: CheckResult): void {
  expect(result.findings).toStrictEqual([]);
  expect(result.warnings).toStrictEqual([]);
  expect(result.clean).toBe(true);
  expect(result.exitCode).toBe(0);
}

function unreadable(name: string): Ports {
  return {
    ...realPorts,
    fs: {
      ...nodeFs,
      readText: async (path) =>
        path.endsWith(name)
          ? Promise.reject(new Error(`no access: ${path}`))
          : nodeFs.readText(path),
    },
  };
}

afterAll(cleanupProjects);

describe('check notes', () => {
  it(
    '[CN-01][regression] each fallback site of the last upgrade report is one CK-07 note',
    async () => {
      const result = await checked({ [REPORT_PATH]: FALLBACK_REPORT });
      const notes = notesOf(result, 'CK-07');
      expect(placesOf(notes)).toStrictEqual(['src/a.ts:4', 'src/a.ts:9', 'src/a.ts:12']);
      expect(result.notes).toHaveLength(3);
      expect(notes[0]?.message).toBe(
        `The last upgrade used a fallback here (f1: ${REASON_RACE}). Review the site and rewrite it by hand if the behaviour differs.`,
      );
      expect(notes[1]?.message).toBe(
        `The last upgrade used a fallback here (f2: ${REASON_SCOPE}). Review the site and rewrite it by hand if the behaviour differs.`,
      );
      expect(notes[2]?.message).toBe(
        `The last upgrade used a fallback here (F1: ${REASON_RACE}). Review the site and rewrite it by hand if the behaviour differs.`,
      );
      expectUntouched(result);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CN-02] [regression] a project without an upgrade report has no CK-07 note',
    async () => {
      const result = await checked({});
      expect(notesOf(result, 'CK-07')).toStrictEqual([]);
      expectUntouched(result);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  for (const [what, report] of FOREIGN_REPORTS) {
    it(
      `[CN-02] [regression] a report with ${what} gives no CK-07 note and no error`,
      async () => {
        const result = await checked({ [REPORT_PATH]: report });
        expect(notesOf(result, 'CK-07')).toStrictEqual([]);
        expectUntouched(result);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  it(
    '[CN-03] each markdown line that names a retired API is one CK-08 note',
    async () => {
      expect(MAPPING).toBeDefined();
      const keys = new Set(MAPPING.map((row) => row.key));
      expect(['Effect.tryPromise', 'Effect.gen'].filter((key) => !keys.has(key))).toStrictEqual([]);
      const result = await checked({ ...MENTIONS, 'docs/names.md': NO_MENTIONS });
      const notes = notesOf(result, 'CK-08');
      expect(placesOf(notes)).toStrictEqual(['docs/guide.md:1', 'README.md:3']);
      expect(notes[0]?.message).toBe(
        '`Effect.gen` is a retired Effect API. Update this text to the better-effect replacement.',
      );
      expect(notes[1]?.message).toBe(
        '`Effect.tryPromise` is a retired Effect API. Update this text to the better-effect replacement.',
      );
      expectUntouched(result);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CN-03] the note names the longest mapping key that matches',
    async () => {
      expect(MAPPING).toBeDefined();
      const keys = new Set(MAPPING.map((row) => row.key));
      expect(['pipe', 'Function.pipe'].filter((key) => !keys.has(key))).toStrictEqual([]);
      const result = await checked({ 'NOTES.md': 'Replace Function.pipe by hand.\n' });
      const notes = notesOf(result, 'CK-08');
      expect(placesOf(notes)).toStrictEqual(['NOTES.md:1']);
      expect(notes[0]?.message).toBe(
        '`Function.pipe` is a retired Effect API. Update this text to the better-effect replacement.',
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CN-03] [regression] a key inside a longer name is not a mention',
    async () => {
      const result = await checked({ 'docs/names.md': NO_MENTIONS });
      expect(notesOf(result, 'CK-08')).toStrictEqual([]);
      expectUntouched(result);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CN-04] markdown in dependency, output, report and dot folders is not read',
    async () => {
      const mention = 'Effect.gen\n';
      const result = await checked({
        'README.md': mention,
        'node_modules/x/readme.md': mention,
        'be-migration/report.md': mention,
        'dist/a.md': mention,
        'coverage/a.md': mention,
        '.github/notes.md': mention,
      });
      expect(placesOf(notesOf(result, 'CK-08'))).toStrictEqual(['README.md:1']);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CN-05] [regression] markdown with no mention and an empty file give no note',
    async () => {
      const result = await checked({ 'README.md': 'Nothing old is left here.\n', 'EMPTY.md': '' });
      expect(notesOf(result, 'CK-08')).toStrictEqual([]);
      expectUntouched(result);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CN-05] a markdown file that cannot be read is passed over',
    async () => {
      const result = await checked(
        { 'broken.md': 'Effect.gen\n', 'later.md': 'Effect.gen\n' },
        unreadable('broken.md'),
      );
      expect(placesOf(notesOf(result, 'CK-08'))).toStrictEqual(['later.md:1']);
      expectUntouched(result);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CN-13] [regression] a run with nothing to note keeps the result keys and the printed lines',
    async () => {
      const result = await checked({});
      expect(Object.keys(result).toSorted()).toStrictEqual([
        'clean',
        'exitCode',
        'findings',
        'presets',
        'progress',
        'warnings',
      ]);
      const outcome = await printed(NOTED_PROJECT, []);
      expect(outcome.lines).toHaveLength(5);
      expect(outcome.lines[0]).toContain('src/late.ts:1: ');
      expect(outcome.lines[1]).toContain('warning: package-lock.json: CK-03: ');
      expect(outcome.lines[2]).toBe('presets: migrate-from-effect, strict');
      expect(outcome.lines[3]).toBe('1 of 1 files still use Effect');
      expect(outcome.lines[4]).toBe('1 errors, 1 warnings, 0 autofixable.');
      expect(outcome.exitCode).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CN-13] the text output prints the notes between the warnings and the summary',
    async () => {
      const outcome = await printed({ ...NOTED_PROJECT, ...NOTE_SOURCES, 'src/a.ts': SOURCE }, []);
      expect(outcome.lines).toHaveLength(7);
      expect(outcome.lines[1]).toContain('warning: package-lock.json: CK-03: ');
      const infos = outcome.lines.slice(2, 4).toSorted();
      expect(infos[0]).toContain('info: README.md:1: CK-08: ');
      expect(infos[1]).toContain('info: src/a.ts:4: CK-07: ');
      expect(outcome.lines[4]).toBe('presets: migrate-from-effect, strict');
      expect(outcome.lines[5]).toBe('1 of 2 files still use Effect');
      expect(outcome.lines[6]).toBe('1 errors, 1 warnings, 0 autofixable.');
      expect(outcome.exitCode).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CN-13] [regression] notes leave JSON, agent lines and agent exit status unchanged',
    async () => {
      const dir = await makeProject({ ...NOTED_PROJECT, ...NOTE_SOURCES });
      const project = await projectInfo(dir);
      const result = await valueOfOp(check(project, OPTIONS, realPorts));
      expect(result.notes).toHaveLength(2);
      const json = await valueOfOp(runCheckCommand(['--format=json'], project, quietTscPorts));
      expect(json.lines).toStrictEqual([
        JSON.stringify({ presets: result.presets, findings: result.findings }),
      ]);
      const agent = await valueOfOp(runCheckCommand(['--format=agent'], project, quietTscPorts));
      const plain = await printed(NOTED_PROJECT, ['--format=agent']);
      expect(agent.lines).toStrictEqual(plain.lines);
      expect(agent.exitCode).toBe(plain.exitCode);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CN-13] notes alone keep the exit code at 0',
    async () => {
      const files = { 'package.json': PACKAGE, 'src/a.ts': SOURCE, ...NOTE_SOURCES };
      const outcome = await printed(files, []);
      expect(outcome.exitCode).toBe(0);
      expect(outcome.lines.filter((line) => line.startsWith('info: '))).toHaveLength(2);
      const json = await printed(files, ['--format=json']);
      expect(json).toStrictEqual({
        exitCode: 0,
        lines: ['{"presets":["strict"],"findings":[]}'],
      });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[CN-3130-1] the report read is an op: a call without a run reads no file', () => {
    const reads: string[] = [];
    const ports: Ports = {
      ...realPorts,
      fs: {
        ...nodeFs,
        readText: async (path) => {
          reads.push(path);
          return Promise.resolve('{}');
        },
      },
    };
    const report = readReport('/project', ports);
    expect(typeof report).toBe('function');
    expect(reads).toStrictEqual([]);
  });
});
