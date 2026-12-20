import { homedir, hostname } from 'node:os';
import path from 'node:path';
import process, { argv, cwd, env, stderr, stdin, stdout } from 'node:process';
import { mapError, orElse } from '@better-effect/core';
import { DEFAULT_CLOCK, NamedError, op, runMain, settleSync } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { execOf } from './airlocks/exec.ts';
import { ghCounter } from './gh-count.ts';
import { directorFiles } from './airlocks/files.ts';
import { gitPort, mainCloneOf } from './airlocks/git.ts';
import { corePort } from './airlocks/core.ts';
import { listenSignals } from './airlocks/signals.ts';
import { terminalPrompter } from './airlocks/terminal.ts';
import { trackerPort } from './airlocks/tracker.ts';
import { contribute } from './cli.ts';
import type { ContributeDeps, ContributeError, ContributeEnd } from './cli.ts';
import { exitCodeOf, failLine } from './errors.ts';
import { REGISTERED_IDS } from './harness/index.ts';
import { makeLog } from './log.ts';
import { HOME_FILES, homeOf } from './model.ts';
import type { Environment } from './model.ts';
import { runPlan } from './contribute-run.ts';
import { slotsOf } from './slots.ts';
import { otelEntry } from './telemetry.ts';
import { stepsOf } from './wiring.ts';

export const NO_SCRATCH = 'scratch';
const WORKER_PACKAGE = '@better-effect/tools-worker-report';

function workerEntry(resolve: (specifier: string) => string): string {
  return decodeURIComponent(new URL('./main.ts', resolve(WORKER_PACKAGE)).pathname);
}

class ContributeExit extends NamedError('ContributeExit')<{
  readonly code: number;
  readonly line: string;
}> {}

function lineOf(error: ContributeError): string {
  switch (error.name) {
    case 'Declined':
      return '';
    case 'CheckFailed':
      return failLine(error.message, error.fix);
    case 'UsageError':
    case 'DirectorRunning':
    case 'StateError':
      return failLine(error.message, '');
    default:
      return error satisfies never;
  }
}

function toExit(error: ContributeError): ContributeExit {
  return new ContributeExit({ code: exitCodeOf(error), line: lineOf(error) });
}

function claudeFolderOf(environment: Environment, user: string): string {
  const named = (environment['CLAUDE_CONFIG_DIR'] ?? '').trim();
  return named === '' ? path.join(user, '.claude') : named;
}

function isAlive(pid: number): boolean {
  return settleSync(() => process.kill(pid, 0)).kind === 'ok';
}

async function write(stream: NodeJS.WriteStream, text: string): Promise<void> {
  await new Promise<void>((resolve) => {
    stream.write(`${text}\n`, () => {
      resolve();
    });
  });
}

function report(result: Result<number, ContributeExit>): void {
  if (result.kind === 'failure' && result.error.line !== '') {
    stderr.write(`${result.error.line}\n`);
  } else if (result.kind === 'defect') {
    stderr.write(`contribute: fault: ${String(result.defect)}\n`);
  }
}

function entryOf(): Op<number, ContributeExit> {
  return op<{ errors: ContributeExit }>('contribute-entry')(async (ctx) => {
    const base: Environment = env;
    const exec = execOf(base);
    const counter = ghCounter();
    const home = homeOf(base, homedir());
    const nothing = op('nothing')(async () => Promise.resolve(undefined));
    const mainClone = await ctx.use(
      orElse(mainCloneOf({ cwd: cwd(), exec }), () =>
        op('in-cwd')(async () => Promise.resolve(cwd())),
      ),
    );
    const filesFor = (scratchFolder: string, commonDir: string): ReturnType<typeof directorFiles> =>
      directorFiles({ home, commonDir, scratchFolder, pid: process.pid, isAlive });
    const files = filesFor(NO_SCRATCH, path.join(mainClone, '.git'));
    const core: ContributeDeps['core'] = (command) =>
      corePort({
        command,
        exec,
        harnessOf: (program) => REGISTERED_IDS.find((id) => id === program),
      });
    const git: ContributeDeps['git'] = (clone) => gitPort({ mainClone: clone, exec });
    const tracker: ContributeDeps['tracker'] = (repository) =>
      trackerPort({
        repository,
        command: ['gh'],
        git: ['git'],
        mainClone,
        bodyFolder: path.join(home, HOME_FILES.bodies),
        exec: counter.wrap(exec),
      });
    const deps: ContributeDeps = {
      env: base,
      cwd: cwd(),
      host: hostname(),
      now: () => DEFAULT_CLOCK.now(),
      exec,
      prompter: terminalPrompter({ input: stdin, output: stdout }),
      files,
      mainCloneOf: (from) => mainCloneOf({ cwd: from, exec }),
      claudeSettings: () =>
        files.readText(path.join(claudeFolderOf(base, homedir()), 'settings.json')),
      git,
      core,
      tracker,
      slotsOf,
    };
    try {
      const end: ContributeEnd = await ctx.use(mapError(contribute(argv.slice(2), deps), toExit));
      if (end.kind === 'done') {
        return end.code === 0 ? 0 : ctx.fail(new ContributeExit({ code: end.code, line: '' }));
      }
      const signals = listenSignals();
      const loopFiles = filesFor(
        end.plan.config.scratchFolder,
        path.join(end.plan.mainClone, '.git'),
      );
      const log = makeLog({
        append: loopFiles.appendEvent,
        clock: DEFAULT_CLOCK,
        out: (line) => {
          stdout.write(`${line}\n`);
        },
        err: (line) => {
          stderr.write(`${line}\n`);
        },
      });
      try {
        const ended = await ctx.use(
          mapError(
            runPlan(end, {
              clock: DEFAULT_CLOCK,
              exec,
              files: loopFiles,
              signals,
              log,
              host: { pid: process.pid, hostName: hostname(), userHome: homedir() },
              env: base,
              harnesses: end.harnesses,
              steps: stepsOf,
              tools: {
                otel: otelEntry((specifier) => import.meta.resolve(specifier)),
                worker: workerEntry((specifier) => import.meta.resolve(specifier)),
              },
              core,
              tracker,
              git,
              ghCalls: counter.calls,
            }),
            toExit,
          ),
        );
        await ctx.use(log.flush());
        for (const line of ended.lines) await write(ended.exit === 0 ? stdout : stderr, line);
        return ended.exit === 0 ? 0 : ctx.fail(new ContributeExit({ code: ended.exit, line: '' }));
      } finally {
        signals.close();
      }
    } finally {
      await ctx.use(orElse(files.state.unlock(), () => nothing));
    }
  });
}

if (argv[1] === import.meta.filename) {
  runMain(entryOf(), { exitCode: (failure) => failure.code, report, signals: [] });
}
