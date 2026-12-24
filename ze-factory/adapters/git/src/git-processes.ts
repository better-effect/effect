import { all } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { gitFailure, rawOf, trimmed } from './git-call.ts';
import { sharedOp } from './git-flight.ts';
import { processesOf } from './git-parse.ts';
import type { GitError } from '@better-effect/zf-model';
import type { Command } from '@better-effect/zf-model';
import type { Exec, ExecOutput, GitPort, ProcessEntry } from '@better-effect/zf-ports';

export interface ProcessesInput {
  readonly mainClone: string;
  readonly exec: Exec;
  readonly lsof?: Command;
  readonly ps?: Command;
}

function lsofFound(output: ExecOutput): boolean {
  return output.stdout.trim() !== '' || output.stderr.trim() === '';
}

export function processesInOf(input: ProcessesInput): GitPort['processesIn'] {
  const lister = rawOf(input.exec, input.lsof ?? ['lsof']);
  const reader = rawOf(input.exec, input.ps ?? ['ps']);
  const call = { args: ['-d', 'cwd'], cwd: input.mainClone };
  const listing = sharedOp('git-lsof-shared', () => lister(call));
  const argsOf = (entry: ProcessEntry): Op<ProcessEntry | undefined, GitError> =>
    op<{ errors: GitError }>('git-process-args')(async (ctx) => {
      const output = await ctx.use(
        reader({ args: ['-o', 'args=', '-p', String(entry.pid)], cwd: input.mainClone }),
      );
      const line = trimmed(output.stdout);
      if (output.code === 0 && line !== '') return { pid: entry.pid, command: line };
      return output.code === 1 && line === '' ? undefined : entry;
    });
  return (folder) =>
    op<{ errors: GitError }>('git-processes-in')(async (ctx) => {
      const output = await ctx.use(listing());
      const listed = output.code === 0 || (output.code === 1 && lsofFound(output));
      if (!listed) {
        return ctx.fail(gitFailure(call.args, output.stderr, `lsof exit ${String(output.code)}`));
      }
      const entries = processesOf(output.stdout, folder);
      if (entries.length === 0) return [];
      const lines = await ctx.use(all(entries.map(argsOf)));
      return lines.flatMap((line) => (line === undefined ? [] : [line]));
    });
}
