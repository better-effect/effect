import { join } from 'node:path';
import { writeAtomic } from '../atomic-write.ts';
import type { CodemodResult } from '../codemod.ts';
import type { UsedImport } from '../deps.ts';
import { ExitCode } from '../exit-codes.ts';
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

function addedDependencies(
  outcome: Applied,
  used: readonly UsedImport[],
  verifiedAt: string,
): DependencyRecord[] {
  return outcome.changes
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
  plan: Plan,
  added: DependencyRecord[],
): ReportOf['dependencies'] {
  return {
    added,
    removed: outcome.changes
      .filter((change) => change.action === 'removed')
      .map((change) => ({ name: change.name, version: change.spec })),
    ...(plan.kept === undefined ? {} : { kept: plan.kept }),
    ...((outcome.tooling ?? []).length === 0 ? {} : { tooling: outcome.tooling }),
  };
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
  const added = addedDependencies(inputs.outcome, inputs.used, finishedAt);
  const { polished, harness } = run;
  const repairNote = run.notes.find((note) => note.startsWith('repair:'));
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
    dependencies: dependenciesOf(inputs.outcome, inputs.plan, added),
    generated: generatedPaths(inputs.generated),
    repairRounds: inputs.repaired.rounds,
    ...(repairNote === undefined ? {} : { repairNote }),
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
