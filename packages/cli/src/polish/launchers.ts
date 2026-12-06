// Polish launchers: headless runs of the user's AI program behind the PolishHarness port.
import { createHash } from 'node:crypto';
import { delimiter, join } from 'node:path';
import type { HarnessName, PolishHarness, PolishRequest } from '../polish.ts';
import type { Ports } from '../ports.ts';

/** The order `auto` tries programs in. */
export const HARNESS_ORDER: readonly HarnessName[] = Object.freeze([
  'claude-code',
  'codex',
  'cursor',
  'gemini',
]);

/** The program each harness is started as. */
export const HARNESS_PROGRAM: Readonly<Record<HarnessName, string>> = Object.freeze({
  'claude-code': 'claude',
  codex: 'codex',
  cursor: 'cursor-agent',
  gemini: 'gemini',
});

/** The part of the process environment detection reads. */
export type DetectEnv = Readonly<Record<string, string | undefined>>;

/** A resolved harness choice: a launcher, or none with the reason as one report line. */
export interface HarnessChoice {
  readonly harness?: PolishHarness;
  readonly report?: string;
}

/** Name of the built-in prompt; it is text in this file, not a file on disk. */
const PROMPT_FILE = 'built-in:polish-prompt-v1';

function promptHead(): string {
  return [
    'You are fixing findings reported by `better-effect check` in this repository.',
    'Fix as many of the findings below as you can, editing source files only.',
    'Rules: never weaken, skip, rename or delete a test or an assertion, never loosen a matcher,',
    'and never edit anything under the be-migration report folder.',
  ].join(' ');
}

/** The prompt of one round: fixed rules, the round number and the batch. */
function promptOf(request: PolishRequest): string {
  return `${promptHead()}\n\nRound ${String(request.round)}. Findings:\n${request.batch}`;
}

function promptHash(): string {
  return createHash('sha256').update(promptHead()).digest('hex');
}

/**
 * Arguments that run one prompt headless with file edits allowed.
 * Flags follow the public docs of each tool and are not verified against an installed version (T-1154 follow-up).
 */
const HEADLESS: Readonly<Record<HarnessName, (prompt: string) => readonly string[]>> =
  Object.freeze({
    'claude-code': (prompt) => ['-p', '--permission-mode', 'acceptEdits', prompt],
    codex: (prompt) => ['exec', '--full-auto', prompt],
    cursor: (prompt) => ['-p', '--force', prompt],
    gemini: (prompt) => ['-p', '--approval-mode', 'auto_edit', prompt],
  });

/** Builds the launcher of one harness; every process goes through the exec port. */
export function launcherFor(name: HarnessName, ports: Ports): PolishHarness {
  const program = HARNESS_PROGRAM[name];
  const run = async (args: readonly string[], cwd: string): Promise<string> => {
    const result = await ports.exec.run(program, args, cwd);
    if (result.code !== 0) {
      throw new Error(`${program} exited with code ${String(result.code)}: ${result.stderr}`);
    }
    return result.stdout;
  };
  return {
    name,
    promptFile: PROMPT_FILE,
    promptHash: promptHash(),
    version: async () => (await run(['--version'], '.')).trim(),
    fix: async (request) => {
      await run(HEADLESS[name](promptOf(request)), request.repo);
    },
  };
}

async function isInstalled(ports: Ports, env: DetectEnv, name: HarnessName): Promise<boolean> {
  const folders = (env['PATH'] ?? '').split(delimiter).filter((folder) => folder !== '');
  for (const folder of folders) {
    if (await ports.fs.exists(join(folder, HARNESS_PROGRAM[name]))) return true;
  }
  return false;
}

/** The first installed program of `HARNESS_ORDER`, found in the PATH folders through the file port. */
export async function detectHarness(
  ports: Ports,
  env: DetectEnv,
): Promise<HarnessName | undefined> {
  for (const name of HARNESS_ORDER) {
    if (await isInstalled(ports, env, name)) return name;
  }
  return undefined;
}

/** Turns `off`, `auto` or a harness name into a launcher, or into none plus a report line. */
export async function resolveHarness(
  choice: 'off' | 'auto' | HarnessName,
  ports: Ports,
  env: DetectEnv,
): Promise<HarnessChoice> {
  if (choice === 'off') return {};
  if (choice === 'auto') {
    const found = await detectHarness(ports, env);
    return found === undefined
      ? { report: 'No AI harness found in PATH; the polish loop is off.' }
      : { harness: launcherFor(found, ports) };
  }
  return (await isInstalled(ports, env, choice))
    ? { harness: launcherFor(choice, ports) }
    : {
        report: `AI harness ${choice} (${HARNESS_PROGRAM[choice]}) not found in PATH; the polish loop is off.`,
      };
}
