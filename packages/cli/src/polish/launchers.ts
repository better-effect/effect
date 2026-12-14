import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import { panic } from '@better-effect/core';
import { createHash } from 'node:crypto';
import { PolishLaunchError } from '../polish.ts';
import type { HarnessName, PolishHarness, PolishRequest } from '../polish.ts';
import type { Ports } from '../ports.ts';

export const HARNESS_ORDER: readonly HarnessName[] = Object.freeze([
  'claude-code',
  'codex',
  'cursor',
  'gemini',
]);

export const HARNESS_PROGRAM: Readonly<Record<HarnessName, string>> = Object.freeze({
  'claude-code': 'claude',
  codex: 'codex',
  cursor: 'cursor-agent',
  gemini: 'gemini',
});

export type DetectEnv = Readonly<Record<string, string | undefined>>;

export interface HarnessChoice {
  readonly harness?: PolishHarness;
  readonly report?: string;
}

const PROMPT_FILE = 'built-in:polish-prompt-v1';

const PROMPT_HEAD =
  'You are fixing findings reported by `better-effect check` in this repository. ' +
  'Fix as many of the findings below as you can, editing source files only. ' +
  'Rules: never weaken, skip, rename or delete a test or an assertion, never loosen a matcher, ' +
  'and never edit anything under the be-migration report folder.';

function promptOf(request: PolishRequest): string {
  return `${PROMPT_HEAD}\n\nRound ${String(request.round)}. Findings:\n${request.batch}`;
}

const promptHashOf = (): string => createHash('sha256').update(PROMPT_HEAD).digest('hex');

const HEADLESS: Readonly<Record<HarnessName, (prompt: string) => readonly string[]>> =
  Object.freeze({
    'claude-code': (prompt) => ['-p', '--permission-mode', 'acceptEdits', prompt],
    codex: (prompt) => ['exec', '--full-auto', prompt],
    cursor: (prompt) => ['-p', '--force', prompt],
    gemini: (prompt) => ['-p', '--approval-mode', 'auto_edit', prompt],
  });

export function launcherFor(name: HarnessName, ports: Ports): PolishHarness {
  const program = HARNESS_PROGRAM[name];
  const run = async (args: readonly string[], cwd: string): Promise<string> => {
    const result = await ports.exec.run(program, args, cwd);
    return result.code === 0
      ? result.stdout
      : panic(
          new PolishLaunchError({
            program,
            status: result.code,
            message: `${program} exited with code ${String(result.code)}: ${result.stderr}`,
          }),
        );
  };
  return {
    name,
    promptFile: PROMPT_FILE,
    promptHash: promptHashOf(),
    version: async () => (await run(['--version'], '.')).trim(),
    fix: async (request) => {
      await run(HEADLESS[name](promptOf(request)), request.repo);
    },
  };
}

export const detectHarness: (ports: Ports, env: DetectEnv) => Op<HarnessName | undefined> =
  notImplemented;

export const resolveHarness: (
  choice: 'off' | 'auto' | HarnessName,
  ports: Ports,
  env: DetectEnv,
) => Op<HarnessChoice> = notImplemented;
