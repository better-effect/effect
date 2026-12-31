import path from 'node:path';
import { map, mapError, orElse, recover } from '@better-effect/core';
import { withOwnLogin } from '@better-effect/tools-pick';
import { causeOf, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StartDeps } from '@better-effect/zf-gates';
import { priceCheck } from './price-check.ts';
import type { PriceCheck } from './price-check.ts';
import { firstStop, isCoreDouble, runChecks } from './checks.ts';
import type { MachineReport } from './checks.ts';
import { readOrAsk } from './choose.ts';
import type { AskDeps } from './ask-kit.ts';
import { earlyRun, readConfig } from './cli-modes.ts';
import { DONE } from './cli-types.ts';
import type { ContributeDeps, ContributeEnd, ContributeError } from './cli-types.ts';
import type { DirectorFiles, TrackerPort } from '@better-effect/zf-ports';
import { readJobs } from './cli-jobs.ts';
import { branchPart, startBranchOf } from './default-branch.ts';
import { USAGE } from './cli-usage.ts';
import { CheckFailed, DirectorRunning, gitExtrasOf, homeOf } from '@better-effect/zf-model';
import type {
  Declined,
  StateError,
  Answer,
  Command,
  DirectorConfig,
  DirectorState,
  Environment,
  Flags,
} from '@better-effect/zf-model';
import { parseFlags } from './flags.ts';
import { outageOf, runningLine, savedStateOf } from './start-state.ts';
import { moveAndInstall, moveInputOf, NEWER_CODE_LINE } from './main-install.ts';
import { reloadPortOf } from './reload-port.ts';
import { readForRestart } from './restart-answer.ts';
import { maxMinutesWarning, silentPrompter } from './restart-kit.ts';
import { profileLogins, profileStep, startFactories } from './profiles.ts';
import { noticesOf, pluginsOf } from './cli-harnesses.ts';
import type { HarnessSource } from './cli-harnesses.ts';
import type { HarnessFactory, HarnessPlugin } from '@better-effect/zf-harness-contract';
import { repositoryOf, vendorPolicyOf } from '@better-effect/zf-eligibility';
import type { SessionHost, SessionHostProfile } from '@better-effect/zf-session-host-contract';
import { runnerPlacement } from '@better-effect/zf-sessions';
import { checkLine, summaryLines } from './summary.ts';
import type { HarnessNotice, JobSummaryInput, SummaryInput } from './summary.ts';

export { parseFlags, USAGE };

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
    now: deps.now(),
  });
  for (const line of priced.lines) deps.prompter.say(checkLine(line));
  return priced;
}

export function commandOf(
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
        ...(line.outage === true ? { outage: true } : {}),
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
  readonly noDecision: readonly string[];
  readonly decideQuorum: NonNullable<SummaryInput['decideQuorum']>;
}): readonly string[] {
  const { summary, saved, ...rest } = input;
  return summaryLines({
    ...rest,
    hold: saved?.hold,
    ...(summary === undefined ? {} : { jobs: summary }),
  });
}

function gateStartOf(deps: ContributeDeps): { readonly gateStart?: StartDeps } {
  const { gatePrograms } = deps;
  return gatePrograms === undefined
    ? {}
    : {
        gateStart: {
          exists: (file) => deps.files.exists(file),
          readText: (file) => deps.files.readText(file),
          programFound: gatePrograms,
        },
      };
}

function checkedOf(
  report: MachineReport,
): CheckFailed | { readonly login: string; readonly policy: NonNullable<MachineReport['policy']> } {
  const failure = stopped(report);
  if (failure !== undefined) return failure;
  const { login, policy } = report;
  return login === undefined || policy === undefined
    ? new CheckFailed({ check: 'checks', message: 'the checks gave no login', fix: '' })
    : { login, policy };
}

function leaseTrackerOf(
  deps: ContributeDeps,
  input: {
    readonly flags: Flags;
    readonly config: DirectorConfig;
    readonly repository: string;
    readonly login: string;
    readonly read: Answer;
  },
  checkTracker: TrackerPort,
): TrackerPort {
  const { flags, config, repository, login, read } = input;
  const wantsLeases = flags.dryRun && (flags.jobs.length > 0 || read.jobs.length > 0);
  return wantsLeases
    ? deps.tracker(repository, withOwnLogin(config, login).trustedLogins)
    : checkTracker;
}

function askDepsOf(deps: ContributeDeps): AskDeps {
  return {
    prompter: deps.restart > 0 ? silentPrompter(deps.prompter) : deps.prompter,
    answers: deps.files.answers,
    now: deps.now,
  };
}

function answerOf(
  input: {
    readonly flags: Flags;
    readonly login: string;
    readonly usable: MachineReport['usable'];
    readonly leftOut: readonly string[];
  },
  deps: ContributeDeps,
  ask: AskDeps,
): Op<Answer, CheckFailed | StateError> {
  const { flags, login, usable, leftOut } = input;
  if (deps.restart <= 0) {
    return readOrAsk({ setup: flags.setup, login, usable, host: deps.host }, ask);
  }
  return readForRestart(
    { login, usable, leftOut },
    {
      answers: deps.files.answers,
      now: deps.now,
      prompter: deps.prompter,
      event: (line) => recover(deps.files.appendEvent(line), { StateError: () => undefined }),
    },
  );
}

function restartOf(deps: ContributeDeps): { readonly restart?: true } {
  return deps.restart > 0 ? { restart: true } : {};
}

function jobDepsOf(
  deps: ContributeDeps,
  tracker: TrackerPort,
  ask: AskDeps,
): Parameters<typeof readJobs>[1] {
  return {
    files: deps.files,
    tracker,
    ask,
    ...restartOf(deps),
    event: (line) => recover(deps.files.appendEvent(line), { StateError: () => undefined }),
  };
}

function answerInputOf(input: {
  readonly flags: Flags;
  readonly login: string;
  readonly report: MachineReport;
}): Parameters<typeof answerOf>[0] {
  const { flags, login, report } = input;
  return { flags, login, usable: report.usable, leftOut: report.leftOut ?? [] };
}

function leftOutOf(report: MachineReport, answer: Answer): readonly string[] {
  const lines = [...answer.lines, ...answer.jobs];
  return (report.leftOut ?? []).filter((id) => lines.some((line) => line.harness === id));
}

function startPlan(
  start: Start,
  deps: ContributeDeps,
): Op<ContributeEnd, CheckFailed | Declined | StateError> {
  return op<{ errors: CheckFailed | Declined | StateError }>('start-plan')(async (ctx) => {
    const { flags, config, mainClone, command } = start;
    const repository = await ctx.use(repositoryOfClone(mainClone, config, deps.files));
    const defaultBranch = await ctx.use(startBranchOf(deps, repository));
    const core = deps.core(command);
    const checkTracker = deps.tracker(repository, config.trustedLogins);
    const plugins = pluginsOf(sourceOf(deps), [], start.factories);
    await ctx.use(profileStep({ plugins, mainClone, dryRun: flags.dryRun }, deps));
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
          restart: deps.restart > 0,
          outage: await ctx.use(outageOf(deps, config, { repository, mainClone })),
        },
        {
          core,
          host: deps.sessionHost,
          tracker: checkTracker,
          git: deps.git(mainClone, repository, gitExtrasOf(config, defaultBranch)),
          exec: deps.exec,
          harnesses: (listedIDs) => pluginsOf(sourceOf(deps), listedIDs, start.factories),
          ...gateStartOf(deps),
          say: (line) => {
            deps.prompter.say(line);
          },
        },
      ),
    );
    for (const line of report.lines) deps.prompter.say(checkLine(line));
    await ctx.use(profileLogins({ plugins, report, flags }, deps));
    const checked = checkedOf(report);
    if (checked instanceof CheckFailed) return ctx.fail(checked);
    const { login, policy } = checked;
    const ask = askDepsOf(deps);
    const read = await ctx.use(answerOf(answerInputOf({ flags, login, report }), deps, ask));
    const tracker = leaseTrackerOf(deps, { flags, config, repository, login, read }, checkTracker);
    const { answer, summary, jobs } = await ctx.use(
      readJobs(
        { flags, config, mainClone, answer: read, report, repository },
        jobDepsOf(deps, tracker, ask),
      ),
    );
    const harnesses = pluginsOf(sourceOf(deps), policy.listedIDs, start.factories);
    const vendors = vendorPolicyOf(policy, flags.anyReviewer, config.decide.quorum);
    const slots = deps.slotsOf(answer, (line) => vendors.vendorOf(line.model));
    if (slots.kind === 'failure') return ctx.fail(slots.error);
    if (slots.kind !== 'ok') return panic(causeOf(slots));
    const priced = priceStep(deps, { flags, answer, harnesses });
    if (priced.refusal !== undefined) return ctx.fail(priced.refusal);
    const saved = await ctx.use(savedStateOf(deps, { repository, mainClone }));
    const placement = await ctx.use(
      runnerPlacement({ flags, env: deps.env, core, host: deps.sessionHost, repository }),
    );
    const slotNames = slots.value.map((item) => item.slot);
    for (const line of maxMinutesWarning(flags)) deps.prompter.say(line);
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
      noDecision: config.decide.excludedModels,
      decideQuorum: { name: config.decide.quorum, topModels: vendors.topModels },
    })) {
      deps.prompter.say(line);
    }
    const moved = await ctx.use(moveAndInstall(moveInputOf(deps, start, repository)));
    if (moved.newCode) {
      deps.prompter.say(NEWER_CODE_LINE);
      return { kind: 'done', code: 75 };
    }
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
        leftOut: leftOutOf(report, answer),
        jobs,
        ...restartOf(deps),
        ...branchPart(defaultBranch),
      },
      harnesses,
      reload: reloadPortOf({
        flags,
        cwd: deps.cwd,
        mainClone,
        login,
        report,
        prices: deps.prices,
        harnesses,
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
    return ctx.use(contributeParsed(parsed.value, deps));
  });
}
export function contributeParsed(
  flags: Flags,
  deps: ContributeDeps,
): Op<ContributeEnd, ContributeError> {
  return op<{ errors: ContributeError }>('contribute-parsed')(async (ctx) => {
    if (flags.help) {
      deps.prompter.say(USAGE);
      return DONE;
    }
    const early = await ctx.use(earlyRun(flags, deps));
    if (early !== undefined) return early;
    const config = await ctx.use(readConfig(flags, deps));
    const factories = startFactories(config, deps, flags.dryRun);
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
          message: runningLine(homeOf(deps.env, deps.userHome), lock.pid),
          pid: lock.pid,
        }),
      );
    }
    if (deps.restart === 0) await ctx.use(deps.files.stop.remove());
    return ctx.use(
      startPlan({ flags, config, mainClone, command, double, factories: factories.value }, deps),
    );
  });
}
