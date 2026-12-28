import { writeSync } from 'node:fs';
import { availableParallelism, cpus, homedir, hostname, loadavg, totalmem } from 'node:os';
import path from 'node:path';
import process, { argv, cwd, env, stderr, stdin, stdout } from 'node:process';
import { mapError, orElse } from '@better-effect/core';
import {
  causeOf,
  DEFAULT_CLOCK,
  op,
  panic,
  runMain,
  settle,
  settleSync,
} from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { otelEntry, telemetryReader } from '@better-effect/tools-otel-report';
import { stepsOf } from '@better-effect/zf-director';
import { programFoundOf } from '@better-effect/zf-gates';
import { gitProgramOf } from '@better-effect/zf-git';
import {
  attemptLedger,
  callRecorder,
  endLiveExecGroups,
  execOf,
  FORCE_END_MS,
  detachedJobs,
  directorFiles,
  guardedConsole,
  FORCE_AFTER,
  ignoreHangups,
  listenCrashes,
  ghCallKind,
  gitCallKind,
  liveExecGroups,
  loopProbe,
  fileLanes,
  LANE_STALE_MS,
  cpuTimesOf,
  toolingOf,
  loadGate,
  listenSignals,
  watchFile,
  WAKE_SIGNAL,
  startOfPid,
  terminalPrompter,
} from '@better-effect/zf-host-node';
import {
  EXIT,
  gitExtrasOf,
  HANDOVER_VARIABLE,
  HEAVY_LANES_FOLDER,
  HOME_FILES,
  homeOf,
  MINUTE_MS,
} from '@better-effect/zf-model';
import { DEFAULT_SESSION_HOST, HARNESSES, JOBS } from '@better-effect/zf-registry';
import { slotsOf } from '@better-effect/zf-sessions';
import { DEFAULT_PRICES, readPrices } from '@better-effect/zf-pricing';
import { makeLog } from '@better-effect/zf-state';
import {
  ghLogin,
  pickBoardSource,
  ghCounter,
  ghKindOf,
  httpCallOf,
  httpExec,
  trackerPort,
} from '@better-effect/zf-tracker-github';
import type { BoardInput } from '@better-effect/zf-tracker-github';
import { noteAppOff } from './app-off.ts';
import { programLookup } from './cli-harnesses.ts';
import { endMoveOf, installClone, moveAfterDrain, RESUME_INSTALL_MS } from './main-install.ts';
import { contribute } from './cli.ts';
import { readDefaultBranch } from './default-branch.ts';
import type { ContributeDeps, ContributeEnd } from './cli-types.ts';
import { claimRefsWiring } from './claim-refs-wiring.ts';
import type { ClaimRefsParts } from './claim-refs-wiring.ts';
import { runPlan, traceSwitch } from './contribute-run.ts';
import { claimsLive } from './live-claims.ts';
import { finishLines } from './main-finish.ts';
import { loadCheck, noteEnd, noteFailure } from './start-failure.ts';
import type { FailureEvent } from './start-failure.ts';
import { reportLines } from './report-run.ts';
import { SPAN_OUT } from './report-spans.ts';
import { restartOf } from './restart-kit.ts';
import { supervisorEntry } from './supervisor-entry.ts';
import { roleOf } from './supervisor.ts';
import { baseRefOf, healer, newHealState } from './supervisor-heal.ts';
import type { HealState } from './supervisor-heal.ts';
import { handoverOf, renewer, orphanWatch, settingsOf, ownEnv } from './supervisor-renew.ts';
import type { Handover, OrphanWatch } from './supervisor-renew.ts';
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

function freeMemory(): number {
  return process.availableMemory() / totalmem();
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

function ownEntry(): readonly string[] {
  return [process.execPath, ...process.execArgv, ...argv.slice(1, 2)];
}

function entryOf(orphan: OrphanWatch): Op<number, ContributeExit> {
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
    try {
      const asked = async (): Promise<ContributeEnd> => {
        try {
          return await ctx.use(mapError(contribute(argv.slice(2), deps), toExit));
        } finally {
          prompter.close();
        }
      };
      const end = await asked();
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
        end.plan.config.stateFile?.offLoop,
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
      noteAppOff(login.appOff(), { show, log });
      const jobs = detachedJobs({
        base,
        denied: phase.value.denied,
        plain: exec,
        headOf: (folder) => git(end.plan.mainClone, end.plan.repository).head(folder),
        home,
        traceParent: traces.parent,
      });
      const { config, defaultBranch, repository: planned } = end.plan;
      const tooling = toolingOf({
        config: config.toolStarts,
        exec,
        jobs,
        base,
        denied: phase.value.denied,
      });
      const claimRefs = claimRefsWiring({
        claims: config.claims,
        github: config.github,
        repository: planned,
        git: git(end.plan.mainClone, planned, gitExtrasOf(config, defaultBranch)),
        log,
      });
      const startedAt = DEFAULT_CLOCK.now();
      const machineBusy = loadGate({
        load: () => loadavg()[0] ?? 0,
        cores: availableParallelism(),
        perCore: end.plan.config.heavyQueue.machineLoadPerCore,
        clock: DEFAULT_CLOCK,
      });
      try {
        const ended = await ctx.use(
          mapError(
            runPlan(
              end,
              {
                clock: DEFAULT_CLOCK,
                exec: tooling.exec,
                files: loopFiles,
                signals,
                watchFile,
                log,
                host: {
                  pid: process.pid,
                  hostName: hostname(),
                  userHome: homedir(),
                  load: coreLoad,
                  cores: availableParallelism(),
                  freeMemory,
                  cpuTimes: () => cpuTimesOf(cpus()),
                },
                env: base,
                harnesses: end.harnesses,
                jobPlugins: JOBS,
                reload: end.reload,
                steps: stepsOf,
                tools: { otel, worker: workerEntry((specifier) => import.meta.resolve(specifier)) },
                jobs: tooling.jobs,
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
                  telemetryReader({
                    ...scope,
                    exec,
                    entry: otel,
                    clock: () => DEFAULT_CLOCK.now(),
                  }),
                core,
                tracker: withLogin(
                  trackerOver(() => claimRefs.tracker),
                  end.plan.login,
                ),
                git,
                board: withLogin(
                  (repository, trustedLogins, reader?: BoardInput['tracker']) =>
                    pickBoardSource(
                      boardInputOf(
                        base,
                        repository,
                        trustedLogins,
                        login,
                        end.plan.config.tracker,
                        reader,
                      ),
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
                  env: base,
                }),
                probe: loopProbe(),
                calls,
                children: liveExecGroups,
              },
              { traces },
            ),
            toExit,
          ),
        );
        noteEnd((event, detail) => {
          log.event({ event, detail });
        }, ended);
        orphan.note({
          ...ended,
          livedMs: DEFAULT_CLOCK.now() - startedAt,
          start: end.plan.config.start,
        });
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
        tooling.close();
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

function supervisorHeal(
  state: HealState,
  onBad: (sha: string | undefined) => void,
): ReturnType<typeof healer> {
  const exec = execOf(env);
  return healer({
    open: healOpenOf({ exec, env, cwd: cwd() }),
    install: (mainClone) => installClone(exec, mainClone, RESUME_INSTALL_MS),
    state,
    onBad,
    baseRef: baseRefOf(argv.slice(2)),
    event: noteEvent,
    say: REPORT_LOG.warn,
  });
}

function supervisorOf(
  handover: Handover | undefined,
  launched: boolean,
): Op<number, ContributeExit> {
  const heal = handover?.heal ?? newHealState();
  const bad: { sha: string | undefined } = { sha: undefined };
  const settings = settingsOf({ args: argv.slice(2), read: OWN_FILES.readText });
  const exec = execOf(env);
  const parent = process.ppid;
  const home = homeOf(env, homedir());
  return supervisorEntry({
    args: argv.slice(2),
    env: ownEnv(env),
    target: process,
    clock: DEFAULT_CLOCK,
    beforeStart: supervisorHeal(heal, (sha) => {
      bad.sha = sha;
    }),
    badCommit: () => bad.sha,
    event: noteEvent,
    afterEnd: loadCheck({ exec, entry: ownEntry(), event: noteEvent }),
    claimsLive: claimsLive({ state: OWN_FILES.state, now: DEFAULT_CLOCK.now }),
    say: REPORT_LOG.warn,
    ...(handover === undefined ? {} : { from: handover }),
    renew: renewer({
      env,
      entry: ownEntry(),
      exec,
      settings,
      heal,
      event: noteEvent,
      file: {
        read: () => OWN_FILES.runs.read(home, HOME_FILES.handover),
        write: (text) => OWN_FILES.runs.write(home, HOME_FILES.handover, text),
      },
      launched: () => launched && process.ppid === parent,
    }),
    stableMs: () =>
      op('supervisor-stable')(
        async (ctx) => (await ctx.use(settings())).healthyMinutes * MINUTE_MS,
      ),
  });
}

function childOf(): Op<number, ContributeExit> {
  return op<{ errors: ContributeExit }>('contribute-child')(async (ctx) => {
    const orphan = orphanWatch(() => process.ppid);
    const done = await ctx.use(settle(entryOf(orphan)));
    const last = orphan.end();
    if (last !== undefined) {
      const restart = restartOf(env) + 1;
      noteEvent('runner-becomes-supervisor', { restart, code: last.code });
      return ctx.use(supervisorOf({ restart, last, heal: newHealState() }, false));
    }
    if (done.kind === 'ok') return done.value;
    return done.kind === 'failure' ? ctx.fail(done.error) : panic(causeOf(done));
  });
}

if (roleOf(env, argv.slice(2)) === 'supervisor') {
  const handover = handoverOf(env);
  Reflect.deleteProperty(env, HANDOVER_VARIABLE);
  runMain(supervisorOf(handover, handover !== undefined), mainOptions());
} else {
  const child = roleOf(env, argv.slice(2)) === 'child';
  listenCrashes(process, noteEvent);
  if (child) ignoreHangups(process);
  runMain(child ? childOf() : entryOf(orphanWatch(() => process.ppid)), mainOptions(child));
}
