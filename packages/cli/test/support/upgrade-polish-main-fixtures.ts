import { panic } from '@better-effect/core';
import { HARNESS_PROGRAM } from '../../src/polish/launchers.ts';
import type { Exec, ExecResult, Io, Ports } from '../../src/ports.ts';
import { makeProject, readFileText, realPorts } from './project.ts';

const PROGRAMS: readonly string[] = Object.freeze(Object.values(HARNESS_PROGRAM));
export const PATH_FOLDER = '/fake/bin';
export const HINT = 'Use claude-code, codex, cursor or gemini, or --polish alone to detect one.';
export const OFF_AUTO = 'No AI harness found in PATH; the polish loop is off.';
export const OFF_GEMINI = 'AI harness gemini (gemini) not found in PATH; the polish loop is off.';
export const NOTICE_CODEX = `better-effect upgrade: polish loop on: codex (codex) runs headless after the deterministic pass and may edit source files`;
export const BROKEN = 'broken stage';
const UPGRADE_USAGE =
  'Usage: better-effect upgrade [--only <glob>] [--no-bench] [--report-dir <dir>]';

export function unknownOption(flag: string): string {
  return `Unknown option: ${flag}. ${UPGRADE_USAGE}`;
}

const FILES: Readonly<Record<string, string>> = {
  'package.json': JSON.stringify({
    name: 'app',
    type: 'module',
    engines: { node: '>=20' },
  }),
  'pnpm-lock.yaml': 'lockfileVersion: 9\n',
  'src/index.ts': 'export const ready = 1;\n',
  'vite.config.ts': "export default { optimizeDeps: { exclude: ['effect'] } };\n",
  '.gitignore': 'node_modules/\nbe-migration/\n',
};

const GIT_STEPS: readonly (readonly string[])[] = Object.freeze([
  ['init', '-q'],
  ['config', 'user.name', 'fixture'],
  ['config', 'user.email', 'fixture@example.com'],
  ['config', 'commit.gpgsign', 'false'],
  ['config', 'user.gpgSign', 'false'],
  ['add', '--all'],
  ['commit', '-q', '-m', 'fixture'],
]);

type Event =
  | { readonly kind: 'err'; readonly text: string }
  | { readonly kind: 'call'; readonly text: string };

interface Rig {
  readonly io: Io;
  readonly events: readonly Event[];
}

const fakeTscExec: Exec = {
  run: async (program, args, cwd) =>
    args.includes('--noEmit')
      ? { code: 0, stdout: '', stderr: '' }
      : realPorts.exec.run(program, args, cwd),
};

export const fastPorts: Ports = { ...realPorts, exec: fakeTscExec };

export async function fixture(): Promise<string> {
  const dir = await makeProject(FILES);
  for (const args of GIT_STEPS) {
    const result = await realPorts.exec.run('git', args, dir);
    if (result.code !== 0) panic(new Error(`git ${args.join(' ')} failed: ${result.stderr}`));
  }
  return dir;
}

export function rig(
  dir: string,
  installed: readonly string[],
  options: {
    readonly env?: Readonly<Record<string, string | undefined>> | undefined;
    readonly answer?: (program: string) => ExecResult;
  } = {},
): Rig {
  const events: Event[] = [];
  const isHarness = (program: string): boolean => PROGRAMS.includes(program);
  const exec: Exec = {
    run: async (program, args, cwd) => {
      if (!isHarness(program) && args[0] === 'install') return { code: 0, stdout: '', stderr: '' };
      if (!isHarness(program)) return fastPorts.exec.run(program, args, cwd);
      events.push({ kind: 'call', text: `${program} ${args.join(' ')}` });
      return options.answer?.(program) ?? { code: 0, stdout: '1.0.0\n', stderr: '' };
    },
  };
  const io: Io = {
    ...realPorts,
    cwd: dir,
    ...(options.env === undefined ? {} : { env: options.env }),
    exec,
    fs: {
      ...realPorts.fs,
      exists: async (path) => (installed.includes(path) ? true : realPorts.fs.exists(path)),
    },
    out: () => undefined,
    err: (text) => {
      events.push({ kind: 'err', text: text.trimEnd() });
    },
  };
  return { io, events };
}

export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function recordOf(dir: string): Promise<Readonly<Record<string, unknown>>> {
  const parsed: unknown = JSON.parse(await readFileText(dir, 'be-migration/upgrade.json'));
  if (!isRecord(parsed)) panic(new Error('upgrade.json is not an object'));
  return parsed;
}

export function stringsOf(value: unknown): readonly string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

export async function polishMissing(dir: string): Promise<{ readonly stages: readonly string[] }> {
  const record = await recordOf(dir);
  return { stages: stringsOf(record['stages']) };
}
