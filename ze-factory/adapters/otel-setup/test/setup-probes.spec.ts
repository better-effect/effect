import { spawnSync } from 'node:child_process';
import { err, ok } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { SetupError } from '../src/errors.ts';
import { NOT_FOUND_STATUS, ranOf } from '../src/setup-probes.ts';

describe('setup probes: unit tests generated from this BDD description: Given the result of a spawned probe, When ranOf reads it, Then a finished command gives its status and its text, a command that could not start gives the not-found status and empty text instead of undefined text, and a failed spawn gives the not-found status with the reason (SPR-01, SPR-02, SPR-03)', () => {
  it('[SPR-01] a finished command gives its status, its stdout and its stderr (valid)', () => {
    const ran = ranOf(
      ok(
        spawnSync(
          process.execPath,
          ['-e', 'console.log("out"); console.error("bad"); process.exit(3)'],
          {
            encoding: 'utf8',
          },
        ),
      ),
    );
    expect(ran).toStrictEqual({ status: 3, stdout: 'out\n', stderr: 'bad\n' });
  });

  it('[SPR-02] a program that is not installed gives the not-found status and empty text, not undefined text (exceptional)', () => {
    const ran = ranOf(ok(spawnSync('/nonexistent/launchctl', ['print'], { encoding: 'utf8' })));
    expect(ran.status).toBe(NOT_FOUND_STATUS);
    expect(ran.stdout).toBe('');
    expect(ran.stderr).toBe('');
    expect(ran.stdout.includes('state = running')).toBe(false);
  });

  it('[SPR-03] a spawn that failed gives the not-found status and the reason in stderr (invalid)', () => {
    const ran = ranOf(err(new SetupError({ message: 'no shell', code: 1 })));
    expect(ran).toStrictEqual({ status: NOT_FOUND_STATUS, stdout: '', stderr: 'no shell' });
  });
});
