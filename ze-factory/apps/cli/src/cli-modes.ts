import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { DRY_START_PROBLEM, homeOf, tried, UsageError } from '@better-effect/zf-model';
import type { CheckFailed, DirectorConfig, Flags, StateError } from '@better-effect/zf-model';
import { knowledgeOfPlan } from '@better-effect/zf-process-rules';
import { decodeConfig } from './cli-config.ts';
import { DONE } from './cli-types.ts';
import type { ContributeDeps, ContributeEnd } from './cli-types.ts';
import { cleanupMode } from './cleanup-mode.ts';
import { dryStart } from './dry-start.ts';
import { dryApp } from './dry-app.ts';
import { loginRun } from './profiles.ts';
import { reportLines, sinceOf } from './report-run.ts';
import { spansRun } from './report-spans.ts';
import { statusLines } from './summary.ts';

export const CONFIG_MISSING = '--config is missing: run pnpm contribute';
export function noDirectorLine(home: string): string {
  return `contribute: no agent-director runs with the home ${home}. Nothing to stop.`;
}

export function readConfig(
  flags: Flags,
  deps: Pick<ContributeDeps, 'cwd' | 'files' | 'useLogin'>,
): Op<DirectorConfig, UsageError | StateError> {
  return op<{ errors: UsageError | StateError }>('read-config')(async (ctx) => {
    if (flags.config === undefined) return ctx.fail(new UsageError({ message: CONFIG_MISSING }));
    const file = path.resolve(deps.cwd, flags.config);
    const text = await ctx.use(deps.files.readText(file));
    if (text === undefined) {
      return ctx.fail(new UsageError({ message: `the config file ${file} does not exist` }));
    }
    const config = decodeConfig(text);
    if (config.kind !== 'ok') return ctx.fail(config.error);
    deps.useLogin?.(config.value.github);
    return config.value;
  });
}

const ASKED = Object.freeze({
  drain: 'drain',
  resume: 'stop for a resume',
  now: 'stop now',
});

const REFUSED: ContributeEnd = Object.freeze({ kind: 'done', code: 1 });

export const DRY_START_OK = 'contribute: the code on disk can take the runs back';

export function dryStartLine(pid: number): string {
  return `contribute: the code on disk cannot take the runs back, so agent-director ${String(pid)} goes on and nothing was stopped:`;
}

function stopRun(flags: Flags, deps: ContributeDeps): Op<ContributeEnd, StateError> {
  return op<{ errors: StateError }>('stop-run')(async (ctx) => {
    const word = flags.stop ?? 'drain';
    const pid = await ctx.use(deps.files.state.holder());
    if (pid === undefined) {
      deps.prompter.say(noDirectorLine(homeOf(deps.env, deps.userHome)));
      return DONE;
    }
    if (word === 'resume') {
      const config = flags.config === undefined ? undefined : readConfig(flags, deps);
      const problems = await ctx.use(dryStart(deps, config));
      if (problems.length > 0) {
        deps.prompter.say(dryStartLine(pid));
        for (const problem of problems) deps.prompter.say(`  ${problem}`);
        return REFUSED;
      }
    }
    await ctx.use(deps.files.stop.write(`${word} flag\n`));
    deps.wake?.(pid);
    deps.prompter.say(`contribute: asked agent-director ${String(pid)} to ${ASKED[word]}.`);
    return DONE;
  });
}

function knowledgeProblems(flags: Flags, deps: ContributeDeps): Op<readonly string[]> {
  return op('dry-start-knowledge')(async (ctx) => {
    const config = await ctx.use(tried(readConfig(flags, deps)));
    if (!config.ok) return [];
    const plan = { mainClone: deps.cwd, config: config.value };
    const known = await ctx.use(tried(knowledgeOfPlan(deps.files, plan)));
    return known.ok ? [] : [known.error.message];
  });
}

function dryStartRun(flags: Flags, deps: ContributeDeps): Op<ContributeEnd> {
  return op('dry-start-run')(async (ctx) => {
    const problems = [
      ...(await ctx.use(dryStart(deps, readConfig(flags, deps)))),
      ...(await ctx.use(knowledgeProblems(flags, deps))),
      ...(await ctx.use(dryApp(deps, readConfig(flags, deps)))),
    ];
    if (problems.length === 0) {
      deps.prompter.say(DRY_START_OK);
      return DONE;
    }
    for (const problem of problems) deps.prompter.say(`${DRY_START_PROBLEM}${problem}`);
    return REFUSED;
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
    if (flags.otlp === true || flags.otlpFile !== undefined) {
      return ctx.use(spansRun(flags, deps));
    }
    const root = await ctx.use(scratchRoot(flags, deps));
    const lines = await ctx.use(
      reportLines(deps, {
        from: flags.fromAt ?? sinceOf(flags.sinceHours, deps.now()),
        ...(flags.toAt === undefined ? {} : { to: flags.toAt }),
        ...(flags.json === true ? { json: true } : {}),
        root,
        short: false,
      }),
    );
    for (const line of lines) deps.prompter.say(line);
    return DONE;
  });
}

export function earlyRun(
  flags: Flags,
  deps: ContributeDeps,
): Op<ContributeEnd | undefined, StateError | UsageError | CheckFailed> {
  return op<{ errors: StateError | UsageError | CheckFailed }>('early-run')(async (ctx) => {
    if (flags.login !== undefined) return ctx.use(loginRun(flags.login, deps));
    if (flags.report) return ctx.use(reportRun(flags, deps));
    if (flags.cleanup) return ctx.use(cleanupMode(flags, deps, readConfig(flags, deps)));
    if (flags.stop !== undefined) return ctx.use(stopRun(flags, deps));
    if (flags.dryStart === true) return ctx.use(dryStartRun(flags, deps));
    return flags.status ? ctx.use(statusRun(deps)) : undefined;
  });
}

function statusRun(deps: ContributeDeps): Op<ContributeEnd, StateError> {
  return op<{ errors: StateError }>('status-run')(async (ctx) => {
    const state = await ctx.use(deps.files.state.read());
    const holder = await ctx.use(deps.files.state.holder());
    if (state !== undefined && holder === undefined) {
      deps.prompter.say(
        `contribute: no agent-director runs with the home ${homeOf(deps.env, deps.userHome)}. The state below is from the start at ${state.startedAt}.`,
      );
    }
    for (const line of statusLines(state)) deps.prompter.say(line);
    return DONE;
  });
}
