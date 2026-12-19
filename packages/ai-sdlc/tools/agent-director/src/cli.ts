import path from 'node:path';
import { map, mapError, orElse } from '@better-effect/core';
import { causeOf, err, ok, op, panic } from '@better-effect/kernel';
import type { Op, OpResult, Result } from '@better-effect/kernel';
import { isArray, isRecord, isString, propertyOf } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { checkCore, firstStop, isCoreDouble, runChecks } from './checks.ts';
import type { MachineReport } from './checks.ts';
import { readOrAsk } from './choose.ts';
import { readJobs } from './cli-jobs.ts';
import { USAGE } from './cli-usage.ts';
import { CheckFailed, DirectorRunning, UsageError } from './errors.ts';
import type { Declined, GitError, StateError } from './errors.ts';
import { parseFlags } from './flags.ts';
import { confirmAndMove } from './go-move.ts';
import { harnessRegistry } from './harness/index.ts';
import { CORE_TESTED_VERSION } from './model.ts';
import type {
  Answer,
  AnswerLine,
  Command,
  DirectorConfig,
  DirectorState,
  Environment,
  Flags,
  StartPlan,
} from './model.ts';
import { repositoryOf, vendorPolicyOf } from './models-policy.ts';
import type {
  Exec,
  DirectorFiles,
  GitPort,
  HarnessPort,
  CorePort,
  Prompter,
  TrackerPort,
} from './ports.ts';
import { spaceOf } from './space.ts';
import { checkLine, statusLines, summaryLines } from './summary.ts';
import type { JobSummaryInput } from './summary.ts';

export { parseFlags, USAGE };

export const HC_VARIABLE = 'AGENT_DIRECTOR_HC';
export const CONFIG_MISSING = '--config is missing: run pnpm contribute';
export const NO_DIRECTOR = 'contribute: no agent-director runs on this machine. Nothing to stop.';

export interface SlotName {
  readonly slot: string;
}
export interface ContributeDeps {
  readonly env: Environment;
  readonly cwd: string;
  readonly host: string;
  readonly now: () => number;
  readonly exec: Exec;
  readonly prompter: Prompter;
  readonly files: DirectorFiles;
  readonly mainCloneOf: (cwd: string) => Op<string, GitError>;
  readonly claudeSettings: () => Op<string | undefined, StateError>;
  readonly git: (mainClone: string) => GitPort;
  readonly core: (command: Command) => CorePort;
  readonly tracker: (repository: string) => TrackerPort;
  readonly slotsOf: (
    answer: Answer,
    vendorOf: (line: AnswerLine) => string | undefined,
  ) => Result<readonly SlotName[], CheckFailed>;
}
export type ContributeEnd =
  | { readonly kind: 'done'; readonly code: 0 | 1 }
  | {
      readonly kind: 'go';
      readonly plan: StartPlan;
      readonly harnesses: readonly HarnessPort[];
    };
export type ContributeError = UsageError | CheckFailed | Declined | DirectorRunning | StateError;

const DONE: ContributeEnd = Object.freeze({ kind: 'done', code: 0 });

export function decodeConfig(text: string): OpResult<DirectorConfig, UsageError> {
  const parsed = parseJson(text);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) {
    return err(new UsageError({ message: 'the config file is not a JSON object' }));
  }
  const root = parsed.value;
  const problems: string[] = [];
  const text1 = (source: unknown, key: string, label: string): string => {
    const found = propertyOf(source, key, isString);
    if ((found?.trim() ?? '') === '') problems.push(label);
    return found ?? '';
  };
  const list = (source: unknown, key: string): readonly string[] => {
    const found = propertyOf(source, key, isArray);
    const words = (found ?? []).filter(isString);
    if (words.length !== found?.length || words.length === 0) problems.push(key);
    return words;
  };
  const jobs = root['jobTasks'];
  const config: DirectorConfig = {
    modelsFile: text1(root, 'modelsFile', 'modelsFile'),
    repositoryFile: text1(root, 'repositoryFile', 'repositoryFile'),
    workOrderTask: text1(root, 'workOrderTask', 'workOrderTask'),
    telemetryCheck: list(root, 'telemetryCheck'),
    telemetrySetup: list(root, 'telemetrySetup'),
    telemetryDoc: text1(root, 'telemetryDoc', 'telemetryDoc'),
    processFolder: text1(root, 'processFolder', 'processFolder'),
    processEntry: text1(root, 'processEntry', 'processEntry'),
    worktreesFolder: text1(root, 'worktreesFolder', 'worktreesFolder'),
    scratchFolder: text1(root, 'scratchFolder', 'scratchFolder'),
    nxCacheFolder: text1(root, 'nxCacheFolder', 'nxCacheFolder'),
    limitsFile: text1(root, 'limitsFile', 'limitsFile'),
    markersFile: text1(root, 'markersFile', 'markersFile'),
    transitionFiles: list(root, 'transitionFiles'),
    routeFiles: list(root, 'routeFiles'),
    inputsBeforeExecutionFile: text1(
      root,
      'inputsBeforeExecutionFile',
      'inputsBeforeExecutionFile',
    ),
    roundNumberFile: text1(root, 'roundNumberFile', 'roundNumberFile'),
    otelReport: list(root, 'otelReport'),
    workerReport: list(root, 'workerReport'),
    redScope: list(root, 'redScope'),
    cleanRoom: list(root, 'cleanRoom'),
    attemptsFolder: text1(root, 'attemptsFolder', 'attemptsFolder'),
    jobTasks: {
      sweep: text1(jobs, 'sweep', 'jobTasks.sweep'),
      watch: text1(jobs, 'watch', 'jobTasks.watch'),
      polish: text1(jobs, 'polish', 'jobTasks.polish'),
      heal: text1(jobs, 'heal', 'jobTasks.heal'),
    },
    selfPaths: list(root, 'selfPaths'),
  };
  return problems.length === 0
    ? ok(config)
    : err(new UsageError({ message: `the config file has no valid ${problems.join(', ')}` }));
}

function constant<A>(name: string, value: A): Op<A> {
  return op(name)(async () => Promise.resolve(value));
}

function commandOf(
  flags: Flags,
  env: Environment,
): { readonly command: Command; readonly double: boolean } {
  const named = (env[HC_VARIABLE] ?? '').trim();
  if (flags.hc !== undefined) return { command: flags.hc, double: true };
  return named === ''
    ? { command: ['hc'], double: false }
    : { command: named.split(/\s+/u), double: true };
}

function readConfig(
  flags: Flags,
  deps: ContributeDeps,
): Op<DirectorConfig, UsageError | StateError> {
  return op<{ errors: UsageError | StateError }>('read-config')(async (ctx) => {
    if (flags.config === undefined) return ctx.fail(new UsageError({ message: CONFIG_MISSING }));
    const file = path.resolve(deps.cwd, flags.config);
    const text = await ctx.use(deps.files.readText(file));
    if (text === undefined) {
      return ctx.fail(new UsageError({ message: `the config file ${file} does not exist` }));
    }
    const config = decodeConfig(text);
    return config.kind === 'ok' ? config.value : ctx.fail(config.error);
  });
}

function stopRun(flags: Flags, deps: ContributeDeps): Op<ContributeEnd, StateError> {
  return op<{ errors: StateError }>('stop-run')(async (ctx) => {
    const word = flags.stop === 'now' ? 'now' : 'drain';
    const pid = await ctx.use(deps.files.state.holder());
    if (pid === undefined) {
      deps.prompter.say(NO_DIRECTOR);
      return DONE;
    }
    await ctx.use(deps.files.stop.write(`${word} flag\n`));
    const asked = word === 'now' ? 'stop now' : 'drain';
    deps.prompter.say(`contribute: asked agent-director ${String(pid)} to ${asked}.`);
    return DONE;
  });
}

function coreGaps(core: CorePort, say: (line: string) => void): Op<ContributeEnd> {
  const reported = map(checkCore(core), (gaps): ContributeEnd => {
    for (const method of gaps.methods) say(`herdr-core contract: missing method ${method}`);
    for (const field of gaps.fields) say(`herdr-core contract: missing field ${field}`);
    if (gaps.generation !== undefined) {
      say(`herdr-core contract: generation ${String(gaps.generation)} is not generation 1`);
    }
    const clean =
      gaps.methods.length === 0 && gaps.fields.length === 0 && gaps.generation === undefined;
    if (clean) say('herdr-core contract: every method and field is there');
    return { kind: 'done', code: clean ? 0 : 1 };
  });
  return orElse(reported, (error): Op<ContributeEnd> => {
    say(`herdr-core contract: ${error.message}`);
    return constant('core-contract-failed', { kind: 'done', code: 1 });
  });
}

function repositoryOfClone(
  mainClone: string,
  config: DirectorConfig,
  files: DirectorFiles,
): Op<string, CheckFailed | StateError> {
  return op<{ errors: CheckFailed | StateError }>('read-repository')(async (ctx) => {
    const file = path.join(mainClone, config.repositoryFile);
    const text = await ctx.use(files.readText(file));
    const named = repositoryOf(text ?? '');
    return named.kind === 'ok' ? named.value : ctx.fail(named.error);
  });
}

function stopped(report: MachineReport): CheckFailed | undefined {
  const line = firstStop(report);
  return line === undefined
    ? undefined
    : new CheckFailed({
        check: line.name,
        message: `${line.name}: ${line.detail}`,
        fix: line.fix ?? '',
      });
}

interface Start {
  readonly flags: Flags;
  readonly config: DirectorConfig;
  readonly mainClone: string;
  readonly command: Command;
  readonly double: boolean;
}

function summaryOf(input: {
  readonly report: MachineReport;
  readonly answer: Answer;
  readonly slots: readonly string[];
  readonly flags: Flags;
  readonly summary: JobSummaryInput | undefined;
  readonly saved: DirectorState | undefined;
  readonly repository: string;
  readonly space: string | undefined;
}): readonly string[] {
  const { summary, saved, ...rest } = input;
  return summaryLines({
    ...rest,
    hold: saved?.hold,
    tested: CORE_TESTED_VERSION,
    ...(summary === undefined ? {} : { jobs: summary }),
  });
}

function startPlan(
  start: Start,
  deps: ContributeDeps,
): Op<ContributeEnd, CheckFailed | Declined | StateError> {
  return op<{ errors: CheckFailed | Declined | StateError }>('start-plan')(async (ctx) => {
    const { flags, config, mainClone, command } = start;
    const repository = await ctx.use(repositoryOfClone(mainClone, config, deps.files));
    const core = deps.core(command);
    const tracker = deps.tracker(repository);
    const report = await ctx.use(
      runChecks(
        {
          mainClone,
          baseRef: flags.baseRef,
          repository,
          dryRun: flags.dryRun,
          coreDouble: start.double,
          config,
          env: deps.env,
        },
        {
          core,
          tracker,
          git: deps.git(mainClone),
          exec: deps.exec,
          harnesses: (claudeModels) =>
            harnessRegistry({ exec: deps.exec, claudeModels, settings: deps.claudeSettings() }),
        },
      ),
    );
    for (const line of report.lines) deps.prompter.say(checkLine(line));
    const failure = stopped(report);
    const { login, policy } = report;
    if (failure !== undefined) return ctx.fail(failure);
    if (login === undefined || policy === undefined) {
      return ctx.fail(
        new CheckFailed({ check: 'checks', message: 'the checks gave no login', fix: '' }),
      );
    }
    const ask = { prompter: deps.prompter, answers: deps.files.answers, now: deps.now };
    const read = await ctx.use(
      readOrAsk({ setup: flags.setup, login, usable: report.usable, host: deps.host }, ask),
    );
    const { answer, summary } = await ctx.use(
      readJobs(
        { flags, config, mainClone, answer: read, report, repository },
        { files: deps.files, tracker, ask },
      ),
    );
    const vendors = vendorPolicyOf(policy, flags.anyReviewer);
    const slots = deps.slotsOf(answer, (line) => vendors.vendorOf(line.model));
    if (slots.kind === 'failure') return ctx.fail(slots.error);
    if (slots.kind !== 'ok') return panic(causeOf(slots));
    const saved = await ctx.use(deps.files.state.read());
    const space = await ctx.use(spaceOf({ flags, env: deps.env, core }));
    const slotNames = slots.value.map((item) => item.slot);
    for (const line of summaryOf({
      report,
      answer,
      slots: slotNames,
      flags,
      summary,
      saved,
      repository,
      space,
    })) {
      deps.prompter.say(line);
    }
    await ctx.use(
      confirmAndMove({
        dryRun: flags.dryRun,
        prompter: deps.prompter,
        git: deps.git(mainClone),
        mainClone,
        baseRef: flags.baseRef,
      }),
    );
    return {
      kind: 'go',
      plan: {
        flags,
        config,
        mainClone,
        repository,
        login,
        core: command,
        answer,
        report,
        vendorPolicy: vendors,
        coreDouble: start.double && isCoreDouble(report.coreVersion),
        space,
      },
      harnesses: harnessRegistry({
        exec: deps.exec,
        claudeModels: policy.claudeModels,
        settings: deps.claudeSettings(),
      }),
    };
  });
}

export function contribute(
  args: readonly string[],
  deps: ContributeDeps,
): Op<ContributeEnd, ContributeError> {
  return op<{ errors: ContributeError }>('contribute')(async (ctx) => {
    const parsed = parseFlags(args);
    if (parsed.kind !== 'ok') {
      deps.prompter.say(USAGE);
      return ctx.fail(parsed.error);
    }
    const flags = parsed.value;
    if (flags.help) {
      deps.prompter.say(USAGE);
      return DONE;
    }
    if (flags.stop !== undefined) return ctx.use(stopRun(flags, deps));
    if (flags.status) {
      const state = await ctx.use(deps.files.state.read());
      for (const line of statusLines(state)) deps.prompter.say(line);
      return DONE;
    }
    const config = await ctx.use(readConfig(flags, deps));
    const { command, double } = commandOf(flags, deps.env);
    if (flags.checkCore) return ctx.use(coreGaps(deps.core(command), deps.prompter.say));
    const mainClone = await ctx.use(
      mapError(
        deps.mainCloneOf(deps.cwd),
        () =>
          new CheckFailed({
            check: 'repository',
            message: 'not inside the repository',
            fix: 'cd into the clone of the repository',
          }),
      ),
    );
    const lock = await ctx.use(deps.files.state.lock());
    if (lock !== 'locked') {
      return ctx.fail(
        new DirectorRunning({
          message: `an agent-director already runs on this machine (pid ${String(lock.pid)})`,
          pid: lock.pid,
        }),
      );
    }
    return ctx.use(startPlan({ flags, config, mainClone, command, double }, deps));
  });
}
