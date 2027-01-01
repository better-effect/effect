import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CodemodResult } from '../../src/codemod.ts';
import type { PolishGit, PolishHarness } from '../../src/polish.ts';
import type { Ports } from '../../src/ports.ts';
import type { RepairResult } from '../../src/repair.ts';
import type { CheckResult } from '../../src/types.ts';
import { upgrade } from '../../src/upgrade.ts';
import type { UpgradeOptions, UpgradePolish, UpgradeStages } from '../../src/upgrade.ts';
import {
  hasFields,
  isListOf,
  isNumberMap,
  isOptional,
  isString,
  isStringList,
  readJSON,
} from './json-read.ts';
import type { Guarded } from './json-read.ts';
import { valueOfOp } from './op-value.ts';
import { FIXTURE_TSCONFIG, realPorts, writeTree } from './project.ts';

const tops: string[] = [];

export async function cleanupCoverageProjects(): Promise<void> {
  await Promise.all(tops.splice(0).map(async (dir) => rm(dir, { recursive: true, force: true })));
}

export const INLINE = [
  "import { airlock } from '@better-effect/core';",
  'export const a = airlock({ classify: () => new Error("x"), retryOnError: false })(() => fetch("u"));',
  'export const b = airlock({ classify: () => new Error("y"), retryOnError: false })(() => fetch("v"));',
  '',
].join('\n');

export const IMPORTING = [
  "import { airlock } from '@better-effect/core';",
  "import { UnknownFailure } from '../airlocks/unknown.ts';",
  'export const a = airlock({ classify: (cause) => new UnknownFailure({ cause }), retryOnError: false })(() => fetch("u"));',
  'export const b = airlock({ classify: (cause) => new UnknownFailure({ cause }), retryOnError: false })(() => fetch("v"));',
  '',
].join('\n');

export const TWO_TEMPLATES = [
  "import { UnknownFailure } from '../airlocks/unknown.ts';",
  "import { flip } from './migrated/flip.ts';",
  'export const a = new UnknownFailure({ cause: 1 });',
  'export const b = flip;',
  'export const c = 1;',
  '',
].join('\n');

export const PRESENT = 'export class UnknownFailure {}\n';

export async function project(files: Record<string, string>): Promise<string> {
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

type AppliedDraft = NonNullable<CodemodResult['applied']>[number];

export const draft = (file: string, line: number, key: string, rule: string): AppliedDraft => ({
  rule,
  messageID: 'auto',
  file,
  line,
  column: 1,
  key,
  message: 'rewritten',
});

export const tryPromiseIn = (file: string): AppliedDraft[] => [
  draft(file, 2, 'Effect.tryPromise', 'migrate-promise-interop'),
  draft(file, 3, 'Effect.tryPromise', 'migrate-promise-interop'),
];

export function codemodOf(files: readonly string[], drafts: AppliedDraft[]): CodemodResult {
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

export function repairOf(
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

export function idlePolish(): UpgradePolish {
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
  generated: hasFields({
    airlocks: isStringList,
    helpers: isStringList,
    policies: isOptional(isString),
  }),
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

export async function run(dir: string, choices: Choices): Promise<Outcome> {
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
  const record = readJSON(await read('upgrade.json'), isNotes, 'upgrade.json');
  return {
    code,
    dir,
    report: readJSON(await read('report.json'), isReportView, 'report.json'),
    markdown: await read('report.md'),
    notes: record.notes,
  };
}

export const exists = async (dir: string, path: string): Promise<boolean> =>
  Promise.resolve(existsSync(join(dir, path)));

export const sitesOf = (outcome: Outcome): SiteView[] =>
  outcome.report.files.flatMap((f) => f.sites);
export const repairNotes = (out: Outcome): string[] =>
  out.notes.filter((n) => n.startsWith('repair:'));
export const INDEX = ['src/index.ts'];
