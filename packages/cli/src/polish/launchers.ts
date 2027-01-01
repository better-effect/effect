import { op, panic, settle } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { createHash } from 'node:crypto';
import { delimiter, join } from 'node:path';
import type { HarnessName, PolishHarness, PolishRequest } from '../polish.ts';
import type { Ports } from '../ports.ts';
import { PolishLaunchError } from './errors.ts';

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

export function launcherFor(
  name: HarnessName,
  ports: Ports,
  argsOf: (prompt: string) => readonly string[] = HEADLESS[name],
): PolishHarness {
  const program = HARNESS_PROGRAM[name];
  const run = async (
    args: readonly string[],
    cwd: string,
    signal?: AbortSignal,
  ): Promise<string> => {
    const result = await (signal === undefined
      ? ports.exec.run(program, args, cwd)
      : ports.exec.run(program, args, cwd, { signal }));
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
      const { signal } = request;
      await run(argsOf(promptOf(request)), request.repo, signal);
    },
  };
}

const isInstalled = (ports: Ports, env: DetectEnv, name: HarnessName) =>
  op('isInstalled')(async (ctx): Promise<boolean> => {
    const folders = (env['PATH'] ?? '').split(delimiter).filter((folder) => folder !== '');
    for (const folder of folders) {
      const probed = await ctx.use(
        settle(
          op('probeProgram')(async () => ports.fs.exists(join(folder, HARNESS_PROGRAM[name]))),
        ),
      );
      if (probed.kind === 'aborted') return panic(probed.reason);
      if (probed.kind === 'ok' && probed.value) return true;
    }
    return false;
  });

export const detectHarness = (ports: Ports, env: DetectEnv): Op<HarnessName | undefined> =>
  op('detectHarness')(async (ctx): Promise<HarnessName | undefined> => {
    for (const name of HARNESS_ORDER) {
      if (await ctx.use(isInstalled(ports, env, name))) return name;
    }
    return undefined;
  });

export const resolveHarness = (
  choice: 'off' | 'auto' | HarnessName,
  ports: Ports,
  env: DetectEnv,
): Op<HarnessChoice> =>
  op('resolveHarness')(async (ctx): Promise<HarnessChoice> => {
    if (choice === 'off') return {};
    if (choice === 'auto') {
      const found = await ctx.use(detectHarness(ports, env));
      return found === undefined
        ? { report: 'No AI harness found in PATH; the polish loop is off.' }
        : { harness: launcherFor(found, ports) };
    }
    return (await ctx.use(isInstalled(ports, env, choice)))
      ? { harness: launcherFor(choice, ports) }
      : {
          report: `AI harness ${choice} (${HARNESS_PROGRAM[choice]}) not found in PATH; the polish loop is off.`,
        };
  });
