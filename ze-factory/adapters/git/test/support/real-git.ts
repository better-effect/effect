import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { op, panic } from '@better-effect/kernel';
import { ExecError } from '@better-effect/zf-model';
import type { Environment } from '@better-effect/zf-model';
import type { Exec, ExecInput } from '@better-effect/zf-ports';

export const LAB_TEST_MS = 120_000;

export interface Lab {
  readonly root: string;
  readonly home: string;
  readonly env: Environment;
  readonly markers: string;
}

export function makeLab(): Lab {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'zf-git-lab-')));
  const home = path.join(root, 'home');
  mkdirSync(home);
  const markers = path.join(root, 'markers.txt');
  writeFileSync(markers, '');
  const env: Environment = {
    PATH: process.env['PATH'] ?? '/usr/bin:/bin',
    HOME: home,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_SYSTEM: '/dev/null',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.test',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.test',
  };
  return { root, home, env, markers };
}

export function dropLab(lab: Lab): void {
  rmSync(lab.root, { recursive: true, force: true });
}

export function sh(lab: Lab, cwd: string, ...args: string[]): string {
  const done = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: Object.fromEntries(Object.entries(lab.env).filter(([, v]) => v !== undefined)),
  });
  if (done.status !== 0) {
    return panic(new Error(`git ${args.join(' ')} failed: ${done.stderr}`));
  }
  return done.stdout.trim();
}

export function shAnswer(
  lab: Lab,
  cwd: string,
  ...args: string[]
): { readonly code: number; readonly stdout: string; readonly stderr: string } {
  const done = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: Object.fromEntries(Object.entries(lab.env).filter(([, v]) => v !== undefined)),
  });
  return { code: done.status ?? -1, stdout: done.stdout, stderr: done.stderr };
}

export function script(lab: Lab, name: string, body = ''): string {
  const file = path.join(lab.root, 'bin', name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `#!/bin/sh\necho ${name} >> '${lab.markers}'\n${body}\n`);
  chmodSync(file, 0o755);
  return file;
}

export function markersOf(lab: Lab): readonly string[] {
  return readFileSync(lab.markers, 'utf8')
    .split('\n')
    .filter((line) => line !== '');
}

export function commit(lab: Lab, cwd: string, file: string, text: string, message: string): string {
  writeFileSync(path.join(cwd, file), text);
  sh(lab, cwd, 'add', file);
  sh(lab, cwd, 'commit', '-q', '-m', message);
  return sh(lab, cwd, 'rev-parse', 'HEAD');
}

export function repo(lab: Lab, name: string): string {
  const folder = path.join(lab.root, name);
  sh(lab, lab.root, 'init', '-q', '-b', 'main', folder);
  return folder;
}

export function realExec(base: Environment, seen: ExecInput[] = []): Exec {
  return (input) =>
    op<{ errors: ExecError }>('real-exec')(async (ctx) => {
      seen.push(input);
      const merged = { ...base, ...input.env };
      const env = Object.fromEntries(Object.entries(merged).filter(([, v]) => v !== undefined));
      const done = spawnSync(input.command, [...input.args], {
        ...(input.cwd === undefined ? {} : { cwd: input.cwd }),
        ...(input.stdin === undefined ? {} : { input: input.stdin }),
        encoding: 'utf8',
        env,
        timeout: input.timeout,
      });
      if (done.error !== undefined) {
        return ctx.fail(
          new ExecError({
            message: `${input.command}: ${done.error.message}`,
            command: [input.command],
            reason: 'timeout',
          }),
        );
      }
      return Promise.resolve({ code: done.status ?? -1, stdout: done.stdout, stderr: done.stderr });
    });
}
