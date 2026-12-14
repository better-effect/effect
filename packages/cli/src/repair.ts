import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import { attempt } from './airlocks/attempt.ts';

import type { ExecResult, Ports } from './ports.ts';

import type { ProjectInfo, TsDiagnostic } from './types.ts';

export const MAX_REPAIR_ROUNDS = 5;

export interface RepairResult {
  readonly rounds: number;
  readonly changedFiles: readonly string[];
  readonly remaining: readonly TsDiagnostic[];
  readonly unknownFailureSites: readonly { readonly file: string; readonly line: number }[];
  readonly exitCode: 0 | 3;
}

const DIAGNOSTIC: RegExp = Object.freeze(/^(.+)\((\d+),(\d+)\): error TS(\d+): (.*)$/);

export function parseTscOutput(text: string): readonly TsDiagnostic[] {
  const found: TsDiagnostic[] = [];
  let open = false;
  for (const line of text.split(/\r?\n/)) {
    const match = DIAGNOSTIC.exec(line);
    if (match !== null) {
      found.push({
        file: match[1] ?? '',
        line: Number(match[2]),
        column: Number(match[3]),
        code: Number(match[4]),
        message: match[5] ?? '',
      });
      open = true;
    } else if (open && /^\s+\S/.test(line)) {
      const last = found.at(-1);
      if (last !== undefined)
        found[found.length - 1] = { ...last, message: `${last.message}\n${line.trim()}` };
    } else {
      open = false;
    }
  }
  return found;
}

export async function tscCommand(
  cwd: string,
): Promise<{ readonly command: string; readonly args: readonly string[] }> {
  for (const root of [join(cwd, 'package.json'), import.meta.url]) {
    const entry = await attempt(() =>
      join(dirname(createRequire(root).resolve('typescript/package.json')), 'bin', 'tsc'),
    );
    if (entry.kind === 'ok') return { command: process.execPath, args: [entry.value] };
  }
  return { command: 'tsc', args: [] };
}

export async function runTsc(
  project: Pick<ProjectInfo, 'cwd' | 'tsconfig'>,
  ports: Pick<Ports, 'exec'>,
): Promise<{ readonly result: ExecResult; readonly diagnostics: readonly TsDiagnostic[] }> {
  const { command, args } = await tscCommand(project.cwd);
  const result = await ports.exec.run(
    command,
    [...args, '--noEmit', '--pretty', 'false', '-p', project.tsconfig],
    project.cwd,
  );
  return { result, diagnostics: parseTscOutput(`${result.stdout}\n${result.stderr}`) };
}

export const repairLoop: (
  project: ProjectInfo,
  ports: Ports,
  options?: { readonly maxRounds?: number },
) => Op<RepairResult> = notImplemented;
