import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { envLine, launchLine } from '../src/session-env.ts';

const AWKWARD = "dir with space and 'quote' and $HOME";

function awkwardRoot(): string {
  const base = mkdtempSync(path.join(tmpdir(), 'ad-launch-'));
  const root = path.join(base, AWKWARD);
  mkdirSync(root);
  return root;
}

function runInSh(line: string, env: NodeJS.ProcessEnv = {}): string {
  return execFileSync('/bin/sh', ['-c', line], {
    encoding: 'utf8',
    env: { PATH: '/usr/bin:/bin', ...env },
  });
}

describe('launch line: unit tests generated from this BDD description: Given a harness command and the root of the folder that the director prepared, When the launch line is made for a posix or a fish shell, Then the line starts the command in the root through a neutral /bin/sh that changes into the root and executes the command, every word is quoted so that spaces, single quotes and dollar signs stay one word, and the environment that the slot shell exported reaches the command', () => {
  it('[ADLN-01] the line is the neutral launcher, the quoted root and each quoted word of the command, for posix and for fish (valid)', () => {
    expect(launchLine(['codex', '-m', 'gpt-6'], '/work/room', 'posix')).toBe(
      `/bin/sh -c 'cd "$1" && shift && exec "$@"' ad-start '/work/room' 'codex' '-m' 'gpt-6'`,
    );
    expect(launchLine(['codex', '-m', 'gpt-6'], '/work/room', 'fish')).toBe(
      `/bin/sh -c 'cd "$1" && shift && exec "$@"' ad-start '/work/room' 'codex' '-m' 'gpt-6'`,
    );
  });

  it('[ADLN-02] a path with a space, a single quote and a dollar sign is one word in posix and in fish quoting (valid, exceptional)', () => {
    const root = "/work/a b'c$d";
    expect(launchLine(['x'], root, 'posix')).toBe(
      `/bin/sh -c 'cd "$1" && shift && exec "$@"' ad-start '/work/a b'\\''c$d' 'x'`,
    );
    expect(launchLine(['x'], root, 'fish')).toBe(
      `/bin/sh -c 'cd "$1" && shift && exec "$@"' ad-start '/work/a b\\'c$d' 'x'`,
    );
  });

  it('[ADLN-03] a real /bin/sh runs the command in the root with an awkward name and keeps the words of the command (valid)', () => {
    const root = awkwardRoot();
    const where = runInSh(launchLine(['/bin/pwd', '-P'], root, 'posix')).trim();
    expect(where).toBe(realpathSync(root));
    const words = runInSh(
      launchLine(['/usr/bin/printf', '%s|', "it's $HOME", 'a b', '`x`'], root, 'posix'),
    );
    expect(words).toBe("it's $HOME|a b|`x`|");
  });

  it('[ADLN-04] the environment that the env line exported reaches the command that the launcher executes (valid)', () => {
    const root = awkwardRoot();
    const exported = envLine({
      env: { AD_SLOT: 'mbp-worker-1', OTEL_NOTE: "it's here" },
      unset: [],
      nonce: 'n1',
      shell: 'posix',
      guard: false,
    });
    const line = `${exported.replace(/ && printf .*$/u, '')} && ${launchLine(['/usr/bin/printenv', 'OTEL_NOTE'], root, 'posix')}`;
    expect(runInSh(line).trim()).toBe("it's here");
  });

  it('[ADLN-05] a root that does not exist makes the launcher fail and run nothing (invalid)', () => {
    const missing = path.join(awkwardRoot(), 'nowhere');
    expect(() => runInSh(launchLine(['/usr/bin/printf', 'ran'], missing, 'posix'))).toThrow();
  });
});
