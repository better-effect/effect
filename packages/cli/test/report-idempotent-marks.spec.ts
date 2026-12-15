import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { unreachable } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { idempotentCalls } from '../src/idempotent-marks.ts';
import { buildReport, renderMarkdown } from '../src/report.ts';
import type { MigrationReport, ReportParts } from '../src/report.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeOptions } from '../src/upgrade.ts';
import type { IdempotentMark } from '../src/types.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

afterAll(cleanupProjects);

const isMark = (value: unknown): value is IdempotentMark =>
  typeof value === 'object' &&
  value !== null &&
  typeof Reflect.get(value, 'file') === 'string' &&
  typeof Reflect.get(value, 'line') === 'number' &&
  typeof Reflect.get(value, 'op') === 'string' &&
  typeof Reflect.get(value, 'oldRetry') === 'string';

const SECTION = '## Marked idempotent, not proven';

const FETCH_MARK: IdempotentMark = {
  file: 'src/b.ts',
  line: 12,
  op: 'fetchUser',
  oldRetry: 'Effect.retry(timeout(load(id), 2_000), { times: 3 })',
};
const OTHER_MARK: IdempotentMark = {
  file: 'src/a.ts',
  line: 4,
  op: 'other',
  oldRetry: 'Effect.retry(timeout(ping(), 50), { times: 2 })',
};

function parts(idempotentMarks?: readonly IdempotentMark[]): ReportParts {
  return {
    tool: { version: '0.1.0', mappingsHash: 'abc123' },
    startedAt: '2026-11-30T10:00:00.000Z',
    finishedAt: '2026-11-30T10:00:05.000Z',
    mode: 'default',
    configHash: 'cfg1',
    project: { root: '/p', tsconfig: 'tsconfig.json', gitBefore: 'aaa111' },
    files: [
      { file: 'src/a.ts', sha256Before: 'a0', sha256After: 'a1' },
      { file: 'src/b.ts', sha256Before: 'b0', sha256After: 'b1' },
    ],
    sites: [],
    mapping: {},
    dependencies: { added: [], removed: [] },
    generated: { airlocks: [], helpers: [] },
    repairRounds: 0,
    check: {
      findings: [],
      warnings: [],
      clean: true,
      progress: { files: 2, filesWithEffect: 0 },
      exitCode: 0,
    },
    ...(idempotentMarks === undefined ? {} : { idempotentMarks }),
  };
}

function sectionOf(report: MigrationReport): readonly string[] {
  const lines = renderMarkdown(report).split('\n');
  const start = lines.indexOf(SECTION);
  if (start < 0) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  return (end < 0 ? rest : rest.slice(0, end)).filter((line) => line !== '');
}

describe('[report idempotent marks] report', () => {
  it('[SP-17] two marks give two entries in JSON and in Markdown', () => {
    const report = buildReport(parts([FETCH_MARK, OTHER_MARK]));
    expect(report.idempotentMarks).toStrictEqual([OTHER_MARK, FETCH_MARK]);
    const lines = sectionOf(report);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('src/a.ts:4');
    expect(lines[0]).toContain('other');
    expect(lines[0]).toContain(OTHER_MARK.oldRetry);
    expect(lines[1]).toContain('src/b.ts:12');
    expect(lines[1]).toContain('fetchUser');
    expect(lines[1]).toContain(FETCH_MARK.oldRetry);
  });

  it('[SP-17] no marks keep the section with a dash', () => {
    for (const report of [buildReport(parts([])), buildReport(parts())]) {
      expect(report.idempotentMarks).toStrictEqual([]);
      expect(sectionOf(report)).toStrictEqual(['-']);
    }
  });

  it('[SP-17] a retry written over several lines is shown on one line', () => {
    const multi: IdempotentMark = {
      ...OTHER_MARK,
      oldRetry: 'Effect.retry(\n  timeout(ping(), 50),\n  { times: 2 },\n)',
    };
    const report = buildReport(parts([multi]));
    expect(report.idempotentMarks[0]?.oldRetry).toBe(multi.oldRetry);
    const lines = sectionOf(report);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('Effect.retry( timeout(ping(), 50), { times: 2 }, )');
  });
});

const RETRIES = [
  "import { Duration, Effect } from 'effect';",
  '',
  "export const fetchUser = Effect.fn('fetchUser')(function* (id: string) {",
  "  const user = yield* Effect.retry(Effect.timeout(load(id), '2 seconds'), { times: 3 });",
  '  return user;',
  '});',
  '',
  'export const other = Effect.retry(Effect.timeout(ping(), Duration.millis(50)), { times: 2 });',
  '',
  'export const plain = Effect.retry(ping(), { times: 2 });',
  '',
].join('\n');

const NO_RETRY = ['export const answer = 42;', ''].join('\n');

async function migrate(source: string): Promise<{
  readonly marks: readonly IdempotentMark[];
  readonly text: string;
}> {
  const dir = await makeProject({ 'src/a.ts': source });
  const plugin = await loadRealPlugin();
  const result = await promiseOfOp(
    runCodemod({ cwd: dir, files: ['src/a.ts'], plugin }, realPorts),
  );
  return { marks: result.idempotentMarks ?? [], text: await readFileText(dir, 'src/a.ts') };
}

describe('[report idempotent marks] codemod', () => {
  it(
    '[SP-17] the real codemod reports each mark it wrote although the retry is rewritten in a later pass',
    async () => {
      const { marks, text } = await migrate(RETRIES);
      expect(marks.map((mark) => mark.op)).toStrictEqual(['fetchUser', 'other']);
      const lines = text.split('\n');
      for (const mark of marks) {
        expect(mark.file).toBe('src/a.ts');
        expect(lines[mark.line - 1]).toContain('idempotent(');
        expect(mark.oldRetry).toContain('retry(');
        expect(mark.oldRetry).not.toContain('idempotent(');
      }
      expect(marks[0]?.oldRetry).toContain('load(id)');
      expect(marks[1]?.oldRetry).toContain('ping()');
      expect(text.match(/idempotent\(/gu)).toHaveLength(2);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[SP-17] a project with no retry has no marks',
    async () => {
      const { marks } = await migrate(NO_RETRY);
      expect(marks).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

describe('[report idempotent marks] idempotentCalls', () => {
  it('[SP-17] text that is not valid code has no idempotent calls', () => {
    expect(idempotentCalls('const = idempotent((')).toStrictEqual([]);
  });

  it('[SP-17] the op name is the nearest enclosing op, else the enclosing binding, else a dash', () => {
    const text = [
      "export const fetchUser = (id: string) => op('fetchUser')(async ({ use }) => {",
      '  return await use(retry(idempotent(timeout(load(id), 2_000)), { times: 3 }));',
      '});',
      '',
      'export const other = retry(idempotent(timeout(ping(), 50)), { times: 2 });',
      '',
      'retry(idempotent(timeout(pong(), 50)), { times: 2 });',
      '',
    ].join('\n');
    expect(idempotentCalls(text)).toStrictEqual([
      { line: 2, op: 'fetchUser' },
      { line: 5, op: 'other' },
      { line: 7, op: '-' },
    ]);
  });
});

const BASE: UpgradeOptions = {
  cwd: '',
  install: false,
  bench: false,
  reportDir: 'be-migration',
  timeout: 'wait-for-cleanup',
  importStyle: 'packages',
  allowNodeMismatch: false,
  nodeVersion: 'v24.0.0',
};

describe('[report idempotent marks] upgrade', () => {
  it(
    '[SP-17] the upgrade report carries the marks of the real pipeline',
    async () => {
      const dir = await makeProject({
        'package.json': JSON.stringify({
          name: 'sample',
          type: 'module',
          engines: { node: '>=20' },
          dependencies: { effect: '3.0.0' },
        }),
        'pnpm-lock.yaml': 'lockfileVersion: 9\n',
        'src/index.ts': RETRIES,
      });
      await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
      const plugin = await loadRealPlugin();
      const ports = {
        ...realPorts,
        git: {
          isClean: async () => Promise.resolve(true),
          headSha: async () => Promise.resolve('abc1234'),
        },
      };
      await promiseOfOp(
        upgrade(
          {
            ...BASE,
            cwd: dir,
            stages: {
              codemod: async (options, p) => promiseOfOp(runCodemod({ ...options, plugin }, p)),
            },
          },
          ports,
        ),
      );
      const written: unknown = JSON.parse(
        await readFile(join(dir, 'be-migration', 'report.json'), 'utf8'),
      );
      const marks: unknown =
        typeof written === 'object' && written !== null
          ? Reflect.get(written, 'idempotentMarks')
          : undefined;
      if (!Array.isArray(marks) || !marks.every(isMark)) {
        return unreachable('report.json has no idempotentMarks list');
      }
      expect(marks.map((mark) => [mark.file, mark.op])).toStrictEqual([
        ['src/index.ts', 'fetchUser'],
        ['src/index.ts', 'other'],
      ]);
      const markdown = await readFile(join(dir, 'be-migration', 'report.md'), 'utf8');
      expect(markdown).toContain(SECTION);
      expect(markdown).toContain('src/index.ts');
      expect(markdown).toContain('fetchUser');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
