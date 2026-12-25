import { writeSync } from 'node:fs';
import { availableParallelism, homedir, hostname, loadavg } from 'node:os';
import path from 'node:path';
import process, { argv, cwd, env, stderr, stdin, stdout } from 'node:process';
import { mapError, orElse } from '@better-effect/core';
import { causeOf, DEFAULT_CLOCK, op, panic, runMain, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { otelEntry, telemetryReader } from '@better-effect/tools-otel-report';
import { stepsOf } from '@better-effect/zf-director';
import { programFoundOf } from '@better-effect/zf-gates';
import { gitProgramOf } from '@better-effect/zf-git';
import {
  attemptLedger,
  endLiveExecGroups,
  execOf,
  FORCE_END_MS,
  detachedJobs,
  directorFiles,
  guardedConsole,
  FORCE_AFTER,
  ignoreHangups,
  listenCrashes,
  fileLanes,
  LANE_STALE_MS,
  loadGate,
  listenSignals,
  watchFile,
  WAKE_SIGNAL,
  startOfPid,
  terminalPrompter,
} from '@better-effect/zf-host-node';
import { EXIT, gitExtrasOf, HEAVY_LANES_FOLDER, homeOf } from '@better-effect/zf-model';
import { DEFAULT_SESSION_HOST, HARNESSES } from '@better-effect/zf-registry';
import { slotsOf } from '@better-effect/zf-sessions';
import { DEFAULT_PRICES, readPrices } from '@better-effect/zf-pricing';
import { makeLog } from '@better-effect/zf-state';
import {
  ghLogin,
  pickBoardSource,
  ghCounter,
  httpCallOf,
  httpExec,
  trackerPort,
} from '@better-effect/zf-tracker-github';
import type { BoardInput } from '@better-effect/zf-tracker-github';
import { programLookup } from './cli-harnesses.ts';
import { endMoveOf, installClone, moveAfterDrain, RESUME_INSTALL_MS } from './main-install.ts';
import { contribute } from './cli.ts';
import { readDefaultBranch } from './default-branch.ts';
import type { ContributeDeps, ContributeEnd } from './cli.ts';
import { claimRefsWiring } from './claim-refs-wiring.ts';
import type { ClaimRefsParts } from './claim-refs-wiring.ts';
import { runPlan } from './contribute-run.ts';
import { claimsLive } from './live-claims.ts';
import { finishLines } from './main-finish.ts';
import { loadCheck, noteEnd, noteFailure } from './start-failure.ts';
import type { FailureEvent } from './start-failure.ts';
import { reportLines } from './report-run.ts';
import { restartOf } from './restart-kit.ts';
import { supervisorEntry } from './supervisor-entry.ts';
import { roleOf } from './supervisor.ts';
import { baseRefOf, healer } from './supervisor-heal.ts';
import { healOpenOf } from './supervisor-heal-open.ts';
import {
  appPartOf,
  boardInputOf,
  ContributeExit,
  dailyChecksFor,
  gitMakerOf,
  mainCloneIn,
  hostInputOf,
  NO_SCRATCH,
  phaseOne,
  reportOf,
  retentionOf,
  toExit,
  withLogin,
  trackerInputOf,
} from './main-wiring.ts';

const WORKER_PACKAGE = '@better-effect/tools-worker-report';

function workerEntry(resolve: (specifier: string) => string): string {
  return decodeURIComponent(new URL('./main.ts', resolve(WORKER_PACKAGE)).pathname);
}

function coreLoad(): number {
  return (loadavg()[0] ?? 0) / availableParallelism();
}

function isAlive(pid: number): boolean {
  return settleSync(() => process.kill(pid, 0)).kind === 'ok';
}

function forceEnd(): void {
  settleSync(() => endLiveExecGroups(FORCE_END_MS));
  settleSync(() =>
    writeSync(
      2,
      'contribute: the fourth signal ends the runner now. Claims stay live until their lease ends.\n',
    ),
  );
  settleSync(() => process.kill(process.pid, 'SIGKILL'));
}

function endCommands(): void {
  settleSync(() => endLiveExecGroups(FORCE_END_MS));
}

const CONSOLE = Object.freeze(guardedConsole({ stdout, stderr }));

function entryOf(): Op<number, ContributeExit> {
  return op<{ errors: ContributeExit }>('contribute-entry')(async (ctx) => {
    const base = env;
    const phase = phaseOne({ factories: HARNESSES, base, buildExec: execOf });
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
    const trackerExec = httpExec(ghExec, {
      call: httpCallOf(),
      token: login.token,
      enabled: login.inProcess,
      rotates: login.rotates,
    });
    const userExec = counter.wrapUser(login.asUser(exec));
    const home = homeOf(base, homedir());
    const nothing = op('nothing')(async () => Promise.resolve(undefined));
    const mainClone = await ctx.use(
      orElse(mainCloneIn({ exec, env: base })(cwd()), () =>
        op('in-cwd')(async () => Promise.resolve(cwd())),
      ),
    );
    const filesFor = (
      scratchFolder: string,
      commonDir: string,
      retention?: Parameters<typeof retentionOf>[0],
    ): ReturnType<typeof directorFiles> =>
      directorFiles({
        home,
        commonDir,
        scratchFolder,
        pid: process.pid,
        isAlive,
        startOf: startOfPid,
        ...(retention === undefined ? {} : retentionOf(retention)),
      });
    const files = filesFor(NO_SCRATCH, path.join(mainClone, '.git'));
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
      tracker,
      useLogin: login.use,
      checkApp: login.checkApp,
      gatePrograms: programFoundOf(base['PATH'], (file) => files.exists(file)),
      prices,
      defaultBranch: (repository) => readDefaultBranch(ghExec, repository),
      slotsOf,
    };
    try {
      const end: ContributeEnd = await ctx
        .use(mapError(contribute(argv.slice(2), deps), toExit))
        .finally(prompter.close);
      if (end.kind === 'done') {
        return end.code === 0 ? 0 : ctx.fail(new ContributeExit({ code: end.code, line: '' }));
      }
      const signals = listenSignals(process, {
        onQuiet: (name) => {
          CONSOLE.quiet(name);
        },
        onIgnored: (name) => {
          log.event({ event: 'sighup-ignored', detail: { signal: name } });
        },
        force: { after: FORCE_AFTER, run: forceEnd },
      });
      const otel = otelEntry((specifier) => import.meta.resolve(specifier));
      const loopFiles = filesFor(
        end.plan.config.scratchFolder,
        path.join(end.plan.mainClone, '.git'),
        end.plan.config.retention,
      );
      const log = makeLog({
        append: loopFiles.appendEvent,
        clock: DEFAULT_CLOCK,
        out: CONSOLE.out,
        err: CONSOLE.err,
        quiet: CONSOLE.isQuiet,
      });
      const show = (stream: 'out' | 'err', lines: readonly string[]): void => {
        for (const text of lines) {
          if (CONSOLE.isQuiet()) log.event({ event: 'console', detail: { stream, text } });
          else if (stream === 'out') CONSOLE.out(text);
          else CONSOLE.err(text);
        }
      };
      const jobs = detachedJobs({
        base,
        denied: phase.value.denied,
        plain: exec,
        headOf: (folder) => git(end.plan.mainClone, end.plan.repository).head(folder),
        home,
      });
      const { config, defaultBranch, repository: planned } = end.plan;
      const claimRefs = claimRefsWiring({
        claims: config.claims,
        repository: planned,
        git: git(end.plan.mainClone, planned, gitExtrasOf(config, defaultBranch)),
        log,
      });
      const startedAt = DEFAULT_CLOCK.now();
      const machineBusy = loadGate({
        load: () => loadavg()[0] ?? 0,
        cores: availableParallelism(),
        clock: DEFAULT_CLOCK,
      });
      try {
        const ended = await ctx.use(
          mapError(
            runPlan(end, {
              clock: DEFAULT_CLOCK,
              exec,
              files: loopFiles,
              signals,
              watchFile,
              log,
              host: { pid: process.pid, hostName: hostname(), userHome: homedir(), load: coreLoad },
              env: base,
              harnesses: end.harnesses,
              reload: end.reload,
              steps: stepsOf,
              tools: { otel, worker: workerEntry((specifier) => import.meta.resolve(specifier)) },
              jobs,
              attempts: attemptLedger,
              lanes: (width, group) =>
                fileLanes({
                  folder: path.join(homedir(), HEAVY_LANES_FOLDER),
                  width,
                  group,
                  pid: process.pid,
                  isAlive,
                  startOf: startOfPid,
                  clock: DEFAULT_CLOCK,
                  staleMs: LANE_STALE_MS,
                  busy: machineBusy,
                }),
              telemetry: (scope) =>
                telemetryReader({ ...scope, exec, entry: otel, clock: () => DEFAULT_CLOCK.now() }),
              core,
              tracker: withLogin(
                trackerOver(() => claimRefs.tracker),
                end.plan.login,
              ),
              git,
              board: withLogin(
                (repository, trustedLogins, reader?: BoardInput['tracker']) =>
                  pickBoardSource(
                    boardInputOf(base, repository, trustedLogins, login, reader),
                    claimRefs.board,
                  ),
                end.plan.login,
              ),
              token: login.token,
              programFound: programFoundOf(base['PATH'], (file) => loopFiles.exists(file)),
              ghCalls: counter.calls,
              ghTally: counter.tally,
              dailyChecks: dailyChecksFor({
                plan: end.plan,
                plugins: end.harnesses,
                prices,
                now: () => DEFAULT_CLOCK.now(),
                exec,
                tracker,
              }),
            }),
            toExit,
          ),
        );
        noteEnd((event, detail) => {
          log.event({ event, detail });
        }, ended);
        await ctx.use(log.flush());
        const summary = await ctx.use(
          finishLines({
            exit: ended.exit,
            moveTo: ended.moveTo,
            endCommands,
            move: moveAfterDrain({
              dryRun: false,
              installOnMove: end.plan.config.base.installOnMove,
              git: git(end.plan.mainClone, end.plan.repository),
              exec,
              mainClone: end.plan.mainClone,
              ...endMoveOf(ended.moveTo, end.plan.flags.baseRef),
              say: (line) => {
                show('out', [line]);
              },
            }),
            report: reportLines(
              { files: loopFiles, env: base, userHome: homedir(), now: () => DEFAULT_CLOCK.now() },
              {
                from: startedAt,
                root: path.join(end.plan.mainClone, '.git', end.plan.config.scratchFolder),
                short: true,
              },
            ),
            skipped: (reason) => {
              log.event({ event: 'summary-skipped', detail: { reason } });
            },
          }),
        );
        show('out', summary);
        show(ended.exit === 0 || ended.exit === EXIT.resume ? 'out' : 'err', ended.lines);
        await ctx.use(log.flush());
        if (ended.exit === EXIT.resume) endCommands();
        return ended.exit === 0 ? 0 : ctx.fail(new ContributeExit({ code: ended.exit, line: '' }));
      } finally {
        await ctx.use(jobs.close());
        signals.close();
      }
    } finally {
      await ctx.use(orElse(files.state.unlock(), () => nothing));
    }
  });
}

const OWN_FILES = Object.freeze(
  directorFiles({
    home: homeOf(env, homedir()),
    commonDir: path.join(cwd(), '.git'),
    scratchFolder: NO_SCRATCH,
    pid: process.pid,
    isAlive,
    startOf: startOfPid,
  }),
);

const REPORT_LOG = Object.freeze(
  makeLog({
    append: OWN_FILES.appendEvent,
    clock: DEFAULT_CLOCK,
    out: CONSOLE.out,
    err: CONSOLE.err,
    quiet: CONSOLE.isQuiet,
  }),
);

const noteEvent: FailureEvent = (event, detail) => {
  REPORT_LOG.event({ event, detail });
};

function mainOptions(child = false): {
  readonly exitCode: (failure: ContributeExit) => number;
  readonly report: ReturnType<typeof reportOf>;
  readonly signals: readonly [];
} {
  const print = reportOf(REPORT_LOG.warn);
  return {
    exitCode: (failure) => failure.code,
    report: (result) => {
      if (child) noteFailure(noteEvent, result);
      print(result);
    },
    signals: [],
  };
}

function supervisorHeal(onBad: (sha: string | undefined) => void): ReturnType<typeof healer> {
  const exec = execOf(env);
  return healer({
    open: healOpenOf({ exec, env, cwd: cwd() }),
    install: (mainClone) => installClone(exec, mainClone, RESUME_INSTALL_MS),
    onBad,
    baseRef: baseRefOf(argv.slice(2)),
    event: noteEvent,
    say: REPORT_LOG.warn,
  });
}

if (roleOf(env, argv.slice(2)) === 'supervisor') {
  const bad: { sha: string | undefined } = { sha: undefined };
  runMain(
    supervisorEntry({
      args: argv.slice(2),
      env,
      target: process,
      clock: DEFAULT_CLOCK,
      beforeStart: supervisorHeal((sha) => {
        bad.sha = sha;
      }),
      badCommit: () => bad.sha,
      event: noteEvent,
      afterEnd: loadCheck({
        exec: execOf(env),
        entry: [process.execPath, ...process.execArgv, ...argv.slice(1, 2)],
        event: noteEvent,
      }),
      claimsLive: claimsLive({ state: OWN_FILES.state, now: DEFAULT_CLOCK.now }),
      say: REPORT_LOG.warn,
    }),
    mainOptions(),
  );
} else {
  const child = roleOf(env, argv.slice(2)) === 'child';
  listenCrashes(process, noteEvent);
  if (child) ignoreHangups(process);
  runMain(entryOf(), mainOptions(child));
}
