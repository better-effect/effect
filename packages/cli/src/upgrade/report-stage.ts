import { join, resolve } from 'node:path';
import { writeAtomic } from '../atomic-write.ts';
import type { CodemodResult } from '../codemod.ts';
import type { UsedImport } from '../deps.ts';
import { ExitCode } from '../exit-codes.ts';
import { OPS_SPANS_NOTE, definesOp } from '../op-definitions.ts';
import { loadGeneratedNames, loadMappingTable } from '../mapping-table.ts';
import type { MappingTable } from '../mapping-table.ts';
import type { CheckResult, ProjectInfo, SiteDraft } from '../types.ts';
import { REPORT_DIR, buildReport, renderMarkdown } from '../report.ts';
import type { DependencyRecord, MappingRow, SiteInput } from '../report.ts';
import { resolveSite } from '../report-sites.ts';
import type { DraftFate } from '../report-sites.ts';
import type { UpgradeStages } from '../upgrade.ts';
import { sha256 } from './files.ts';
import { CLI_VERSION, exitCodeOf, portableFor } from './run.ts';
import type { Run } from './run.ts';

type Applied = Awaited<ReturnType<UpgradeStages['applyDependencies']>>;
type Plan = ReturnType<UpgradeStages['planDependencies']>;
type Generated = Awaited<ReturnType<UpgradeStages['generate']>>;
type Repaired = Awaited<ReturnType<UpgradeStages['repair']>>;

/** What the earlier stages hand to the report stage. */
export interface ReportInputs {
  readonly project: ProjectInfo;
  readonly gitSha: string;
  readonly hashBefore: ReadonlyMap<string, string>;
  readonly sourceAfter: readonly string[];
  readonly hashAfter: ReadonlyMap<string, string>;
  readonly codemod: CodemodResult;
  readonly used: readonly UsedImport[];
  readonly plan: Plan;
  readonly outcome: Applied;
  readonly generated: Generated;
  readonly repaired: Repaired;
  readonly checked: CheckResult;
}

type ReportOf = Parameters<typeof buildReport>[0];

/** The rewritten and leftover sites of the codemod, and the mapping rows they point at (first row of a key wins). */
function sitesOf(
  codemod: CodemodResult,
  table: MappingTable,
  generatedNames: Awaited<ReturnType<typeof loadGeneratedNames>>,
): { readonly sites: SiteInput[]; readonly rows: Record<string, MappingRow> } {
  const rows: Record<string, MappingRow> = {};
  const siteOf = (draft: SiteDraft, fate: DraftFate): SiteInput => {
    const resolved = resolveSite(draft, fate, table, generatedNames);
    rows[resolved.site.key] ??= resolved.row;
    return resolved.site;
  };
  const rewritten = (codemod.applied ?? []).map((draft) => siteOf(draft, 'applied'));
  const leftover = codemod.residual.map((draft) => siteOf(draft, 'residual'));
  return { sites: [...rewritten, ...leftover], rows };
}

const DEPENDENCY_FIELDS: readonly string[] = Object.freeze(['dependencies', 'devDependencies']);

/** A package that left one of dependencies / devDependencies and entered the other is one move, not an add plus a remove. */
function splitMoves(changes: Applied['changes']): {
  readonly moved: readonly {
    readonly name: string;
    readonly from: string;
    readonly to: string;
  }[];
  readonly rest: Applied['changes'];
} {
  const moved: { name: string; from: string; to: string }[] = [];
  const movedKeys = new Set<string>();
  for (const out of changes) {
    if (out.action !== 'removed' || !DEPENDENCY_FIELDS.includes(out.field)) continue;
    const into = changes.find(
      (change) =>
        change.action === 'added' &&
        change.name === out.name &&
        change.field !== out.field &&
        DEPENDENCY_FIELDS.includes(change.field),
    );
    if (into === undefined) continue;
    moved.push({ name: out.name, from: out.field, to: into.field });
    movedKeys.add(out.name);
  }
  return {
    moved,
    rest: changes.filter((change) => !movedKeys.has(change.name)),
  };
}

function addedDependencies(
  changes: Applied['changes'],
  used: readonly UsedImport[],
  verifiedAt: string,
): DependencyRecord[] {
  return changes
    .filter((change) => change.action === 'added')
    .map((change) => ({
      name: change.name,
      version: change.spec,
      licence: 'unverified',
      published: 'unverified',
      dev: change.field === 'devDependencies',
      area: change.name.replace(/^@better-effect\//, ''),
      sites: used.filter((item) => item.specifier.startsWith(change.name)).length,
      verifiedAt,
      effectFree: true,
    }));
}

function generatedPaths(generated: Generated): ReportOf['generated'] {
  return {
    airlocks: generated.filter((file) => file.module.startsWith('airlocks/')).map((f) => f.path),
    helpers: generated.filter((file) => !file.module.startsWith('airlocks/')).map((f) => f.path),
  };
}

function dependenciesOf(
  outcome: Applied,
  split: ReturnType<typeof splitMoves>,
  plan: Plan,
  added: DependencyRecord[],
): ReportOf['dependencies'] {
  return {
    added,
    removed: split.rest
      .filter((change) => change.action === 'removed')
      .map((change) => ({ name: change.name, version: change.spec })),
    ...(split.moved.length === 0 ? {} : { moved: split.moved }),
    ...(plan.kept === undefined ? {} : { kept: plan.kept }),
    ...((outcome.tooling ?? []).length === 0 ? {} : { tooling: outcome.tooling }),
  };
}

function changedSources(inputs: ReportInputs): readonly string[] {
  return inputs.sourceAfter.filter(
    (file) => inputs.hashBefore.get(file) !== inputs.hashAfter.get(file),
  );
}

async function spansNoteOf(run: Run, inputs: ReportInputs): Promise<string | undefined> {
  for (const file of changedSources(inputs)) {
    const text = await run.ports.fs.readText(resolve(run.cwd, file)).catch(() => '');
    if (definesOp(text, file)) return OPS_SPANS_NOTE;
  }
  return undefined;
}

/** Builds the migration report from the stage results. */
async function buildRunReport(
  run: Run,
  inputs: ReportInputs,
): Promise<ReturnType<typeof buildReport>> {
  const finishedAt = new Date(run.ports.clock.nowMs()).toISOString();
  const table = await loadMappingTable();
  const generatedNames = await loadGeneratedNames();
  const emittedNames = generatedNames.filter((entry) =>
    inputs.generated.some((file) => file.module === entry.module),
  );
  const { sites, rows } = sitesOf(inputs.codemod, table, emittedNames);
  const split = splitMoves(inputs.outcome.changes);
  const added = addedDependencies(split.rest, inputs.used, finishedAt);
  const { polished, harness } = run;
  const repairNote = run.notes.find((note) => note.startsWith('repair:'));
  const spansNote = await spansNoteOf(run, inputs);
  const portable = await portableFor(run);
  return buildReport({
    tool: { version: CLI_VERSION, mappingsHash: table.hash },
    startedAt: new Date(run.startedAt).toISOString(),
    finishedAt,
    mode: 'default',
    configHash: sha256(portable.text(JSON.stringify({ ...run.options, stages: undefined }))),
    project: {
      root: portable.root,
      tsconfig: inputs.project.tsconfig,
      gitBefore: inputs.gitSha,
      gitAfter: inputs.gitSha,
    },
    files: inputs.sourceAfter.map((file) => ({
      file,
      sha256Before: inputs.hashBefore.get(file) ?? '',
      sha256After: inputs.hashAfter.get(file) ?? '',
    })),
    sites,
    mapping: rows,
    dependencies: dependenciesOf(inputs.outcome, split, inputs.plan, added),
    generated: generatedPaths(inputs.generated),
    repairRounds: inputs.repaired.rounds,
    ...(repairNote === undefined ? {} : { repairNote }),
    ...(spansNote === undefined ? {} : { spansNote }),
    idempotentMarks: inputs.codemod.idempotentMarks ?? [],
    check: inputs.checked,
    ...(polished === undefined
      ? {}
      : { polish: polished.result, testsRewritten: polished.testsRewritten }),
    ...(harness === undefined ? {} : { harness: { ...harness } }),
  });
}

/** Writes report.json and report.md with no absolute path of this machine in them (T-1418); a custom report directory is written here because `writeReport` always nests below `be-migration`. */
async function writeReports(
  run: Run,
  built: Parameters<UpgradeStages['writeReport']>[1],
): Promise<void> {
  const report = (await portableFor(run)).scrub(built);
  if (run.options.reportDir === REPORT_DIR) {
    await run.stages.writeReport(run.cwd, report, run.ports);
    return;
  }
  await writeAtomic(
    run.ports,
    join(run.reportRoot, 'report.json'),
    `${JSON.stringify(report, null, 2)}\n`,
  );
  await writeAtomic(run.ports, join(run.reportRoot, 'report.md'), renderMarkdown(report));
}

/** The report stage: builds and writes the report and resolves with the exit code of the whole run (before the upgrade record is written). */
export async function reportStage(run: Run, inputs: ReportInputs): Promise<ExitCode> {
  const built = await buildRunReport(run, inputs);
  if (built.problems.length > 0) run.results.push(ExitCode.INTERNAL);
  const code = exitCodeOf(run.results.length === 0 ? [ExitCode.OK] : run.results);
  await writeReports(run, { ...built, exitCode: code });
  return code;
}
