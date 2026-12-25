import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import type { CodemodResult } from '../src/codemod.ts';
import type { PolishGit, PolishHarness } from '../src/polish.ts';
import type { Ports } from '../src/ports.ts';
import type { RepairResult } from '../src/repair.ts';
import type { CheckResult } from '../src/types.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeOptions, UpgradePolish, UpgradeStages } from '../src/upgrade.ts';
import {
  hasFields,
  isListOf,
  isNumberMap,
  isOptional,
  isString,
  isStringList,
  readJson,
} from './support/json-read.ts';
import type { Guarded } from './support/json-read.ts';
import { FIXTURE_TSCONFIG, realPorts, writeTree } from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

const tops: string[] = [];

afterAll(async () => {
  await Promise.all(tops.splice(0).map(async (dir) => rm(dir, { recursive: true, force: true })));
});

const INLINE = [
  "import { airlock } from '@better-effect/core';",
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

const TWO_TEMPLATES = [
  "import { UnknownFailure } from '../airlocks/unknown.ts';",
  "import { flip } from './migrated/flip.ts';",
  'export const a = new UnknownFailure({ cause: 1 });',
  'export const b = flip;',
  'export const c = 1;',
  '',
].join('\n');

const PRESENT = 'export class UnknownFailure {}\n';

async function project(files: Record<string, string>): Promise<string> {
  const top = await mkdtemp(join(tmpdir(), 'be-cov-'));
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

const draft = (file: string, line: number, key: string, rule: string) => ({
  rule,
  messageID: 'auto',
  file,
  line,
  column: 1,
  key,
  message: 'rewritten',
});

const tryPromiseIn = (file: string) => [
  draft(file, 2, 'Effect.tryPromise', 'migrate-promise-interop'),
  draft(file, 3, 'Effect.tryPromise', 'migrate-promise-interop'),
];

function codemodOf(files: readonly string[], drafts: ReturnType<typeof draft>[]): CodemodResult {
  return {
    passes: 1,
    changedFiles: [...files],
    maxPassesReached: false,
    errors: [],
    applied: drafts,
    residual: [],
  };
}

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

function repairOf(
  rounds: number,
  remaining: number,
  extra: Partial<RepairResult> = {},
): RepairResult {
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
    ...extra,
  };
}

interface Choices {
  readonly codemod: CodemodResult;
  readonly repair?: () => Promise<RepairResult>;
  readonly findings?: number;
  readonly polish?: UpgradePolish;
  readonly reportDir?: string;
}

function stages(choices: Choices): Partial<UpgradeStages> {
  return {
    codemod: async () => Promise.resolve(choices.codemod),
    compose: async () => Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] }),
    planDependencies: () => ({ packageJsonPath: 'package.json', changes: [], install: false }),
    applyDependencies: async (_project, plan) =>
      Promise.resolve({
        changes: plan.changes,
        installCode: undefined,
        installOutput: '',
        exitCode: 0,
      }),
    repair: choices.repair ?? (async () => Promise.resolve(repairOf(0, 0))),
    check: async () => Promise.resolve(checkWith(choices.findings ?? 0)),
  };
}

function idlePolish(): UpgradePolish {
  let pending: { file: string; before: string; after: string }[] = [];
  const harness: PolishHarness = {
    name: 'codex',
    promptFile: 'p.md',
    promptHash: 'h',
    version: async () => Promise.resolve('1'),
    fix: async () => {
      pending = [{ file: 'src/index.ts', before: 'a', after: 'b' }];
      return Promise.resolve();
    },
  };
  const git: PolishGit = {
    head: async () => Promise.resolve('abc1234'),
    changes: async () => Promise.resolve(pending),
    commit: async () => {
      pending = [];
      return Promise.resolve('sha');
    },
    discard: async () => {
      pending = [];
      return Promise.resolve();
    },
  };
  return { harness, git };
}

const PORTS: Ports = {
  ...realPorts,
  git: {
    isClean: async () => Promise.resolve(true),
    headSha: async () => Promise.resolve('abc1234'),
  },
};

const isSiteView = hasFields({
  from: hasFields({ module: isString }),
  to: hasFields({ kind: isString, module: isOptional(isString) }),
});
const isReportView = hasFields({
  summary: hasFields({ byTarget: isNumberMap }),
  generated: hasFields({ airlocks: isStringList, helpers: isStringList }),
  files: isListOf(hasFields({ sites: isListOf(isSiteView) })),
  repairNote: isOptional(isString),
});
const isNotes = hasFields({ notes: isStringList });

type SiteView = Guarded<typeof isSiteView>;
type ReportView = Guarded<typeof isReportView>;

interface Outcome {
  readonly code: number;
  readonly dir: string;
  readonly report: ReportView;
  readonly markdown: string;
  readonly notes: readonly string[];
}

async function run(dir: string, choices: Choices): Promise<Outcome> {
  const reportDir = choices.reportDir ?? 'be-migration';
  const options: UpgradeOptions = {
    cwd: dir,
    install: false,
    bench: false,
    reportDir,
    timeout: 'wait-for-cleanup',
    importStyle: 'packages',
    allowNodeMismatch: false,
    nodeVersion: 'v24.0.0',
    stages: stages(choices),
    ...(choices.polish === undefined ? {} : { polish: choices.polish }),
  };
  const code = await valueOfOp(upgrade(options, PORTS));
  const read = async (name: string): Promise<string> =>
    readFile(join(dir, reportDir, name), 'utf8');
  const record = readJson(await read('upgrade.json'), isNotes, 'upgrade.json');
  return {
    code,
    dir,
    report: readJson(await read('report.json'), isReportView, 'report.json'),
    markdown: await read('report.md'),
    notes: record.notes,
  };
}

const exists = async (dir: string, path: string): Promise<boolean> =>
  Promise.resolve(existsSync(join(dir, path)));

const sitesOf = (outcome: Outcome): SiteView[] => outcome.report.files.flatMap((f) => f.sites);
const repairNotes = (out: Outcome): string[] => out.notes.filter((n) => n.startsWith('repair:'));
const INDEX = ['src/index.ts'];

describe('rule 1: the repair note fires only when repair did nothing at all', () => {
  it('[T-1599d] repair changed files with 0 widening rounds: no note, no clean-type-check wording', async () => {
    const out = await run(await project({ 'src/index.ts': INLINE }), {
      codemod: codemodOf(INDEX, tryPromiseIn('src/index.ts')),
      repair: async () => Promise.resolve(repairOf(0, 0, { changedFiles: ['src/index.ts'] })),
      findings: 3,
    });
    expect(repairNotes(out)).toStrictEqual([]);
    expect(out.notes.join('\n')).not.toContain('type-check was clean');
    expect(out.notes.join('\n')).not.toContain('no repair applicable');
  });

  it('[T-1599d] repair rewrote UnknownFailure sites with 0 widening rounds: no note', async () => {
    const out = await run(await project({ 'src/index.ts': INLINE }), {
      codemod: codemodOf(INDEX, tryPromiseIn('src/index.ts')),
      repair: async () =>
        Promise.resolve(
          repairOf(0, 0, { unknownFailureSites: [{ file: 'src/index.ts', line: 2 }] }),
        ),
      findings: 3,
    });
    expect(repairNotes(out)).toStrictEqual([]);
    expect(out.notes.join('\n')).not.toContain('type-check was clean');
  });

  it('[T-1599d] type errors and check findings both left with 0 rounds: one repair line, errors wording', async () => {
    const out = await run(await project({ 'src/index.ts': INLINE }), {
      codemod: codemodOf(INDEX, tryPromiseIn('src/index.ts')),
      repair: async () => Promise.resolve(repairOf(0, 2)),
      findings: 3,
    });
    const notes = repairNotes(out);
    expect(notes).toHaveLength(1);
    const [note = ''] = notes;
    expect(note).toContain('2 type errors remain');
    expect(note).toContain('no repair applicable');
    expect(note).not.toContain('type-check was clean');
    expect(note).not.toContain('check findings');
  });

  it('[PL-11] [T-1599d] [regression] polish ran and findings remain: the note says "after the polish loop"', async () => {
    const out = await run(await project({ 'src/index.ts': INLINE }), {
      codemod: codemodOf(INDEX, tryPromiseIn('src/index.ts')),
      findings: 3,
      polish: idlePolish(),
    });
    const [note = ''] = repairNotes(out);
    expect(note).toContain('3 check findings left after the polish loop');
    expect(note).not.toContain('for the polish loop');
  });

  it('[T-1599d] polish did not run and findings remain: the note says "for the polish loop or by hand"', async () => {
    const out = await run(await project({ 'src/index.ts': INLINE }), {
      codemod: codemodOf(INDEX, tryPromiseIn('src/index.ts')),
      findings: 3,
    });
    const [note = ''] = repairNotes(out);
    expect(note).toContain('3 check findings left for the polish loop or by hand');
  });
});

describe('rule 2: the Generated section follows what this run generated', () => {
  it('[T-1599d] a module left by an earlier run and not imported now is not listed', async () => {
    const out = await run(
      await project({ 'src/index.ts': INLINE, 'airlocks/unknown.ts': PRESENT }),
      { codemod: codemodOf(INDEX, tryPromiseIn('src/index.ts')) },
    );
    expect(out.report.generated.airlocks).toStrictEqual([]);
    expect(sitesOf(out).map((s) => s.to.kind)).toStrictEqual(['better-effect', 'better-effect']);
    expect(out.report.summary.byTarget['generated']).toBe(0);
    expect(out.markdown).toContain('Airlocks: -');
  });

  it('[T-1599d] two files, one inline and one importing the module: every tryPromise site is generated (project-level limit)', async () => {
    const out = await run(await project({ 'src/index.ts': INLINE, 'src/other.ts': IMPORTING }), {
      codemod: codemodOf(
        ['src/index.ts', 'src/other.ts'],
        [...tryPromiseIn('src/index.ts'), ...tryPromiseIn('src/other.ts')],
      ),
    });
    expect(out.report.generated.airlocks).toStrictEqual(['airlocks/unknown.ts']);
    expect(sitesOf(out).map((s) => s.to.kind)).toStrictEqual([
      'generated',
      'generated',
      'generated',
      'generated',
    ]);
    expect(out.report.summary.byTarget['generated']).toBe(4);
  });

  it('[T-1599d] two templates imported and a third not: only the imported two are listed and counted', async () => {
    const out = await run(await project({ 'src/index.ts': TWO_TEMPLATES }), {
      codemod: codemodOf(INDEX, [
        draft('src/index.ts', 3, 'Effect.tryPromise', 'migrate-promise-interop'),
        draft('src/index.ts', 4, 'Effect.flip', 'migrate-combinators'),
        draft('src/index.ts', 5, 'Logger.make', 'migrate-logging'),
      ]),
    });
    expect(out.report.generated.airlocks).toStrictEqual(['airlocks/unknown.ts']);
    expect(out.report.generated.helpers).toStrictEqual(['src/migrated/flip.ts']);
    expect(await exists(out.dir, 'src/migrated/log.ts')).toBe(false);
    const byKey = new Map(sitesOf(out).map((s) => [s.from.module, s.to]));
    expect(byKey.get('Effect.tryPromise')).toMatchObject({
      kind: 'generated',
      module: 'airlocks/unknown.ts',
    });
    expect(byKey.get('Effect.flip')).toMatchObject({
      kind: 'generated',
      module: 'src/migrated/flip.ts',
    });
    expect(byKey.get('Logger.make')?.kind).not.toBe('generated');
    expect(out.report.summary.byTarget['generated']).toBe(2);
  });

  it('[T-1599d] repair inserts the UnknownFailure import after generate: the module is written, listed and counted', async () => {
    const dir = await project({ 'src/index.ts': INLINE });
    const out = await run(dir, {
      codemod: codemodOf(INDEX, tryPromiseIn('src/index.ts')),
      repair: async () => {
        await writeFile(join(dir, 'src/index.ts'), IMPORTING, 'utf8');
        return repairOf(0, 0, {
          changedFiles: ['src/index.ts'],
          unknownFailureSites: [{ file: 'src/index.ts', line: 2 }],
        });
      },
    });
    expect(await exists(dir, 'airlocks/unknown.ts')).toBe(true);
    expect(out.report.generated.airlocks).toStrictEqual(['airlocks/unknown.ts']);
    expect(sitesOf(out).map((s) => s.to.kind)).toStrictEqual(['generated', 'generated']);
    expect(out.report.summary.byTarget['generated']).toBe(2);
    expect(out.markdown).toContain('Airlocks: airlocks/unknown.ts');
  });

  it('[T-1599d] a custom reportDir gives the same counts and note', async () => {
    const dir = await project({ 'src/index.ts': IMPORTING });
    const out = await run(dir, {
      codemod: codemodOf(INDEX, tryPromiseIn('src/index.ts')),
      findings: 3,
      reportDir: 'out/migration',
    });
    expect(await exists(dir, 'out/migration/report.json')).toBe(true);
    expect(await exists(dir, 'be-migration')).toBe(false);
    expect(out.report.summary.byTarget['generated']).toBe(2);
    expect(out.report.generated.airlocks).toStrictEqual(['airlocks/unknown.ts']);
    expect(repairNotes(out)).toHaveLength(1);
  });
});

describe('rule 3: the note reaches the reports', () => {
  it('[T-1599d] report.md and report.json carry the repair note when it fires', async () => {
    const out = await run(await project({ 'src/index.ts': INLINE }), {
      codemod: codemodOf(INDEX, tryPromiseIn('src/index.ts')),
      findings: 3,
    });
    const [note = ''] = repairNotes(out);
    expect(note).not.toBe('');
    expect(out.markdown).toContain(note);
    expect(out.report.repairNote).toBe(note);
  });

  it('[T-1599d] neither report mentions repair when no note fires', async () => {
    const out = await run(await project({ 'src/index.ts': INLINE }), {
      codemod: codemodOf(INDEX, tryPromiseIn('src/index.ts')),
      findings: 0,
    });
    expect(repairNotes(out)).toStrictEqual([]);
    expect('repairNote' in out.report).toBe(false);
    expect(out.markdown).not.toContain('repair: 0 rounds');
  });
});
