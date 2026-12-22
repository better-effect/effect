import path from 'node:path';
import { map, mapError, orElse } from '@better-effect/core';
import { causeOf, op, panic } from '@better-effect/kernel';
import type { Op, Result, SyncResult } from '@better-effect/kernel';
import type { PriceTable, PricingError } from '@better-effect/zf-pricing';
import { priceCheck } from './price-check.ts';
import type { PriceCheck } from './price-check.ts';
import { firstStop, isCoreDouble, runChecks } from './checks.ts';
import type { MachineReport } from './checks.ts';
import { readOrAsk } from './choose.ts';
import { decodeConfig } from './cli-config.ts';
import { readJobs } from './cli-jobs.ts';
import { USAGE } from './cli-usage.ts';
import { CheckFailed, DirectorRunning, UsageError, tried } from '@better-effect/zf-model';
import type {
  Declined,
  GitError,
  StateError,
  Answer,
  AnswerLine,
  Command,
  DirectorConfig,
  DirectorState,
  Environment,
  Flags,
  StartPlan,
} from '@better-effect/zf-model';
import { parseFlags } from './flags.ts';
import { confirmAndMove } from './go-move.ts';
import { noticesOf, pluginsOf, selectFactories } from './cli-harnesses.ts';
import type { HarnessSource } from './cli-harnesses.ts';
import type { HarnessFactory, HarnessPlugin } from '@better-effect/zf-harness-contract';
import { repositoryOf, vendorPolicyOf } from '@better-effect/zf-eligibility';
import type { Exec, DirectorFiles, GitPort, Prompter, TrackerPort } from '@better-effect/zf-ports';
import type { SessionHost, SessionHostProfile } from '@better-effect/zf-session-host-contract';
import { runnerPlacement } from '@better-effect/zf-sessions';
import { reportLines, sinceOf } from './report-run.ts';
import { checkLine, statusLines, summaryLines } from './summary.ts';
import type { HarnessNotice, JobSummaryInput } from './summary.ts';

export { parseFlags, USAGE };

export const CONFIG_MISSING = '--config is missing: run pnpm contribute';
export const NO_DIRECTOR = 'contribute: no agent-director runs on this machine. Nothing to stop.';

export interface PriceSource {
  readonly file: string;
  readonly read: () => SyncResult<PriceTable, PricingError>;
}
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
  readonly userHome: string;
  readonly harnesses: readonly HarnessFactory[];
  readonly git: (mainClone: string, repository: string) => GitPort;
  readonly sessionHost: SessionHostProfile;
  readonly core: (command: Command) => SessionHost;
  readonly tracker: (repository: string, trustedLogins: readonly string[]) => TrackerPort;
  readonly prices: PriceSource;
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
      readonly harnesses: readonly HarnessPlugin[];
    };
export type ContributeError = UsageError | CheckFailed | Declined | DirectorRunning | StateError;

const DONE: ContributeEnd = Object.freeze({ kind: 'done', code: 0 });

function sourceOf(deps: ContributeDeps): HarnessSource {
  return {
    exec: deps.exec,
    env: deps.env,
    userHome: deps.userHome,
    readText: deps.files.readText,
  };
}

function constant<A>(name: string, value: A): Op<A> {
  return op(name)(async () => Promise.resolve(value));
}

function priceStep(
  deps: ContributeDeps,
  input: {
    readonly flags: Flags;
    readonly answer: Answer;
    readonly harnesses: readonly HarnessPlugin[];
  },
): PriceCheck {
  const priced = priceCheck({
    lines: [...input.answer.lines, ...input.answer.jobs],
    prices: deps.prices.read(),
    file: deps.prices.file,
    allowUnpriced: input.flags.allowUnpriced,
    plugins: input.harnesses,
  });
  for (const line of priced.lines) deps.prompter.say(checkLine(line));
  return priced;
}

function commandOf(
  flags: Flags,
  env: Environment,
  host: SessionHostProfile,
): { readonly command: Command; readonly double: boolean } {
  const named = (env[host.variables.command] ?? '').trim();
  if (flags.hostCommand !== undefined) return { command: flags.hostCommand, double: true };
  return named === ''
    ? { command: host.defaultCommand, double: false }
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

function scratchRoot(flags: Flags, deps: ContributeDeps): Op<string | undefined> {
  return op('report-root')(async (ctx) => {
    const config = await ctx.use(tried(readConfig(flags, deps)));
    if (!config.ok) return undefined;
    const clone = await ctx.use(tried(deps.mainCloneOf(deps.cwd)));
    return clone.ok ? path.join(clone.value, '.git', config.value.scratchFolder) : undefined;
  });
}

function reportRun(flags: Flags, deps: ContributeDeps): Op<ContributeEnd> {
  return op('report-run')(async (ctx) => {
    const root = await ctx.use(scratchRoot(flags, deps));
    const lines = await ctx.use(
      reportLines(deps, {
        from: sinceOf(flags.sinceHours, deps.now()),
        root,
        short: false,
      }),
    );
    for (const line of lines) deps.prompter.say(line);
    return DONE;
  });
}

function earlyRun(flags: Flags, deps: ContributeDeps): Op<ContributeEnd, StateError> | undefined {
  if (flags.report) return reportRun(flags, deps);
  return flags.stop === undefined ? undefined : stopRun(flags, deps);
}

function coreGaps(
  input: { readonly core: SessionHost; readonly host: SessionHostProfile },
  say: (line: string) => void,
): Op<ContributeEnd> {
  const { core, host } = input;
  const reported = map(core.gaps(), (gaps): ContributeEnd => {
    const clean = gaps.length === 0;
    for (const gap of gaps) {
      for (const line of gap.lines) say(`${host.displayName} contract: ${line}`);
    }
    if (clean) say(`${host.displayName} contract: every method and field is there`);
    return { kind: 'done', code: clean ? 0 : 1 };
  });
  return orElse(reported, (error): Op<ContributeEnd> => {
    say(`${host.displayName} contract: ${error.message}`);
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
  readonly factories: readonly HarnessFactory[];
}

function summaryOf(input: {
  readonly host: SessionHostProfile;
  readonly report: MachineReport;
  readonly answer: Answer;
  readonly slots: readonly string[];
  readonly flags: Flags;
  readonly summary: JobSummaryInput | undefined;
  readonly saved: DirectorState | undefined;
  readonly repository: string;
  readonly placement: string | undefined;
  readonly notices: readonly HarnessNotice[];
}): readonly string[] {
  const { summary, saved, ...rest } = input;
  return summaryLines({
    ...rest,
    hold: saved?.hold,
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
    const tracker = deps.tracker(repository, config.trustedLogins);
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
          host: deps.sessionHost,
          tracker,
          git: deps.git(mainClone, repository),
          exec: deps.exec,
          harnesses: (listedIDs) => pluginsOf(sourceOf(deps), listedIDs, start.factories),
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
    const harnesses = pluginsOf(sourceOf(deps), policy.listedIDs, start.factories);
    const vendors = vendorPolicyOf(policy, flags.anyReviewer);
    const slots = deps.slotsOf(answer, (line) => vendors.vendorOf(line.model));
    if (slots.kind === 'failure') return ctx.fail(slots.error);
    if (slots.kind !== 'ok') return panic(causeOf(slots));
    const priced = priceStep(deps, { flags, answer, harnesses });
    if (priced.refusal !== undefined) return ctx.fail(priced.refusal);
    const saved = await ctx.use(deps.files.state.read());
    const placement = await ctx.use(
      runnerPlacement({ flags, env: deps.env, core, host: deps.sessionHost }),
    );
    const slotNames = slots.value.map((item) => item.slot);
    for (const line of summaryOf({
      host: deps.sessionHost,
      report,
      answer,
      slots: slotNames,
      flags,
      summary,
      saved,
      repository,
      placement,
      notices: noticesOf(harnesses),
    })) {
      deps.prompter.say(line);
    }
    await ctx.use(
      confirmAndMove({
        dryRun: flags.dryRun,
        prompter: deps.prompter,
        git: deps.git(mainClone, repository),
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
        placement,
        pricesChecked: priced.checked,
      },
      harnesses,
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
    const early = earlyRun(flags, deps);
    if (early !== undefined) return ctx.use(early);
    if (flags.status) {
      const state = await ctx.use(deps.files.state.read());
      for (const line of statusLines(state)) deps.prompter.say(line);
      return DONE;
    }
    const config = await ctx.use(readConfig(flags, deps));
    const factories = selectFactories(deps.harnesses, config.harnesses);
    if (factories.kind === 'failure') return ctx.fail(factories.error);
    if (factories.kind !== 'ok') return panic(causeOf(factories));
    const { command, double } = commandOf(flags, deps.env, deps.sessionHost);
    if (flags.checkCore) {
      return ctx.use(
        coreGaps({ core: deps.core(command), host: deps.sessionHost }, deps.prompter.say),
      );
    }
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
    await ctx.use(deps.files.stop.remove());
    return ctx.use(
      startPlan({ flags, config, mainClone, command, double, factories: factories.value }, deps),
    );
  });
}
