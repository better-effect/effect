/*
BDD: ai-plans/bdd/cli/upgrade-report-generated-and-repair-note.feature.md (copied here; the spec is generated from it)

Feature: the upgrade report agrees with the files it generated, and says why repair did nothing (T-1599; feedback-worker run 3, gaps R8 and R9)

  As a developer who reads be-migration/report.md after `better-effect upgrade`
  I want "generated N" in the summary, the Generated section and the files on disk to say the same thing
  And I want a plain reason when the repair stage ran no round while the check still has findings
  So that I never hunt for a file the report promised, and never wonder whether repair was skipped by a bug

  Background
    Given a project whose codemod rewrote `Effect.tryPromise` sites (row `Effect.tryPromise`, which may introduce `airlock` and `UnknownFailure`)
    And the real generate stage, which writes `airlocks/unknown.ts` only when a migrated file imports it
    And the check, repair and dependency stages are stubs

  Rule 1: a site is reported as generated only when its module was generated (or was already present) in this run

  Scenario: tryPromise sites rewritten with an inline classifier are not reported as generated
    Given the rewritten source writes `airlock({ classify, retryOnError: false })(…)` inline and imports nothing from `airlocks/`
    When upgrade runs
    Then report.json summary.byTarget.generated is 0 and the two tryPromise sites have target kind `better-effect`
    And report.json generated.airlocks is empty and no file `airlocks/unknown.ts` exists
    And report.md summary says `generated 0` and its Generated section says `Airlocks: -`

  Scenario: a module a migrated file imports is generated, listed and counted
    Given the rewritten source imports `UnknownFailure` from `../airlocks/unknown.ts`
    When upgrade runs
    Then `airlocks/unknown.ts` exists on disk
    And report.json generated.airlocks is `["airlocks/unknown.ts"]`
    And the tryPromise sites have target kind `generated` and module `airlocks/unknown.ts`
    And report.md summary says `generated 2` for the two sites and its Generated section lists `airlocks/unknown.ts`

  Scenario: counts, section and disk agree for every generated module (invariant)
    Given any run of the two scenarios above
    Then the module of every site with target kind `generated` is listed in generated.airlocks or generated.helpers
    And every listed path exists on disk
    And summary.byTarget.generated equals the number of sites with target kind `generated`

  Scenario: a module that was already in the project and is imported counts as generated (exceptional)
    Given `airlocks/unknown.ts` already exists and the rewritten source imports it
    When upgrade runs
    Then the file is not overwritten, it is listed under Generated and the sites have target kind `generated`

  Scenario: a row that introduces no generated name keeps its own target (unchanged)
    Given a rewritten `Effect.runPromise` site
    When upgrade runs
    Then its target is `better-effect` with module `@better-effect/core`, as before

  Rule 2: when repair runs no round, the run says why (upgrade.json notes)

  Scenario: type-check clean, check findings left (feedback-worker run 3)
    Given the repair stage found the project type-checking and ran 0 rounds
    And the check reports 3 findings
    When upgrade runs
    Then upgrade.json notes hold one line starting `repair:` that says 0 rounds, that the type-check was clean, that repair widens failures from compiler diagnostics only, and that 3 check findings are left for the polish loop or by hand
    And the exit code is still 1

  Scenario: type errors left and no fix applied
    Given the repair stage ran 0 rounds and 2 type errors remain
    When upgrade runs
    Then upgrade.json notes hold a `repair:` line that says 0 rounds and 2 type errors remain with no repair applicable
    And the exit code is still 3

  Scenario: repair did its work (no note)
    Given the repair stage ran 2 rounds and the project type-checks and the check is clean
    When upgrade runs
    Then upgrade.json notes hold no `repair:` line

  Scenario: nothing to repair and nothing to check (no note)
    Given the repair stage ran 0 rounds, the project type-checks and the check is clean
    When upgrade runs
    Then upgrade.json notes hold no `repair:` line and the exit code is 0

Unit tests are generated from this BDD description.
*/
import { mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import type { CodemodResult } from '../src/codemod.ts';
import type { Ports } from '../src/ports.ts';
import type { RepairResult } from '../src/repair.ts';
import type { CheckResult } from '../src/types.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeOptions, UpgradeStages } from '../src/upgrade.ts';
import { FIXTURE_TSCONFIG, realPorts, writeTree } from './support/project.ts';

const tops: string[] = [];

afterAll(async () => {
  await Promise.all(tops.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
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
  messageId: 'auto',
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
    codemod: () => Promise.resolve(choices.codemod ?? TRY_PROMISE()),
    compose: () => Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] }),
    planDependencies: () => ({ packageJsonPath: 'package.json', changes: [], install: false }),
    applyDependencies: (_project, plan) =>
      Promise.resolve({
        changes: plan.changes,
        installCode: undefined,
        installOutput: '',
        exitCode: 0,
      }),
    repair: () => Promise.resolve(choices.repair ?? repairOf(0, 0)),
    check: () => Promise.resolve(checkWith(choices.findings ?? 0)),
  };
}

const PORTS: Ports = {
  ...realPorts,
  git: { isClean: () => Promise.resolve(true), headSha: () => Promise.resolve('abc1234') },
  clock: { nowMs: () => 1_000 },
};

interface SiteView {
  to: { kind: string; module?: string };
}
interface ReportView {
  summary: { byTarget: Record<string, number> };
  generated: { airlocks: string[]; helpers: string[] };
  files: { sites: SiteView[] }[];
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
    gate: false,
    reportDir: 'be-migration',
    timeout: 'wait-for-cleanup',
    importStyle: 'packages',
    allowNodeMismatch: false,
    nodeVersion: 'v24.0.0',
    stages: stages(choices),
  };
  const code = await upgrade(options, PORTS);
  const read = (name: string): Promise<string> => readFile(join(dir, 'be-migration', name), 'utf8');
  const record = JSON.parse(await read('upgrade.json')) as { notes: string[] };
  return {
    code,
    dir,
    report: JSON.parse(await read('report.json')) as ReportView,
    markdown: await read('report.md'),
    notes: record.notes,
  };
}

const exists = (dir: string, path: string): Promise<boolean> =>
  stat(join(dir, path)).then(
    () => true,
    () => false,
  );

const sitesOf = (outcome: Outcome): SiteView[] => outcome.report.files.flatMap((f) => f.sites);

describe('rule 1: a site is reported as generated only when its module was generated', () => {
  it('[T-1599] tryPromise sites with an inline classifier are not reported as generated', async () => {
    const out = await run(await project(INLINE));
    expect(sitesOf(out).map((s) => s.to.kind)).toEqual(['better-effect', 'better-effect']);
    expect(out.report.summary.byTarget['generated']).toBe(0);
    expect(out.report.generated.airlocks).toEqual([]);
    expect(await exists(out.dir, 'airlocks/unknown.ts')).toBe(false);
    expect(out.markdown).toContain('generated 0');
    expect(out.markdown).toContain('Airlocks: -');
  });

  it('[T-1599] a module a migrated file imports is generated, listed and counted', async () => {
    const out = await run(await project(IMPORTING));
    expect(await exists(out.dir, 'airlocks/unknown.ts')).toBe(true);
    expect(out.report.generated.airlocks).toEqual(['airlocks/unknown.ts']);
    expect(sitesOf(out).map((s) => [s.to.kind, s.to.module])).toEqual([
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
      for (const path of listed) expect(await exists(out.dir, path)).toBe(true);
      expect(out.report.summary.byTarget['generated']).toBe(generated.length);
    }
  });

  it('[T-1599] a module that was already in the project and is imported counts as generated', async () => {
    const dir = await project(IMPORTING, { 'airlocks/unknown.ts': PRESENT });
    const out = await run(dir);
    expect(await readFile(join(dir, 'airlocks/unknown.ts'), 'utf8')).toBe(PRESENT);
    expect(out.report.generated.airlocks).toEqual(['airlocks/unknown.ts']);
    expect(sitesOf(out).every((s) => s.to.kind === 'generated')).toBe(true);
  });

  it('[T-1599] a row that introduces no generated name keeps its own target', async () => {
    const out = await run(await project(INLINE), {
      codemod: codemodOf(draft(2, 'Effect.runPromise', 'migrate-run')),
    });
    expect(sitesOf(out).map((s) => [s.to.kind, s.to.module])).toEqual([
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
    expect(repairNotes(out)).toEqual([]);
  });

  it('[T-1599] nothing to repair and nothing to check: no note', async () => {
    const out = await run(await project(INLINE), { repair: repairOf(0, 0), findings: 0 });
    expect(repairNotes(out)).toEqual([]);
    expect(out.code).toBe(0);
  });
});
