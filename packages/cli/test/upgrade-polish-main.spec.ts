import { panic } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { ExitCode } from '../src/exit-codes.ts';
import { main } from '../src/main.ts';
import { HARNESS_PROGRAM, launcherFor } from '../src/polish/launchers.ts';
import type { Exec, ExecResult, Io } from '../src/ports.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeOptions } from '../src/upgrade.ts';
import {
  cleanupProjects,
  makeProject,
  PIPELINE_TEST_TIMEOUT_MS,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const PROGRAMS: readonly string[] = Object.freeze(Object.values(HARNESS_PROGRAM));
const PATH_FOLDER = '/fake/bin';
const HINT = 'Use claude-code, codex, cursor or gemini, or --polish alone to detect one.';
const OFF_AUTO = 'No AI harness found in PATH; the polish loop is off.';
const OFF_GEMINI = 'AI harness gemini (gemini) not found in PATH; the polish loop is off.';
const NOTICE_CODEX = `better-effect upgrade: polish loop on: codex (codex) runs headless after the deterministic pass and may edit source files`;
const BROKEN = 'broken stage';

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

async function fixture(): Promise<string> {
  const dir = await makeProject(FILES);
  for (const args of GIT_STEPS) {
    const result = await realPorts.exec.run('git', args, dir);
    if (result.code !== 0) panic(new Error(`git ${args.join(' ')} failed: ${result.stderr}`));
  }
  return dir;
}

function rig(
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
      if (!isHarness(program)) return realPorts.exec.run(program, args, cwd);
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

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function recordOf(dir: string): Promise<Readonly<Record<string, unknown>>> {
  const parsed: unknown = JSON.parse(await readFileText(dir, 'be-migration/upgrade.json'));
  if (!isRecord(parsed)) panic(new Error('upgrade.json is not an object'));
  return parsed;
}

function stringsOf(value: unknown): readonly string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

async function polishMissing(dir: string): Promise<{ readonly stages: readonly string[] }> {
  const record = await recordOf(dir);
  return { stages: stringsOf(record['stages']) };
}

describe('upgrade --polish on the real pipeline', () => {
  it(
    '[PO-05][regression] without the flag no harness starts, no notice is printed and there is no polish stage',
    async () => {
      const dir = await fixture();
      const run = rig(dir, [`${PATH_FOLDER}/codex`], { env: { PATH: PATH_FOLDER } });
      expect(await main(['upgrade', '--no-install', '--no-bench'], run.io)).toBe(ExitCode.FINDINGS);
      expect(run.events).toStrictEqual([]);
      expect((await polishMissing(dir)).stages).not.toContain('polish');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[PO-05] an installed named harness prints the notice, probes its version and fixes, in that order',
    async () => {
      const dir = await fixture();
      const run = rig(dir, [`${PATH_FOLDER}/codex`], { env: { PATH: PATH_FOLDER } });
      expect(await main(['upgrade', '--no-install', '--no-bench', '--polish=codex'], run.io)).toBe(
        ExitCode.FINDINGS,
      );
      const [notice, version, fix] = run.events;
      expect(notice).toStrictEqual({ kind: 'err', text: NOTICE_CODEX });
      expect(version).toStrictEqual({ kind: 'call', text: 'codex --version' });
      expect(fix?.kind === 'call' && fix.text.startsWith('codex exec --full-auto ')).toBe(true);
      const record = await recordOf(dir);
      expect(stringsOf(record['stages'])).toContain('polish');
      expect(isRecord(record['polish']) ? record['polish']['harnessVersion'] : undefined).toBe(
        '1.0.0',
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[PO-05] an absent named harness starts nothing and reports why in the notes and on stderr',
    async () => {
      const dir = await fixture();
      const run = rig(dir, [], { env: { PATH: PATH_FOLDER } });
      expect(await main(['upgrade', '--no-install', '--no-bench', '--polish=gemini'], run.io)).toBe(
        ExitCode.FINDINGS,
      );
      expect(run.events).toStrictEqual([{ kind: 'err', text: OFF_GEMINI }]);
      const record = await recordOf(dir);
      expect(stringsOf(record['stages'])).not.toContain('polish');
      expect(stringsOf(record['notes'])).toContain(OFF_GEMINI);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[PO-05] a version probe that exits 126 is the only harness call and becomes a note',
    async () => {
      const dir = await fixture();
      const run = rig(dir, [`${PATH_FOLDER}/codex`], {
        env: { PATH: PATH_FOLDER },
        answer: () => ({ code: 126, stdout: '', stderr: 'not executable' }),
      });
      expect(await main(['upgrade', '--no-install', '--no-bench', '--polish=codex'], run.io)).toBe(
        ExitCode.FINDINGS,
      );
      expect(run.events.filter((event) => event.kind === 'call')).toStrictEqual([
        { kind: 'call', text: 'codex --version' },
      ]);
      const record = await recordOf(dir);
      expect(stringsOf(record['stages'])).toContain('polish');
      expect(record['polish']).toBeUndefined();
      expect(stringsOf(record['notes'])).toContain(
        'Polish could not start codex: codex exited with code 126: not executable',
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[PO-06] a bad harness name exits 2 with the usage message before anything else runs',
    async () => {
      const dir = await fixture();
      const run = rig(dir, [], { env: { PATH: PATH_FOLDER } });
      expect(await main(['upgrade', '--polish=claude'], run.io)).toBe(ExitCode.USAGE);
      expect(run.events).toStrictEqual([
        { kind: 'err', text: `Bad value for --polish: claude. ${HINT}` },
      ]);
      expect(await realPorts.fs.exists(`${dir}/be-migration`)).toBe(false);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[PO-07] an environment with no PATH finds no harness and records the report line',
    async () => {
      const dir = await fixture();
      const run = rig(dir, []);
      expect(await main(['upgrade', '--no-install', '--no-bench', '--polish'], run.io)).toBe(
        ExitCode.FINDINGS,
      );
      expect(run.events).toStrictEqual([{ kind: 'err', text: OFF_AUTO }]);
      expect(stringsOf((await recordOf(dir))['notes'])).toContain(OFF_AUTO);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[PO-08][regression] a polish stage that rejects with another error exits 7 and keeps its message',
    async () => {
      const dir = await fixture();
      const options: UpgradeOptions = {
        cwd: dir,
        install: false,
        bench: false,
        gate: false,
        reportDir: 'be-migration',
        timeout: 'wait-for-cleanup',
        importStyle: 'packages',
        allowNodeMismatch: false,
        polish: { harness: launcherFor('codex', realPorts) },
        stages: { polish: async () => await Promise.reject(new TypeError(BROKEN)) },
      };
      expect(await upgrade(options, realPorts)).toBe(ExitCode.INTERNAL);
      expect(stringsOf((await recordOf(dir))['notes'])).toContain(BROKEN);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
