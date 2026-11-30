import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { writeAtomic } from './atomic-write.ts';
import { BenchError } from './bench/types.ts';
import { check } from './check.ts';
import { runCodemod } from './codemod.ts';
import { compose } from './compose.ts';
import { applyDependencies, planDependencies } from './deps.ts';
import type { DepSource, UsedImport } from './deps.ts';
import { EXIT_PRIORITY, ExitCode } from './exit-codes.ts';
import {
  MAPPINGS_HASH_UNAVAILABLE,
  loadGeneratedNames,
  loadMappingTable,
} from './mapping-table.ts';
import { generateModules } from './generate.ts';
import { DEFAULT_HARNESS_RUNS, runHarness } from './harness.ts';
import type { HarnessResult } from './harness.ts';
import { batchOf, execPolishGit, runPolish } from './polish.ts';
import type { PolishGit, PolishHarness, PolishOutcome } from './polish.ts';
import type { Ports } from './ports.ts';
import { preflight } from './preflight.ts';
import { bundlerEntriesOf, effectStillImported, listSourceFiles, loadProject } from './project.ts';
import { REPORT_DIR, buildReport, renderMarkdown, writeReport } from './report.ts';
import type { DependencyRecord, MappingRow, SiteInput } from './report.ts';
import { repairLoop } from './repair.ts';
import { resolveSite } from './report-sites.ts';
import type { DraftFate } from './report-sites.ts';
import type { ImportStyle, ProjectInfo, SiteDraft } from './types.ts';
import { addBeforeWorktree, removeWorktree } from './worktree.ts';
import type { BeforeWorktree } from './worktree.ts';

/** How migrated airlocks retry (`--semantics airlockTransient=...`): `preserve` writes `retry: false`, `enable` leaves it out. */
export type AirlockTransientSemantics = 'preserve' | 'enable';

/** How `timeout` semantics are migrated (`--semantics timeout=...`). */
export type TimeoutSemantics = 'wait-for-cleanup' | 'deadline';

/** The pipeline stages; `upgrade` calls them in this order and tests replace them with fakes. */
export interface UpgradeStages {
  readonly preflight: typeof preflight;
  readonly codemod: typeof runCodemod;
  readonly compose: typeof compose;
  readonly generate: typeof generateModules;
  readonly planDependencies: typeof planDependencies;
  readonly applyDependencies: typeof applyDependencies;
  readonly repair: typeof repairLoop;
  readonly check: typeof check;
  readonly polish: typeof runPolish;
  readonly harness: typeof runHarness;
  readonly buildReport: typeof buildReport;
  readonly writeReport: typeof writeReport;
}

/** The real stages. */
export const DEFAULT_STAGES: UpgradeStages = {
  preflight,
  codemod: runCodemod,
  compose,
  generate: generateModules,
  planDependencies,
  applyDependencies,
  repair: repairLoop,
  check,
  polish: runPolish,
  harness: runHarness,
  buildReport,
  writeReport,
};

/** Polish loop settings of `upgrade`; absent means the loop is off. */
export interface UpgradePolish {
  readonly harness: PolishHarness;
  readonly maxRounds?: number;
  readonly git?: PolishGit;
  readonly markedTests?: ReadonlySet<string>;
}

/** Options of `better-effect upgrade` (flags of the task, already parsed). */
export interface UpgradeOptions {
  /** Absolute project root (the working tree is the after side). */
  readonly cwd: string;
  /** `--only <glob>`. */
  readonly only?: string;
  /** `--deps-from <tarball-dir>`: install better-effect packages from local tarballs. */
  readonly depsFrom?: string;
  /** `--no-install`. */
  readonly install: boolean;
  /** False for `--no-bench`: no worktree, no harness, `harness` stays absent from the report. */
  readonly bench: boolean;
  /** `--gate`. */
  readonly gate: boolean;
  /** `--report-dir <dir>`, relative to `cwd` (default `be-migration`). */
  readonly reportDir: string;
  /** `--semantics timeout=...`. */
  readonly timeout: TimeoutSemantics;
  /** `--semantics airlockTransient=...`. */
  readonly airlockTransient?: AirlockTransientSemantics;
  /** `--import-style`. */
  readonly importStyle: ImportStyle;
  /** `--allow-node-mismatch`. */
  readonly allowNodeMismatch: boolean;
  /** Node version to test against `engines.node` (`process.version` when absent). */
  readonly nodeVersion?: string;
  /** The optional harness polish loop (off when absent). */
  readonly polish?: UpgradePolish;
  /** Stages to use instead of `DEFAULT_STAGES` (partial overrides). */
  readonly stages?: Partial<UpgradeStages>;
}

/** Result of reading the arguments of `better-effect upgrade`. */
export type ParsedUpgradeArgs =
  | { readonly ok: true; readonly options: Omit<UpgradeOptions, 'cwd' | 'stages' | 'nodeVersion'> }
  | { readonly ok: false; readonly message: string };

/** `<reportDir>/upgrade.json`: what this run did that the migration report has no field for. */
export interface UpgradeRecord {
  readonly exitCode: number;
  /** Stage names in the order they ran. */
  readonly stages: readonly string[];
  readonly node: {
    readonly version: string;
    readonly engines?: string;
    readonly mismatch: boolean;
    readonly allowed: boolean;
  };
  /** True when the source files were rewritten and kept although the run did not exit 0. */
  readonly filesRewritten: boolean;
  /** Plain-language notes, for example how to restore the tree with git after exit 3. */
  readonly notes: readonly string[];
  /** The harness result; absent with `--no-bench`. */
  readonly harness?: HarnessResult;
  /** The polish loop result; absent when the loop did not run. */
  readonly polish?: PolishOutcome['result'];
}

/** Version of this CLI as written into reports. */
export const CLI_VERSION = '0.1.0';

export { MAPPINGS_HASH_UNAVAILABLE };

const OK_RESULT: readonly ExitCode[] = [ExitCode.OK];

function fail(message: string): ParsedUpgradeArgs {
  return { ok: false, message };
}

/** Reads `--only`, `--deps-from`, `--no-install`, `--no-bench`, `--gate`, `--report-dir`, `--semantics`, `--import-style`, `--allow-node-mismatch`; an unknown flag, a missing value or a bad enum is a usage error. */
export function parseUpgradeArgs(args: readonly string[]): ParsedUpgradeArgs {
  let only: string | undefined;
  let depsFrom: string | undefined;
  let install = true;
  let bench = true;
  let gate = false;
  let reportDir = 'be-migration';
  let timeout: TimeoutSemantics = 'wait-for-cleanup';
  let airlockTransient: AirlockTransientSemantics = 'preserve';
  let importStyle: ImportStyle = 'packages';
  let allowNodeMismatch = false;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    const takeValue = (): string | undefined => {
      index += 1;
      const value = args[index];
      return value === undefined || value.startsWith('--') ? undefined : value;
    };
    switch (arg) {
      case '--no-install':
        install = false;
        break;
      case '--no-bench':
        bench = false;
        break;
      case '--gate':
        gate = true;
        break;
      case '--allow-node-mismatch':
        allowNodeMismatch = true;
        break;
      case '--only':
      case '--deps-from':
      case '--report-dir':
      case '--semantics':
      case '--import-style': {
        const value = takeValue();
        if (value === undefined) return fail(`Option ${arg} needs a value.`);
        if (arg === '--only') only = value;
        else if (arg === '--deps-from') depsFrom = value;
        else if (arg === '--report-dir') reportDir = value;
        else if (arg === '--semantics') {
          if (value === 'airlockTransient=preserve' || value === 'airlockTransient=enable') {
            airlockTransient = value === 'airlockTransient=enable' ? 'enable' : 'preserve';
          } else if (value === 'timeout=wait-for-cleanup' || value === 'timeout=deadline') {
            timeout = value === 'timeout=deadline' ? 'deadline' : 'wait-for-cleanup';
          } else {
            return fail(
              `Bad value for --semantics: ${value}. Use timeout=wait-for-cleanup or timeout=deadline, and airlockTransient=preserve or airlockTransient=enable.`,
            );
          }
        } else {
          if (value !== 'packages' && value !== 'kit') {
            return fail(`Bad value for --import-style: ${value}. Use packages or kit.`);
          }
          importStyle = value;
        }
        break;
      }
      default:
        return fail(`Unknown option: ${arg}. Run better-effect --help for the options of upgrade.`);
    }
  }
  return {
    ok: true,
    options: {
      ...(only === undefined ? {} : { only }),
      ...(depsFrom === undefined ? {} : { depsFrom }),
      install,
      bench,
      gate,
      reportDir,
      timeout,
      airlockTransient,
      importStyle,
      allowNodeMismatch,
    },
  };
}

/** The exit code for a set of stage outcomes: the first of 7, 2, 6, 3, 1, 4, 5, 0 that occurs. */
export function exitCodeOf(results: readonly ExitCode[]): ExitCode {
  return EXIT_PRIORITY.find((code) => results.includes(code)) ?? ExitCode.OK;
}

/** A stage failure that ends the pipeline with its own exit code. */
class StageFailure extends Error {
  readonly exitCode: ExitCode;

  constructor(exitCode: ExitCode, message: string) {
    super(message);
    this.name = 'StageFailure';
    this.exitCode = exitCode;
  }
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

async function readOr(ports: Ports, path: string, fallback: string): Promise<string> {
  try {
    return await ports.fs.readText(path);
  } catch {
    return fallback;
  }
}

const TEST_FILE = /(?:\.(?:test|spec)\.[cm]?[jt]sx?$)|(?:(?:^|\/)(?:test|tests|__tests__)\/)/;
const BETTER_EFFECT_IMPORT = /(?:from|import)\s*\(?\s*['"](@better-effect\/[^'"]+)['"]/g;

/** Every `@better-effect/*` specifier in the given files; `production` is false when only test files use it. */
async function usedImports(
  cwd: string,
  files: readonly string[],
  ports: Ports,
): Promise<readonly UsedImport[]> {
  const production = new Map<string, boolean>();
  for (const file of files) {
    const text = await readOr(ports, join(cwd, file), '');
    for (const match of text.matchAll(BETTER_EFFECT_IMPORT)) {
      const specifier = match[1];
      if (specifier === undefined) continue;
      production.set(specifier, (production.get(specifier) ?? false) || !TEST_FILE.test(file));
    }
  }
  return [...production].map(([specifier, isProduction]) => ({
    specifier,
    production: isProduction,
  }));
}

async function hashes(
  cwd: string,
  files: readonly string[],
  ports: Ports,
): Promise<ReadonlyMap<string, string>> {
  const found = new Map<string, string>();
  for (const file of files) found.set(file, sha256(await readOr(ports, join(cwd, file), '')));
  return found;
}

async function depSource(options: UpgradeOptions, ports: Ports): Promise<DepSource> {
  if (options.depsFrom === undefined) return { kind: 'registry' };
  const dir = resolve(options.cwd, options.depsFrom);
  const names = await ports.fs.list(dir).catch(() => [] as readonly string[]);
  return { kind: 'tarballs', dir, files: names.filter((name) => name.endsWith('.tgz')) };
}

/** Runs the pipeline preflight, before worktree, codemod, compose, generate, deps, repair, check, harness, report; resolves with the exit code and never throws for a stage failure (that is 7). */
export async function upgrade(options: UpgradeOptions, ports: Ports): Promise<ExitCode> {
  const stages: UpgradeStages = { ...DEFAULT_STAGES, ...options.stages };
  const { cwd } = options;
  const ran: string[] = [];
  const notes: string[] = [];
  const results: ExitCode[] = [];
  const changed = new Set<string>();
  const reportRoot = join(cwd, options.reportDir);
  const startedAt = ports.clock.nowMs();
  let node: UpgradeRecord['node'] = {
    version: options.nodeVersion ?? process.version,
    mismatch: false,
    allowed: false,
  };
  let harness: HarnessResult | undefined;
  let polished: PolishOutcome | undefined;
  let before: BeforeWorktree | undefined;

  const writeRecord = async (code: ExitCode): Promise<void> => {
    const filesRewritten = changed.size > 0 && code !== ExitCode.OK;
    if (filesRewritten) {
      notes.push(
        'Source files were rewritten and kept. To return to the original tree run `git restore .` and `git clean -fd` (or `git checkout .`).',
      );
    }
    const record: UpgradeRecord = {
      exitCode: code,
      stages: ran,
      node,
      filesRewritten,
      notes,
      ...(harness === undefined ? {} : { harness }),
      ...(polished === undefined ? {} : { polish: polished.result }),
    };
    await writeAtomic(
      ports,
      join(reportRoot, 'upgrade.json'),
      `${JSON.stringify(record, null, 2)}\n`,
    );
  };

  try {
    let project: ProjectInfo = await loadProject(
      cwd,
      options.importStyle,
      ports,
      await bundlerEntriesOf(cwd, ports),
    );
    const refusal = await stages.preflight(project, ports, {
      allowNodeMismatch: options.allowNodeMismatch,
      ...(options.nodeVersion === undefined ? {} : { nodeVersion: options.nodeVersion }),
    });
    if (!refusal.ok) return refusal.exitCode;
    ran.push('preflight');
    node = {
      version: refusal.node.version,
      ...(refusal.node.engines === undefined ? {} : { engines: refusal.node.engines }),
      mismatch: refusal.node.mismatch,
      allowed: refusal.node.allowed,
    };
    notes.push(
      `semantics: timeout=${options.timeout}, airlockTransient=${options.airlockTransient ?? 'preserve'} (recorded; the migrate rules take no option yet)`,
    );

    if (options.bench) {
      before = await addBeforeWorktree(cwd, ports);
      ran.push('worktree');
    }

    const sourceBefore = await listSourceFiles(cwd, ports);
    const hashBefore = await hashes(cwd, sourceBefore, ports);

    ran.push('codemod');
    const codemod = await stages.codemod(
      { cwd, files: sourceBefore, ...(options.only === undefined ? {} : { only: options.only }) },
      ports,
    );
    for (const file of codemod.changedFiles) changed.add(file);
    if (codemod.errors.length > 0) {
      throw new StageFailure(
        ExitCode.INTERNAL,
        `codemod could not write: ${codemod.errors.map((e) => `${e.file} (${e.message})`).join(', ')}`,
      );
    }

    ran.push('compose');
    const composed = await stages.compose(project, ports);
    for (const file of composed.changedFiles) changed.add(file);

    ran.push('generate');
    const generated = await stages.generate(project, [...changed], ports);
    for (const file of generated) if (file.status === 'written') changed.add(file.path);

    ran.push('deps');
    const used = await usedImports(cwd, [...changed], ports);
    const residue = await effectStillImported(cwd, await listSourceFiles(cwd, ports), ports);
    const plan = stages.planDependencies(project, used, await depSource(options, ports), {
      install: options.install,
      stillImported: residue,
    });
    if (plan.kept !== undefined) {
      notes.push(`deps: kept ${plan.kept.join(', ')} because migrated sources still import it`);
    }
    const outcome = await stages.applyDependencies(project, plan, ports);
    if (outcome.exitCode !== ExitCode.OK) {
      throw new StageFailure(ExitCode.INTERNAL, `install failed: ${outcome.installOutput}`);
    }
    if (outcome.changes.length > 0) changed.add('package.json');
    project = await loadProject(cwd, options.importStyle, ports, project.bundlerEntries);

    ran.push('repair');
    const repaired = await stages.repair(project, ports);
    for (const file of repaired.changedFiles) changed.add(file);
    results.push(repaired.exitCode);

    ran.push('check');
    const runCheck = (): ReturnType<typeof check> =>
      stages.check(project, { strict: false, json: false, duplicates: false }, ports);
    let checked = await runCheck();
    const polish = options.polish;
    if (polish !== undefined && !checked.clean) {
      ran.push('polish');
      const git = polish.git ?? execPolishGit(ports);
      // the deterministic result is committed first, so a discarded round never loses it
      if ((await git.changes(cwd)).length > 0) {
        await git.commit(cwd, 'better-effect: deterministic migration');
      }
      polished = await stages.polish(
        {
          cwd,
          harness: polish.harness.name,
          reportDir: options.reportDir,
          ...(polish.maxRounds === undefined ? {} : { maxRounds: polish.maxRounds }),
        },
        {
          harness: polish.harness,
          git,
          batch: async () => batchOf(await runCheck()),
          ...(polish.markedTests === undefined ? {} : { markedTests: polish.markedTests }),
        },
      );
      if (polished !== undefined) {
        for (const round of polished.result.rounds) {
          for (const file of round.filesChanged) changed.add(file);
        }
        checked = await runCheck();
        if (polished.exitCode === ExitCode.TESTS_DIFFER) {
          results.push(ExitCode.TESTS_DIFFER);
        } else {
          if (polished.exitCode === ExitCode.TYPE_ERRORS) results.push(ExitCode.TYPE_ERRORS);
          results.push(checked.exitCode);
        }
      }
    }
    if (polished === undefined) results.push(checked.exitCode);

    if (before !== undefined) {
      ran.push('harness');
      try {
        harness = await stages.harness(
          before,
          { path: cwd, gitSha: await ports.git.headSha(cwd) },
          { runs: DEFAULT_HARNESS_RUNS, gate: options.gate },
          ports,
        );
        results.push(harness.exitCode);
      } catch (cause) {
        const code = cause instanceof BenchError ? cause.exitCode : ExitCode.INTERNAL;
        results.push(code);
        notes.push(`harness: ${messageOf(cause)}`);
      }
    }

    ran.push('report');
    const sourceAfter = await listSourceFiles(cwd, ports);
    const hashAfter = await hashes(cwd, sourceAfter, ports);
    const finishedAt = new Date(ports.clock.nowMs()).toISOString();
    const table = await loadMappingTable();
    const generatedNames = await loadGeneratedNames();
    const rows: Record<string, MappingRow> = {};
    const siteOf = (draft: SiteDraft, fate: DraftFate): SiteInput => {
      const resolved = resolveSite(draft, fate, table, generatedNames);
      rows[resolved.site.key] ??= resolved.row;
      return resolved.site;
    };
    const rewritten: SiteInput[] = (codemod.applied ?? []).map((draft) => siteOf(draft, 'applied'));
    const leftover: SiteInput[] = codemod.residual.map((draft) => siteOf(draft, 'residual'));
    const sites: SiteInput[] = [...rewritten, ...leftover];
    const added: DependencyRecord[] = outcome.changes
      .filter((change) => change.action === 'added')
      .map((change) => ({
        name: change.name,
        version: change.spec,
        licence: 'unverified',
        published: 'unverified',
        dev: change.field === 'devDependencies',
        area: change.name.replace(/^@better-effect\//, ''),
        sites: used.filter((item) => item.specifier.startsWith(change.name)).length,
        verifiedAt: finishedAt,
        effectFree: true,
      }));
    const built = buildReport({
      tool: { version: CLI_VERSION, mappingsHash: table.hash },
      startedAt: new Date(startedAt).toISOString(),
      finishedAt,
      mode: 'default',
      configHash: sha256(JSON.stringify({ ...options, stages: undefined })),
      project: {
        root: cwd,
        tsconfig: project.tsconfig,
        gitBefore: refusal.gitSha,
        gitAfter: refusal.gitSha,
      },
      files: sourceAfter.map((file) => ({
        file,
        sha256Before: hashBefore.get(file) ?? '',
        sha256After: hashAfter.get(file) ?? '',
      })),
      sites,
      mapping: rows,
      dependencies: {
        added,
        removed: outcome.changes
          .filter((change) => change.action === 'removed')
          .map((change) => ({ name: change.name, version: change.spec })),
        ...(plan.kept === undefined ? {} : { kept: plan.kept }),
      },
      generated: {
        airlocks: generated
          .filter((file) => file.module.startsWith('airlocks/'))
          .map((file) => file.path),
        helpers: generated
          .filter((file) => !file.module.startsWith('airlocks/'))
          .map((file) => file.path),
      },
      repairRounds: repaired.rounds,
      idempotentMarks: codemod.idempotentMarks ?? [],
      check: checked,
      ...(polished === undefined
        ? {}
        : { polish: polished.result, testsRewritten: polished.testsRewritten }),
      ...(harness === undefined ? {} : { harness: { ...harness } }),
    });
    if (built.problems.length > 0) results.push(ExitCode.INTERNAL);
    const code = exitCodeOf(results.length === 0 ? OK_RESULT : results);
    const report = { ...built, exitCode: code };
    if (options.reportDir === REPORT_DIR) {
      await stages.writeReport(cwd, report, ports);
    } else {
      // writeReport always nests below `be-migration`, so a custom directory is written here
      await writeAtomic(
        ports,
        join(reportRoot, 'report.json'),
        `${JSON.stringify(report, null, 2)}\n`,
      );
      await writeAtomic(ports, join(reportRoot, 'report.md'), renderMarkdown(report));
    }
    await writeRecord(code);
    return code;
  } catch (cause) {
    const code = exitCodeOf([
      ...results,
      cause instanceof StageFailure ? cause.exitCode : ExitCode.INTERNAL,
    ]);
    notes.push(messageOf(cause));
    try {
      await writeRecord(code);
    } catch {
      // the exit code still tells the story
    }
    return code;
  } finally {
    if (before !== undefined) await removeWorktree(cwd, before.root, ports);
  }
}
