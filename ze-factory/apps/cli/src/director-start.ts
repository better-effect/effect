import { homedir, hostname } from 'node:os';
import path from 'node:path';
import process, { cwd, env, stdin, stdout } from 'node:process';
import { mapError, orElse } from '@better-effect/core';
import { causeOf, DEFAULT_CLOCK, op, panic, settle, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { programFoundOf } from '@better-effect/zf-gates';
import { gitProgramOf } from '@better-effect/zf-git';
import {
  callRecorder,
  execOf,
  directorFiles,
  ghCallKind,
  gitCallKind,
  WAKE_SIGNAL,
  startOfPid,
  terminalPrompter,
} from '@better-effect/zf-host-node';
import { EXIT, homeOf } from '@better-effect/zf-model';
import { DEFAULT_SESSION_HOST, HARNESSES } from '@better-effect/zf-registry';
import { slotsOf } from '@better-effect/zf-sessions';
import { DEFAULT_PRICES, readPrices } from '@better-effect/zf-pricing';
import {
  ghLogin,
  ghCounter,
  ghKindOf,
  httpCallOf,
  httpExec,
  trackerPort,
} from '@better-effect/zf-tracker-github';
import { programLookup } from './cli-harnesses.ts';
import { readDefaultBranch } from './default-branch.ts';
import type { ContributeDeps, ContributeEnd } from './cli-types.ts';
import type { ClaimRefsParts } from './claim-refs-wiring.ts';
import { traceSwitch } from './contribute-run.ts';
import { SPAN_OUT } from './report-spans.ts';
import { restartOf } from './restart-kit.ts';
import type { OrphanWatch } from './supervisor-renew.ts';
import {
  appPartOf,
  hostInputOf,
  phaseOne,
  retentionOf,
  toExit,
  trackerInputOf,
} from './main-wiring.ts';
import { ContributeExit } from './exit-report.ts';
import { gitMakerOf, mainCloneIn } from './git-wiring.ts';
import { contributeParsed } from './cli.ts';
import type { Flags } from '@better-effect/zf-model';
import { isAlive, NO_SCRATCH } from './main-runtime.ts';
import type { MainRuntime } from './main-runtime.ts';
import { directorRun } from './director-run.ts';
import { releases } from './releases.ts';
import type { Releases } from './releases.ts';

export function directorStart(
  flags: Flags,
  runtime: MainRuntime,
  orphan?: OrphanWatch,
): Op<number, ContributeExit> {
  return op<{ errors: ContributeExit }>('director-start')(async (ctx) => {
    const release = releases(runtime.reportLog.warn);
    const cleanup = { clean: false };
    const execute = async () => {
      try {
        return await ctx.use(settle(start(flags, runtime, release)));
      } finally {
        cleanup.clean = await release.close();
      }
    };
    const result = await execute();
    if (result.kind === 'failure') return ctx.fail(result.error);
    if (result.kind !== 'ok') return panic(causeOf(result));
    if (!cleanup.clean)
      return ctx.fail(
        new ContributeExit({ code: EXIT.check, line: 'contribute: shutdown incomplete' }),
      );
    const end = result.value;
    if (end === undefined) return 0;
    if (!release.stopped()) orphan?.note(end);
    return end.exit === 0 ? 0 : ctx.fail(new ContributeExit({ code: end.exit, line: '' }));
  });
}
function start(
  flags: Flags,
  runtime: MainRuntime,
  release: Releases,
): Op<Parameters<OrphanWatch['note']>[0] | undefined, ContributeExit> {
  return op<{ errors: ContributeExit }>('contribute-entry')(async (ctx) => {
    const base = env;
    const calls = callRecorder(() => DEFAULT_CLOCK.now());
    const traces = traceSwitch();
    const phase = phaseOne({
      factories: HARNESSES,
      base,
      buildExec: (given, options) =>
        calls.wrap(execOf(given, { ...options, traceParent: traces.parent }), gitCallKind),
    });
    if (phase.kind === 'failure') return ctx.fail(phase.error);
    if (phase.kind !== 'ok') return panic(causeOf(phase));
    const { exec, plugins } = phase.value;
    const counter = ghCounter();
    const login = ghLogin({
      env: base,
      exec,
      forget: (name) => {
        Reflect.deleteProperty(env, name);
      },
      app: { call: httpCallOf(), home: homedir(), repositories: () => [mainClone, cwd()] },
    });
    const ghExec = login.wrap(exec);
    const ghKind = ghCallKind(ghKindOf);
    const trackerExec = calls.wrap(
      httpExec(ghExec, {
        call: httpCallOf(),
        token: login.token,
        enabled: login.inProcess,
        writes: login.writesInProcess,
        rotates: login.rotates,
      }),
      ghKind,
    );
    const userExec = counter.wrapUser(calls.wrap(login.asUser(exec), ghKind));
    const home = homeOf(base, homedir());

    const mainClone = await ctx.use(
      orElse(mainCloneIn({ exec, env: base })(cwd()), () =>
        op('in-cwd')(async () => Promise.resolve(cwd())),
      ),
    );
    const filesFor = (
      scratchFolder: string,
      commonDir: string,
      retention?: Parameters<typeof retentionOf>[0],
      offLoop = false,
    ): ReturnType<typeof directorFiles> =>
      directorFiles({
        home,
        commonDir,
        scratchFolder,
        pid: process.pid,
        isAlive,
        startOf: startOfPid,
        offLoop,
        ...(retention === undefined ? {} : retentionOf(retention)),
      });
    const files = filesFor(NO_SCRATCH, path.join(mainClone, '.git'));
    release.effect('unlock', () => files.state.unlock());
    const core: ContributeDeps['core'] = (command) =>
      DEFAULT_SESSION_HOST.connect(
        hostInputOf({ command, exec, harnessOf: programLookup(plugins) }, home),
      );
    const program = await ctx.use(gitProgramOf({ exec, env: base }));
    const git = gitMakerOf({ exec, env: base, program });
    const prices: ContributeDeps['prices'] = {
      file: DEFAULT_PRICES,
      read: () => readPrices(DEFAULT_PRICES),
    };
    const trackerOver =
      (refsOf: (repository: string) => ClaimRefsParts): ContributeDeps['tracker'] =>
      (repository, trustedLogins, budget) =>
        trackerPort({
          ...trackerInputOf(
            { home, exec: counter.wrap(trackerExec), ...refsOf(repository) },
            repository,
            trustedLogins,
            undefined,
            budget,
          ),
          ...appPartOf(login, userExec),
        });
    const tracker = trackerOver((repository) => ({
      remoteRefs: git(mainClone, repository).remoteRefs,
    }));
    const prompter = terminalPrompter({ input: stdin, output: stdout });
    const deps: ContributeDeps = {
      env: base,
      cwd: cwd(),
      host: hostname(),
      now: () => DEFAULT_CLOCK.now(),
      wake: (pid) => {
        settleSync(() => process.kill(pid, WAKE_SIGNAL));
      },
      restart: restartOf(base),
      exec,
      prompter,
      files,
      mainCloneOf: mainCloneIn({ exec, env: base }),
      userHome: homedir(),
      harnesses: HARNESSES,
      git,
      sessionHost: DEFAULT_SESSION_HOST,
      core,
      spans: SPAN_OUT,
      tracker,
      useLogin: login.use,
      checkApp: login.checkApp,
      gatePrograms: programFoundOf(base['PATH'], (file) => files.exists(file)),
      prices,
      defaultBranch: (repository) => readDefaultBranch(ghExec, repository),
      slotsOf,
    };
    const asked = async (): Promise<ContributeEnd> => {
      try {
        return await ctx.use(mapError(contributeParsed(flags, deps), toExit));
      } finally {
        prompter.close();
      }
    };
    const end = await asked();
    if (end.kind === 'done') {
      return end.code === 0
        ? undefined
        : ctx.fail(new ContributeExit({ code: end.code, line: '' }));
    }
    const loopFiles = filesFor(
      end.plan.config.scratchFolder,
      path.join(end.plan.mainClone, '.git'),
      end.plan.config.retention,
      end.plan.config.stateFile?.offLoop,
    );
    return ctx.use(
      directorRun({
        end,
        release,
        terminal: runtime.terminal,
        loopFiles,
        login,
        calls,
        traces,
        exec,
        git,
        counter,
        trackerOver,
        tracker,
        core,
        prices,
        home,
        denied: phase.value.denied,
      }),
    );
  });
}
