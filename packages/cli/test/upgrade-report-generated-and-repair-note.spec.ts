import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import type { CodemodResult } from '../src/codemod.ts';
import type { Ports } from '../src/ports.ts';
import type { RepairResult } from '../src/repair.ts';
import type { CheckResult } from '../src/types.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeOptions, UpgradeStages } from '../src/upgrade.ts';
import {
  FIXTURE_TSCONFIG,
  realPorts,
  writeTree,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

const tops: string[] = [];

afterAll(async () => {
  await Promise.all(tops.splice(0).map(async (dir) => rm(dir, { recursive: true, force: true })));
});

const INLINE = [
  "import { airlock, op } from '@better-effect/core';",
  'export const a = airlock({ classify: () => new Error("x"), retryOnError: false })(() => fetch("u"));',
  'export const b = airlock({ classify: () => new Error("y"), retryOnError: false })(() => fetch("v"));',
  '',
].join('\n');

const IMPORTING = [
  "import { airlock } from '@better-effect/core';",
  "import { UnknownFailure } from '../airlocks/unknown.ts';",
  'export const a = airlock({ classify: (cause) => new UnknownFailure({ cause }), retryOnError: false })(() => fetch("u"));',
  'export const b = airlock({ classify: (cause) => new UnknownFailure({ cause }), retryOnError: false })(() => fetch("v"));',
  '',
].join('\n');

const PRESENT = 'export class UnknownFailure {}\n';

async function project(source: string, extra: Record<string, string> = {}): Promise<string> {
  const top = await mkdtemp(join(tmpdir(), 'be-gen-'));
  tops.push(top);
  const dir = join(top, 'proj');
  await mkdir(join(dir, '.git'), { recursive: true });
  await writeTree(dir, {
    'package.json': JSON.stringify({ name: 'app', engines: { node: '>=20' } }),
    'pnpm-lock.yaml': 'lockfileVersion: 9\n',
    'tsconfig.json': FIXTURE_TSCONFIG,
    'src/index.ts': source,
    ...extra,
  });
  return dir;
}

const draft = (line: number, key: string, rule: string) => ({
  rule,
  messageID: 'auto',
  file: 'src/index.ts',
  line,
  column: 1,
  key,
  message: 'rewritten',
});

function codemodOf(...drafts: ReturnType<typeof draft>[]): CodemodResult {
  return {
    passes: 1,
    changedFiles: ['src/index.ts'],
    maxPassesReached: false,
    errors: [],
    applied: drafts,
    residual: [],
  };
}

const TRY_PROMISE = (): CodemodResult =>
  codemodOf(
    draft(2, 'Effect.tryPromise', 'migrate-promise-interop'),
    draft(3, 'Effect.tryPromise', 'migrate-promise-interop'),
  );

function checkWith(count: number): CheckResult {
  return {
    findings: Array.from({ length: count }, (_, i) => ({
      rule: '@better-effect/forward-signal',
      file: 'src/index.ts',
      line: i + 1,
      message: 'finding',
    })),
    warnings: [],
    clean: count === 0,
    progress: { files: 1, filesWithEffect: 1 },
    exitCode: count === 0 ? 0 : 1,
  };
}

function repairOf(rounds: number, remaining: number): RepairResult {
  return {
    rounds,
    changedFiles: [],
    remaining: Array.from({ length: remaining }, (_, i) => ({
      file: 'src/index.ts',
      line: i + 1,
      column: 1,
      code: 2345,
      message: 'type error',
    })),
    unknownFailureSites: [],
    exitCode: remaining === 0 ? 0 : 3,
  };
}

interface Choices {
  readonly codemod?: CodemodResult;
  readonly repair?: RepairResult;
  readonly findings?: number;
}

function stages(choices: Choices): Partial<UpgradeStages> {
  return {
    codemod: async () => Promise.resolve(choices.codemod ?? TRY_PROMISE()),
    compose: async () => Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] }),
    planDependencies: () => ({ packageJsonPath: 'package.json', changes: [], install: false }),
    applyDependencies: async (_project, plan) =>
      Promise.resolve({
        changes: plan.changes,
        installCode: undefined,
        installOutput: '',
        exitCode: 0,
      }),
    repair: async () => Promise.resolve(choices.repair ?? repairOf(0, 0)),
    check: async () => Promise.resolve(checkWith(choices.findings ?? 0)),
  };
}

const PORTS: Ports = {
  ...realPorts,
  git: {
    isClean: async () => Promise.resolve(true),
    headSha: async () => Promise.resolve('abc1234'),
  },
};

interface SiteView {
  to: { kind: string; module?: string };
}
interface ReportView {
  summary: { byTarget: Record<string, number> };
  generated: { airlocks: string[]; helpers: string[]; policies: unknown };
  files: { sites: SiteView[] }[];
}

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

function listOf(value: unknown): unknown[] {
  if (!Array.isArray(value)) return unreachable('expected an array');
  return value;
}

function stringsOf(value: unknown): string[] {
  return listOf(value).map((item) =>
    typeof item === 'string' ? item : unreachable('expected a string'),
  );
}

function notesOf(record: unknown): string[] {
  return stringsOf(field(record, 'notes'));
}

function countsOf(value: unknown): Record<string, number> {
  const entries = typeof value === 'object' && value !== null ? Object.entries(value) : [];
  return Object.fromEntries(
    entries.flatMap(([key, count]): [string, number][] =>
      typeof count === 'number' ? [[key, count]] : [],
    ),
  );
}

function siteOf(value: unknown): SiteView {
  const kind = field(field(value, 'to'), 'kind');
  const module = field(field(value, 'to'), 'module');
  return {
    to: {
      kind: typeof kind === 'string' ? kind : '',
      ...(typeof module === 'string' ? { module } : {}),
    },
  };
}

function viewOf(value: unknown): ReportView {
  return {
    summary: { byTarget: countsOf(field(field(value, 'summary'), 'byTarget')) },
    generated: {
      airlocks: stringsOf(field(field(value, 'generated'), 'airlocks')),
      helpers: stringsOf(field(field(value, 'generated'), 'helpers')),
      policies: field(field(value, 'generated'), 'policies'),
    },
    files: listOf(field(value, 'files')).map((file) => ({
      sites: listOf(field(file, 'sites')).map(siteOf),
    })),
  };
}

interface Outcome {
  readonly code: number;
  readonly dir: string;
  readonly report: ReportView;
  readonly markdown: string;
  readonly notes: readonly string[];
}

async function run(dir: string, choices: Choices = {}): Promise<Outcome> {
  const options: UpgradeOptions = {
    cwd: dir,
    install: false,
    bench: false,
    reportDir: 'be-migration',
    timeout: 'wait-for-cleanup',
    importStyle: 'packages',
    allowNodeMismatch: false,
    nodeVersion: 'v24.0.0',
    stages: stages(choices),
  };
  const code = await valueOfOp(upgrade(options, PORTS));
  const read = async (name: string): Promise<string> =>
    readFile(join(dir, 'be-migration', name), 'utf8');
  const record: unknown = JSON.parse(await read('upgrade.json'));
  const report: unknown = JSON.parse(await read('report.json'));
  return {
    code,
    dir,
    report: viewOf(report),
    markdown: await read('report.md'),
    notes: notesOf(record),
  };
}

describe('upgrade report readers reject missing arrays and invalid entries', () => {
  it('[URR-01] an absent airlocks list fails the inline classifier report read', () => {
    expect(() =>
      viewOf({ generated: { helpers: [], policies: 'src/policies.ts' }, files: [] }),
    ).toThrow('expected an array');
  });

  it('[URR-02] an absent generated object fails the inline classifier report read', () => {
    expect(() => viewOf({ files: [] })).toThrow('expected an array');
  });

  it('[URR-03] an invalid generated path cannot disappear from the report', () => {
    expect(() =>
      viewOf({
        generated: { airlocks: ['airlocks/first.ts', null], helpers: [], policies: null },
        files: [],
      }),
    ).toThrow('expected a string');
  });

  it('[URR-04] an absent files list fails before generated sites are counted', () => {
    expect(() => viewOf({ generated: { airlocks: [], helpers: [], policies: null } })).toThrow(
      'expected an array',
    );
  });

  it('[URR-05] an absent sites list fails before generated sites are counted', () => {
    expect(() =>
      viewOf({ generated: { airlocks: [], helpers: [], policies: null }, files: [{}] }),
    ).toThrow('expected an array');
  });

  it('[URR-06] an upgrade record without notes fails the repair did its work case', () => {
    expect(() => notesOf({})).toThrow('expected an array');
  });

  it('[URR-07] null notes fail the nothing to repair case', () => {
    expect(() => notesOf({ notes: null })).toThrow('expected an array');
  });

  it('[URR-08] a non-string repair note cannot disappear from the upgrade record', () => {
    expect(() => notesOf({ notes: ['repair: completed', false] })).toThrow('expected a string');
  });

  it('[URR-09] an absent helpers list fails the generated report read', () => {
    expect(() => viewOf({ generated: { airlocks: [], policies: null }, files: [] })).toThrow(
      'expected an array',
    );
  });
});

const exists = (dir: string, path: string): boolean => existsSync(join(dir, path));

const sitesOf = (outcome: Outcome): SiteView[] => outcome.report.files.flatMap((f) => f.sites);

describe('rule 1: a site is reported as generated only when its module was generated', () => {
  it(
    '[T-1599] tryPromise sites with an inline classifier are not reported as generated',
    async () => {
      const out = await run(await project(INLINE));
      expect(sitesOf(out).map((s) => s.to.kind)).toStrictEqual(['better-effect', 'better-effect']);
      expect(out.report.summary.byTarget['generated']).toBe(0);
      expect(out.report.generated.airlocks).toStrictEqual([]);
      expect(out.report.generated.helpers).toStrictEqual([]);
      expect(out.report.generated.policies).toBe('src/policies.ts');
      expect(exists(out.dir, 'airlocks/unknown.ts')).toBe(false);
      expect(out.markdown).toContain('generated 0');
      expect(out.markdown).toContain('Airlocks: -');
      expect(out.markdown).toContain('Policies: src/policies.ts');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[T-1599] a module a migrated file imports is generated, listed and counted', async () => {
    const out = await run(await project(IMPORTING));
    expect(exists(out.dir, 'airlocks/unknown.ts')).toBe(true);
    expect(out.report.generated.airlocks).toStrictEqual(['airlocks/unknown.ts']);
    expect(sitesOf(out).map((s) => [s.to.kind, s.to.module])).toStrictEqual([
      ['generated', 'airlocks/unknown.ts'],
      ['generated', 'airlocks/unknown.ts'],
    ]);
    expect(out.report.summary.byTarget['generated']).toBe(2);
    expect(out.markdown).toContain('generated 2');
    expect(out.markdown).toContain('Airlocks: airlocks/unknown.ts');
  });

  it('[T-1599] counts, section and disk agree for every generated module', async () => {
    for (const source of [INLINE, IMPORTING]) {
      const out = await run(await project(source));
      const listed = [...out.report.generated.airlocks, ...out.report.generated.helpers];
      const generated = sitesOf(out).filter((s) => s.to.kind === 'generated');
      for (const site of generated) expect(listed).toContain(site.to.module);
      for (const path of listed) expect(exists(out.dir, path)).toBe(true);
      expect(out.report.summary.byTarget['generated']).toBe(generated.length);
    }
  });

  it('[T-1599] a module that was already in the project and is imported counts as generated', async () => {
    const dir = await project(IMPORTING, { 'airlocks/unknown.ts': PRESENT });
    const out = await run(dir);
    expect(await readFile(join(dir, 'airlocks/unknown.ts'), 'utf8')).toBe(PRESENT);
    expect(out.report.generated.airlocks).toStrictEqual(['airlocks/unknown.ts']);
    expect(sitesOf(out).every((s) => s.to.kind === 'generated')).toBe(true);
  });

  it('[T-1599] a row that introduces no generated name keeps its own target', async () => {
    const out = await run(await project(INLINE), {
      codemod: codemodOf(draft(2, 'Effect.runPromise', 'migrate-run')),
    });
    expect(sitesOf(out).map((s) => [s.to.kind, s.to.module])).toStrictEqual([
      ['better-effect', '@better-effect/core'],
    ]);
  });
});

describe('rule 2: when repair runs no round, the run says why', () => {
  const repairNotes = (out: Outcome): string[] => out.notes.filter((n) => n.startsWith('repair:'));

  it('[T-1599] type-check clean, check findings left', async () => {
    const out = await run(await project(INLINE), { repair: repairOf(0, 0), findings: 3 });
    const notes = repairNotes(out);
    expect(notes).toHaveLength(1);
    const [note = ''] = notes;
    expect(note).toContain('0 rounds');
    expect(note).toContain('type-check was clean');
    expect(note).toContain('compiler diagnostics only');
    expect(note).toContain('3 check findings');
    expect(note).toContain('polish loop');
    expect(out.code).toBe(1);
  });

  it('[T-1599] type errors left and no fix applied', async () => {
    const out = await run(await project(INLINE), { repair: repairOf(0, 2), findings: 0 });
    const [note = ''] = repairNotes(out);
    expect(note).toContain('0 rounds');
    expect(note).toContain('2 type errors remain');
    expect(note).toContain('no repair applicable');
    expect(out.code).toBe(3);
  });

  it('[T-1599] repair did its work: no note', async () => {
    const out = await run(await project(INLINE), { repair: repairOf(2, 0), findings: 0 });
    expect(repairNotes(out)).toStrictEqual([]);
  });

  it('[T-1599] nothing to repair and nothing to check: no note', async () => {
    const out = await run(await project(INLINE), { repair: repairOf(0, 0), findings: 0 });
    expect(repairNotes(out)).toStrictEqual([]);
    expect(out.code).toBe(0);
  });
});
