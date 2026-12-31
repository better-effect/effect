import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import type { Ports } from '../src/ports.ts';
import { buildReport, renderMarkdown } from '../src/report.ts';
import type { ReportParts } from '../src/report-model.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeStages } from '../src/upgrade.ts';
import {
  FIXTURE_TSCONFIG,
  realPorts,
  writeTree,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

const NOTE =
  'Every migrated op is named where it is defined and now records a span of that name; the old code recorded spans only where it asked for them, so with tracing on a trace holds more spans than before.';

const CORE = "import { op } from '@better-effect/core';\n";
const ONE_OP = `${CORE}export const load = op('load')(async () => 1);\n`;
const TWO_OPS = `${ONE_OP}export const save = op('save')(async () => 2);\n`;
const OLD = 'export const old = 1;\n';

type Files = Readonly<Record<string, string>>;

const tops: string[] = [];

afterAll(async () => {
  await Promise.all(tops.splice(0).map(async (dir) => rm(dir, { recursive: true, force: true })));
});

async function project(files: Files): Promise<string> {
  const top = await mkdtemp(join(tmpdir(), 'be-spans-'));
  tops.push(top);
  const dir = join(top, 'proj');
  await mkdir(join(dir, '.git'), { recursive: true });
  await writeTree(dir, {
    'package.json': JSON.stringify({ name: 'app', engines: { node: '>=20' } }),
    'pnpm-lock.yaml': 'lockfileVersion: 9\n',
    'tsconfig.json': FIXTURE_TSCONFIG,
    ...files,
  });
  return dir;
}

interface Scenario {
  readonly after: Files;
  readonly findings?: number;
  readonly ports?: Ports;
  readonly beforeCheckEnds?: () => void;
}

function stages(dir: string, scenario: Scenario): Partial<UpgradeStages> {
  const findings = Array.from({ length: scenario.findings ?? 0 }, (_, index) => ({
    rule: '@better-effect/forward-signal',
    file: 'src/index.ts',
    line: index + 1,
    message: 'finding',
  }));
  return {
    codemod: async () => {
      await writeTree(dir, scenario.after);
      return {
        passes: 1,
        changedFiles: Object.keys(scenario.after),
        maxPassesReached: false,
        errors: [],
        applied: [],
        residual: [],
      };
    },
    compose: async () => Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] }),
    planDependencies: () => ({ packageJsonPath: 'package.json', changes: [], install: false }),
    applyDependencies: async (_project, plan) =>
      Promise.resolve({
        changes: plan.changes,
        installCode: undefined,
        installOutput: '',
        exitCode: 0,
      }),
    repair: async () =>
      Promise.resolve({
        rounds: 0,
        changedFiles: [],
        remaining: [],
        unknownFailureSites: [],
        exitCode: 0,
      }),
    check: async () => {
      scenario.beforeCheckEnds?.();
      return Promise.resolve({
        findings,
        warnings: [],
        clean: findings.length === 0,
        progress: { files: 1, filesWithEffect: 1 },
        exitCode: findings.length === 0 ? 0 : 1,
      });
    },
  };
}

const PORTS: Ports = {
  ...realPorts,
  git: {
    isClean: async () => Promise.resolve(true),
    headSha: async () => Promise.resolve('abc1234'),
  },
};

interface Outcome {
  readonly code: number;
  readonly report: unknown;
  readonly markdown: string;
}

async function migrate(dir: string, scenario: Scenario): Promise<Outcome> {
  const code = await valueOfOp(
    upgrade(
      {
        cwd: dir,
        install: false,
        bench: false,
        reportDir: 'be-migration',
        timeout: 'wait-for-cleanup',
        importStyle: 'packages',
        allowNodeMismatch: false,
        nodeVersion: 'v24.0.0',
        stages: stages(dir, scenario),
      },
      scenario.ports ?? PORTS,
    ),
  );
  const read = async (name: string): Promise<string> =>
    readFile(join(dir, 'be-migration', name), 'utf8');
  const report: unknown = JSON.parse(await read('report.json'));
  return { code, report, markdown: await read('report.md') };
}

const noteLines = (markdown: string): readonly string[] =>
  markdown.split('\n').filter((line) => line.includes(NOTE));

function summaryAfterCheck(markdown: string): readonly string[] {
  const lines = markdown.split('\n');
  const summary = lines.slice(lines.indexOf('## Summary'));
  return summary.slice(summary.findIndex((line) => line.startsWith('Check ')) + 1);
}

function expectNote(outcome: Outcome): void {
  expect(outcome.report).toHaveProperty('spansNote', NOTE);
  expect(noteLines(outcome.markdown)).toHaveLength(1);
}

function expectNoNote(outcome: Outcome): void {
  expect(outcome.report).not.toHaveProperty('spansNote');
  expect(noteLines(outcome.markdown)).toStrictEqual([]);
}

async function rewritten(after: Files): Promise<Outcome> {
  const before = Object.fromEntries(Object.keys(after).map((path) => [path, OLD]));
  return migrate(await project(before), { after });
}

describe('upgrade report: the note about more spans', () => {
  it(
    '[SN-01] a changed file that defines an op puts the note in both reports, right after the Check line',
    async () => {
      const out = await rewritten({ 'src/index.ts': ONE_OP });
      expectNote(out);
      const [next = ''] = summaryAfterCheck(out.markdown);
      expect(next).toContain(NOTE);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[SN-01] with a repair note in the same run the order is Check, spans note, repair note', async () => {
    const dir = await project({ 'src/index.ts': OLD });
    const out = await migrate(dir, { after: { 'src/index.ts': ONE_OP }, findings: 3 });
    const [spans = '', repair = ''] = summaryAfterCheck(out.markdown);
    expect(spans).toContain(NOTE);
    expect(repair.startsWith('repair:')).toBe(true);
  });

  it('[SN-02] many ops in many changed files give one note', async () => {
    const out = await rewritten({ 'src/index.ts': TWO_OPS, 'src/other.ts': TWO_OPS });
    expectNote(out);
    expect(JSON.stringify(out.report).split(NOTE)).toHaveLength(2);
  });

  it('[SN-04] [regression] a changed file with no op definition gives no note', async () => {
    expectNoNote(await rewritten({ 'src/index.ts': 'export const next = 2;\n' }));
  });

  it('[SN-06] [regression] changed files that only mention or type-import op give no note', async () => {
    expectNoNote(
      await rewritten({
        'src/index.ts': `${CORE}export { op };\n`,
        'src/clause.ts': `import type { op } from '@better-effect/core';\nop('x')(() => 1);\n`,
        'src/specifier.ts': `import { type op } from '@better-effect/core';\nop('x')(() => 1);\n`,
      }),
    );
  });

  it('[SN-07] [regression] changed files that call another op give no note', async () => {
    expectNoNote(
      await rewritten({
        'src/index.ts':
          "declare function op(name: string): (body: () => number) => number;\nop('x')(() => 1);\n",
        'src/parameter.ts': `${CORE}export function f(op) {\n  return op('x')(() => 1);\n}\n`,
        'src/local.ts': `${CORE}export function f() {\n  const op = make();\n  return op('x')(() => 1);\n}\n`,
      }),
    );
  });

  it('[SN-08] [regression] an op in a file the run did not change gives no note', async () => {
    const dir = await project({ 'src/index.ts': OLD, 'src/ops.ts': ONE_OP });
    expectNoNote(await migrate(dir, { after: { 'src/index.ts': 'export const next = 2;\n' } }));
  });

  it('[SN-09] [regression] a changed file with a syntax error gives no note and the run finishes', async () => {
    const out = await rewritten({
      'src/index.ts': `${CORE}export const load = op('load')(async () => {\n`,
    });
    expectNoNote(out);
    expect(out.code).toBe(0);
  });

  it('[SN-10] a file that cannot be read for the note counts as having no op', async () => {
    const dir = await project({ 'src/index.ts': OLD });
    const target = resolve(dir, 'src/index.ts');
    let armed = false;
    let reads = 0;
    const ports: Ports = {
      ...PORTS,
      fs: {
        ...PORTS.fs,
        readText: async (path) => {
          if (!armed || resolve(path) !== target) return PORTS.fs.readText(path);
          reads += 1;
          return reads === 1
            ? PORTS.fs.readText(path)
            : Promise.reject(new Error(`unreadable: ${path}`));
        },
      },
    };
    const failing = await migrate(dir, {
      after: { 'src/index.ts': ONE_OP },
      ports,
      beforeCheckEnds: () => {
        armed = true;
      },
    });
    expect(reads).toBeGreaterThanOrEqual(2);
    expectNoNote(failing);
    const control = await rewritten({ 'src/index.ts': ONE_OP });
    expectNote(control);
    expect(failing.code).toBe(control.code);
  });

  it('[SN-11] a file the run created that defines an op gives the note', async () => {
    const dir = await project({ 'src/index.ts': OLD });
    expectNote(await migrate(dir, { after: { 'src/created.ts': ONE_OP } }));
  });

  it('[SN-15] [regression] a changed TSX file with an op whose body returns JSX gives one note', async () => {
    const out = await rewritten({
      'src/view.tsx': `${CORE}export const view = op('view')(() => <div />);\n`,
    });
    expectNote(out);
    expect(JSON.stringify(out.report).split(NOTE)).toHaveLength(2);
  });

  it('[SN-16] [regression] a changed .ts file with an angle-bracket assertion next to an op gives the note', async () => {
    const out = await rewritten({
      'src/index.ts': `${CORE}declare const value: unknown;\nexport const count = <number>value;\nexport const load = op('load')(async () => count);\n`,
    });
    expectNote(out);
  });
});

const PARTS: ReportParts = {
  tool: { version: '0.1.0', mappingsHash: 'abc123' },
  startedAt: '2026-11-30T10:00:00.000Z',
  finishedAt: '2026-11-30T10:00:05.000Z',
  mode: 'default',
  configHash: 'cfg1',
  project: { root: '.', tsconfig: 'tsconfig.json', gitBefore: 'aaa111' },
  files: [{ file: 'src/a.ts', sha256Before: 'a0', sha256After: 'a1' }],
  sites: [],
  mapping: {},
  dependencies: { added: [], removed: [] },
  generated: { airlocks: [], helpers: [] },
  repairRounds: 0,
  check: {
    findings: [],
    warnings: [],
    clean: true,
    progress: { files: 1, filesWithEffect: 0 },
    exitCode: 0,
  },
  repairNote: 'repair: 0 rounds',
};

function rendered(parts: ReportParts): { readonly json: string; readonly markdown: string } {
  const report = buildReport(parts);
  return { json: JSON.stringify(report), markdown: renderMarkdown(report) };
}

describe('report builder: the note about more spans', () => {
  it('[SN-05] the same parts give the same texts, each with the note once', () => {
    const first = rendered({ ...PARTS, spansNote: NOTE });
    const second = rendered({ ...PARTS, spansNote: NOTE });
    expect(second).toStrictEqual(first);
    expect(first.json.split(NOTE)).toHaveLength(2);
    expect(noteLines(first.markdown)).toHaveLength(1);
    const withoutNote = first.markdown.split('\n').filter((line) => !line.includes(NOTE));
    expect(withoutNote.join('\n')).toBe(rendered(PARTS).markdown);
  });

  it('[SN-12] [regression] parts without the note keep the report as it is today', () => {
    const report = buildReport(PARTS);
    expect(Object.keys(report)).toStrictEqual([
      'schemaVersion',
      'tool',
      'startedAt',
      'finishedAt',
      'mode',
      'configHash',
      'project',
      'summary',
      'dependencies',
      'generated',
      'files',
      'check',
      'repairNote',
      'idempotentMarks',
      'problems',
      'exitCode',
    ]);
    expect(summaryAfterCheck(renderMarkdown(report)).slice(0, 2)).toStrictEqual([
      'repair: 0 rounds',
      '',
    ]);
  });
});
