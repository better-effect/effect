import { gitPort } from '@better-effect/zf-git';
import { offlineExec } from './offline-exec.ts';
import { writeSync } from 'node:fs';
import { availableParallelism, cpus, homedir, hostname, loadavg, totalmem } from 'node:os';
import path from 'node:path';
import process, { env } from 'node:process';
import { mapError } from '@better-effect/core';
import { DEFAULT_CLOCK, op, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { otelEntry, telemetryReader } from '@better-effect/tools-otel-report';
import { stepsOf } from '@better-effect/zf-director';
import { programFoundOf } from '@better-effect/zf-gates';
import type { callRecorder, directorFiles } from '@better-effect/zf-host-node';
import {
  attemptLedger,
  endLiveExecGroups,
  FORCE_END_MS,
  detachedJobs,
  FORCE_AFTER,
  liveExecGroups,
  loopProbe,
  fileLanes,
  LANE_STALE_MS,
  cpuTimesOf,
  toolingOf,
  loadGate,
  listenSignals,
  watchFile,
  startOfPid,
} from '@better-effect/zf-host-node';
import { EXIT, gitExtrasOf, HEAVY_LANES_FOLDER } from '@better-effect/zf-model';
import { makeLog } from '@better-effect/zf-state';
import { JOBS } from '@better-effect/zf-registry';
import { pickBoardSource } from '@better-effect/zf-tracker-github';
import type { BoardInput, ghLogin, ghCounter } from '@better-effect/zf-tracker-github';
import { noteAppOff } from './app-off.ts';
import { endMoveOf, moveAfterDrain } from './main-install.ts';
import type { ContributeDeps } from './cli-types.ts';
import { claimRefsWiring } from './claim-refs-wiring.ts';
import type { ClaimRefsParts } from './claim-refs-wiring.ts';
import { runPlan } from './contribute-run.ts';
import { finishLines } from './main-finish.ts';
import { noteEnd } from './start-failure.ts';
import { reportLines } from './report-run.ts';
import type { OrphanWatch } from './supervisor-renew.ts';
import { boardInputOf, dailyChecksFor, toExit, withLogin } from './main-wiring.ts';
import type { ContributeExit } from './exit-report.ts';
import type { DeniedVariables } from '@better-effect/zf-model';
import type { GoEnd, TraceSwitch } from './contribute-run.ts';
import { isAlive } from './main-runtime.ts';
import type { MainRuntime } from './main-runtime.ts';
import type { Releases } from './releases.ts';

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

interface RunInput extends Pick<ContributeDeps, 'core' | 'exec' | 'git' | 'tracker' | 'prices'> {
  readonly end: GoEnd;
  readonly release: Releases;
  readonly terminal: MainRuntime['terminal'];
  readonly loopFiles: ReturnType<typeof directorFiles>;
  readonly login: ReturnType<typeof ghLogin>;
  readonly calls: ReturnType<typeof callRecorder>;
  readonly traces: TraceSwitch;
  readonly counter: ReturnType<typeof ghCounter>;
  readonly trackerOver: (
    refsOf: (repository: string) => ClaimRefsParts,
  ) => ContributeDeps['tracker'];
  readonly home: string;
  readonly denied: DeniedVariables;
}
export function directorRun(
  input: RunInput,
): Op<Parameters<OrphanWatch['note']>[0], ContributeExit> {
  return op<{ errors: ContributeExit }>('director-run')(async (ctx) => {
    const {
      end,
      release,
      terminal,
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
      denied,
    } = input;
    const base = env;
    const log = makeLog({
      append: loopFiles.appendEvent,
      clock: DEFAULT_CLOCK,
      out: terminal.out,
      err: terminal.err,
      quiet: terminal.isQuiet,
    });
    const signals = listenSignals(process, {
      onQuiet: (name) => {
        terminal.quiet(name);
      },
      onIgnored: (name) => {
        log.event({ event: 'sighup-ignored', detail: { signal: name } });
      },
      force: { after: FORCE_AFTER, run: forceEnd },
    });
    release.signals(signals);
    const otel = otelEntry((specifier) => import.meta.resolve(specifier));
    const show = (stream: 'out' | 'err', lines: readonly string[]): void => {
      for (const text of lines) {
        if (terminal.isQuiet()) log.event({ event: 'console', detail: { stream, text } });
        else if (stream === 'out') terminal.out(text);
        else terminal.err(text);
      }
    };
    noteAppOff(login.appOff(), { show, log });
    const jobs = detachedJobs({
      base,
      denied,
      plain: exec,
      headOf: (folder) => git(end.plan.mainClone, end.plan.repository).head(folder),
      home,
      traceParent: traces.parent,
    });
    release.effect('detached jobs', () => jobs.close());
    const { config, defaultBranch, repository: planned } = end.plan;
    const tooling = toolingOf({
      config: config.toolStarts,
      exec,
      jobs,
      base,
      denied,
    });
    release.sync('tooling', tooling.close);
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
    const ended = await ctx.use(
      mapError(
        runPlan(
          end,
          {
            clock: DEFAULT_CLOCK,
            exec: tooling.exec,
            offlineExec: offlineExec(),
            archiveSnapshot: gitPort({ mainClone: end.plan.mainClone, exec: offlineExec() })
              .archiveSnapshot,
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
    const livedMs = DEFAULT_CLOCK.now() - startedAt;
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
    return { ...ended, livedMs, start: end.plan.config.start };
  });
}
