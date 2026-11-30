/*
Feature: be command router
  As a developer running the be CLI
  I want unknown input rejected and help shown without side effects
  So that scripts can rely on the documented exit codes

  Scenario: --help prints usage and exits OK
    When main runs with --help
    Then the exit code is 0 and usage is written to out

  Scenario: an unknown command is a usage error
    When main runs with "frobnicate"
    Then the exit code is 2 and stderr names the command and shows usage

  Scenario: no command is a usage error
    When main runs with no arguments
    Then the exit code is 2 and usage is written to err

  Scenario: a known command that is not built yet is an internal error
    When main runs with each of upgrade, check, bench, report
    Then the exit code is 7 and stderr says "not implemented"

  Scenario: exit codes and priority follow the migration doc
    Then the named constants are 0..7 and EXIT_PRIORITY is [7,2,6,3,1,4,5,0]

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { EXIT_PRIORITY, ExitCode } from '../src/exit-codes.ts';
import { COMMANDS, main, USAGE } from '../src/main.ts';
import { nodeIo } from '../src/node-ports.ts';

function capture(): { out: string[]; err: string[]; io: ReturnType<typeof nodeIo> } {
  const out: string[] = [];
  const err: string[] = [];
  const io = {
    ...nodeIo('.'),
    out: (t: string) => void out.push(t),
    err: (t: string) => void err.push(t),
  };
  return { out, err, io };
}

describe('be router', () => {
  it('--help exits 0 with usage', async () => {
    const c = capture();
    expect(await main(['--help'], c.io)).toBe(0);
    expect(c.out.join('')).toBe(USAGE);
  });

  it('unknown command exits 2', async () => {
    const c = capture();
    expect(await main(['frobnicate'], c.io)).toBe(2);
    expect(c.err.join('')).toContain('Unknown command: frobnicate');
    expect(c.err.join('')).toContain('Usage:');
  });

  it('no command exits 2', async () => {
    const c = capture();
    expect(await main([], c.io)).toBe(2);
    expect(c.err.join('')).toContain('Usage:');
  });

  it('known commands are not implemented yet (exit 7)', async () => {
    for (const command of COMMANDS) {
      const c = capture();
      expect(await main([command], c.io)).toBe(7);
      expect(c.err.join('')).toContain('not implemented');
    }
  });

  it('exit codes match the doc', () => {
    expect(Object.values(ExitCode)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(EXIT_PRIORITY).toEqual([7, 2, 6, 3, 1, 4, 5, 0]);
  });
});
