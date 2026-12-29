import { homedir } from 'node:os';
import path from 'node:path';
import process, { cwd, env, stderr, stdout } from 'node:process';
import { DEFAULT_CLOCK, settleSync } from '@better-effect/kernel';
import { directorFiles, guardedConsole, startOfPid } from '@better-effect/zf-host-node';
import { homeOf } from '@better-effect/zf-model';
import { makeLog } from '@better-effect/zf-state';
import { noteFailure } from './start-failure.ts';
import type { FailureEvent } from './start-failure.ts';
import type { ContributeExit } from './exit-report.ts';
import { reportOf } from './exit-report.ts';

export function isAlive(pid: number): boolean {
  return settleSync(() => process.kill(pid, 0)).kind === 'ok';
}

export const NO_SCRATCH = 'scratch';
interface Options {
  readonly exitCode: (failure: ContributeExit) => number;
  readonly report: ReturnType<typeof reportOf>;
  readonly signals: readonly [];
}
export interface MainRuntime {
  readonly terminal: ReturnType<typeof guardedConsole>;
  readonly ownFiles: ReturnType<typeof directorFiles>;
  readonly reportLog: ReturnType<typeof makeLog>;
  readonly noteEvent: FailureEvent;
  readonly mainOptions: (child?: boolean) => Options;
}
export function mainRuntime(): MainRuntime {
  const terminal = Object.freeze(guardedConsole({ stdout, stderr }));
  const ownFiles = Object.freeze(
    directorFiles({
      home: homeOf(env, homedir()),
      commonDir: path.join(cwd(), '.git'),
      scratchFolder: NO_SCRATCH,
      pid: process.pid,
      isAlive,
      startOf: startOfPid,
    }),
  );

  const reportLog: ReturnType<typeof makeLog> = Object.freeze(
    makeLog({
      append: ownFiles.appendEvent,
      clock: DEFAULT_CLOCK,
      out: terminal.out,
      err: terminal.err,
      quiet: terminal.isQuiet,
    }),
  );

  const noteEvent: FailureEvent = (event, detail) => {
    reportLog.event({ event, detail });
  };

  function mainOptions(child = false): Options {
    const print = reportOf(reportLog.warn);
    return {
      exitCode: (failure) => failure.code,
      report: (result) => {
        if (child) noteFailure(noteEvent, result);
        print(result);
      },
      signals: [],
    };
  }

  return { terminal, ownFiles, reportLog, noteEvent, mainOptions };
}
