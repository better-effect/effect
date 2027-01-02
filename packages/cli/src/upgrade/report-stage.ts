import { join, resolve } from 'node:path';
import { op } from '@better-effect/core';
import type { Op, ValueOf } from '@better-effect/core';
import { writeAtomic } from '../atomic-write.ts';
import type { CodemodResult } from '../codemod.ts';
import type { UsedImport } from '../deps-types.ts';
import { ExitCode } from '../exit-codes.ts';
import { OPS_SPANS_NOTE, definesOp } from '../op-definitions.ts';
import { loadGeneratedNames, loadMappingTable } from '../mapping-table.ts';
import type { MappingTable } from '../mapping-table.ts';
import { readOrEmpty } from '../project.ts';
import type { CheckResult, ProjectInfo, SiteDraft } from '../types.ts';
import { renderMarkdown } from '../report.ts';
import type { buildReport } from '../report.ts';
import { REPORT_DIR } from '../report-model.ts';
import type { DependencyRecord, MappingRow, SiteInput } from '../report-model.ts';
import { resolveSite } from '../report-sites.ts';
import type { DraftFate } from '../report-sites.ts';
import { followSites } from '../site-positions.ts';
import type { UpgradeStages } from '../upgrade.ts';
import { sha256, textsOf } from './files.ts';
import { CLI_VERSION, exitCodeOf, portableFor, recordFailure, wallNow } from './run.ts';
import type { Run } from './run.ts';

type Applied = Awaited<ReturnType<UpgradeStages['applyDependencies']>>;
type Plan = ReturnType<UpgradeStages['planDependencies']>;
type Generated = Awaited<ReturnType<UpgradeStages['generate']>>;
type Repaired = Awaited<ReturnType<UpgradeStages['repair']>>;

export interface ReportInputs {
  readonly project: ProjectInfo;
  readonly gitSha: string;
  readonly hashBefore: ReadonlyMap<string, string>;
  readonly sourceAfter: readonly string[];
  readonly hashAfter: ReadonlyMap<string, string>;
  readonly codemod: CodemodResult;
  readonly codemodTexts: ReadonlyMap<string, string>;
  readonly used: readonly UsedImport[];
  readonly plan: Plan;
  readonly outcome: Applied;
  readonly generated: Generated;
  readonly repaired: Repaired;
  readonly checked: CheckResult;
}

type ReportOf = Parameters<typeof buildReport>[0];

function sitesOf(
  codemod: CodemodResult,
  table: MappingTable,
  generatedNames: ValueOf<ReturnType<typeof loadGeneratedNames>>,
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
  const policies = generated.find((file) => file.module === 'airlocks/policies.ts');
  const recipes = generated.filter((file) => file.module !== 'airlocks/policies.ts');
  return {
    airlocks: recipes.filter((file) => file.module.startsWith('airlocks/')).map((f) => f.path),
    helpers: recipes.filter((file) => !file.module.startsWith('airlocks/')).map((f) => f.path),
    ...(policies === undefined ? {} : { policies: policies.path }),
  };
}

function dependenciesOf(
  outcome: Applied,
  split: ReturnType<typeof splitMoves>,
  plan: Plan,
  added: DependencyRecord[],
): ReportOf['dependencies'] {
  const { byo } = plan;
  return {
    added,
    removed: split.rest
      .filter((change) => change.action === 'removed')
      .map((change) => ({ name: change.name, version: change.spec })),
    ...(split.moved.length === 0 ? {} : { moved: split.moved }),
    ...(plan.kept === undefined ? {} : { kept: plan.kept }),
    ...(byo === undefined || byo.length === 0 ? {} : { byo }),
    ...((outcome.tooling ?? []).length === 0 ? {} : { tooling: outcome.tooling }),
  };
}

type CallsBefore = Pick<ReportOf['files'][number], 'idempotentCallsBefore'>;

function callsBeforeOf(codemod: CodemodResult, file: string): CallsBefore {
  const count = codemod.idempotentCallsBefore?.get(file);
  return count === undefined ? {} : { idempotentCallsBefore: count };
}

const NONE_MISSING = Object.freeze({ all: 0, wire: 0, airlock: 0 });

type OptionsBefore = Pick<ReportOf['files'][number], 'missingOptionsBefore'>;

function optionsBeforeOf(inputs: ReportInputs, file: string): OptionsBefore {
  const counted = inputs.codemod.missingOptionsBefore?.get(file);
  if (counted !== undefined) return { missingOptionsBefore: counted };
  const newAirlock =
    !inputs.hashBefore.has(file) &&
    inputs.generated.some(
      (generated) => generated.path === file && generated.module.startsWith('airlocks/'),
    );
  return newAirlock ? { missingOptionsBefore: NONE_MISSING } : {};
}

function changedSources(inputs: ReportInputs): readonly string[] {
  return inputs.sourceAfter.filter(
    (file) => inputs.hashBefore.get(file) !== inputs.hashAfter.get(file),
  );
}

const spansNoteOf = (run: Run, inputs: ReportInputs): Op<string | undefined> =>
  op('spansNoteOf')(async (ctx): Promise<string | undefined> => {
    for (const file of changedSources(inputs)) {
      const text = await ctx.use(readOrEmpty(run.ports, resolve(run.cwd, file)));
      if (definesOp(text, file)) return OPS_SPANS_NOTE;
    }
    return undefined;
  });

const METRICS_NOTE =
  'Each migrated counter belongs to an OpenTelemetry meter with the name of its package, where Effect used the service name; it records nothing until the app registers an OpenTelemetry SDK with a metric reader.';

const sitesAtReport = (run: Run, inputs: ReportInputs): Op<CodemodResult> =>
  op('sitesAtReport')(async (ctx): Promise<CodemodResult> => {
    const { codemod, codemodTexts } = inputs;
    const texts = await ctx.use(textsOf(run.cwd, [...codemodTexts.keys()], run.ports));
    return {
      ...codemod,
      applied: followSites(codemod.applied ?? [], codemodTexts, texts),
      residual: followSites(codemod.residual, codemodTexts, texts),
    };
  });

const buildRunReport = (run: Run, inputs: ReportInputs): Op<ReturnType<typeof buildReport>> =>
  op('buildRunReport')(async (ctx): Promise<ReturnType<typeof buildReport>> => {
    const finishedAt = new Date(wallNow(run.context)).toISOString();
    const table = await ctx.use(loadMappingTable());
    const generatedNames = await ctx.use(loadGeneratedNames());
    const emittedNames = generatedNames.filter((entry) =>
      inputs.generated.some((file) => file.module === entry.module),
    );
    const codemod = await ctx.use(sitesAtReport(run, inputs));
    const { sites, rows } = sitesOf(codemod, table, emittedNames);
    const split = splitMoves(inputs.outcome.changes);
    const added = addedDependencies(split.rest, inputs.used, finishedAt);
    const { polished, harness, entryError } = run;
    const repairNote = run.notes.find((note) => note.startsWith('repair:'));
    const spansNote = await ctx.use(spansNoteOf(run, inputs));
    const portable = await ctx.use(portableFor(run));
    const dependencies = dependenciesOf(inputs.outcome, split, inputs.plan, added);
    return run.stages.buildReport({
      tool: { version: CLI_VERSION, mappingsHash: table.hash },
      startedAt: new Date(run.startedAt).toISOString(),
      finishedAt,
      mode: dependencies.byo === undefined ? 'default' : 'byo',
      configHash: sha256(portable.scrubJSON(JSON.stringify({ ...run.options, stages: undefined }))),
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
        ...callsBeforeOf(inputs.codemod, file),
        ...optionsBeforeOf(inputs, file),
      })),
      sites,
      mapping: rows,
      dependencies,
      generated: generatedPaths(inputs.generated),
      repairRounds: inputs.repaired.rounds,
      ...(repairNote === undefined ? {} : { repairNote }),
      ...(spansNote === undefined ? {} : { spansNote }),
      ...(codemod.hasNewMeters === true ? { metricsNote: METRICS_NOTE } : {}),
      idempotentMarks: inputs.codemod.idempotentMarks ?? [],
      check: inputs.checked,
      ...(polished === undefined
        ? {}
        : { polish: polished.result, testsRewritten: polished.testsRewritten }),
      ...(entryError === undefined ? {} : { harness: { entryError } }),
      ...(harness === undefined ? {} : { harness: { ...harness } }),
    });
  });

const writeReports = (run: Run, built: Parameters<UpgradeStages['writeReport']>[1]): Op<void> =>
  op('writeReports')(async (ctx): Promise<void> => {
    const portable = await ctx.use(portableFor(run));
    const scrub = { json: portable.scrubJSON, markdown: portable.text };
    if (run.options.reportDir === REPORT_DIR) {
      await run.stages.writeReport(run.cwd, built, run.ports, scrub);
      return;
    }
    await ctx.use(
      writeAtomic(
        run.ports,
        join(run.reportRoot, 'report.json'),
        scrub.json(`${JSON.stringify(built, null, 2)}\n`),
      ),
    );
    await ctx.use(
      writeAtomic(
        run.ports,
        join(run.reportRoot, 'report.md'),
        scrub.markdown(renderMarkdown(built)),
      ),
    );
  });

export const reportStage = (run: Run, inputs: ReportInputs): Op<ExitCode> =>
  op('reportStage')(async (ctx): Promise<ExitCode> => {
    const built = await ctx.use(buildRunReport(run, inputs));
    if (built.problems.length > 0) {
      recordFailure(run, built.problems.join('; '));
      run.results.push(ExitCode.INTERNAL);
    }
    const code = exitCodeOf(run.results.length === 0 ? [ExitCode.OK] : run.results);
    await ctx.use(writeReports(run, { ...built, exitCode: code }));
    return code;
  });
