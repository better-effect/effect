/*
Feature: better-effect command router
  As a developer running the better-effect CLI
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

  Scenario: every command is wired and validates its own arguments
    When main runs with each of upgrade, check, bench and an unknown flag
    Then the exit code is 2 and stderr names the flag

  Scenario: check runs on the working directory
    Given a project without Effect
    When main runs with "check"
    Then the exit code is 0

  Scenario: report prints the written report
    Given be-migration/report.md in the working directory
    When main runs with "report"
    Then its text is written to out and the exit code is 0
    And without a report the exit code is 2 and stderr says to run upgrade first

  Scenario: upgrade prints a short summary on stdout
    Given a tiny Effect project, a clean git tree and --no-bench --no-install
    When main runs with "upgrade"
    Then out has at most 5 lines: the exit code, the counts exact, inferred, defaulted and fallback, and the path be-migration/report.md
    And the counts include the sites the codemod rewrote

  Scenario: exit codes and priority follow the migration doc
    Then the named constants are 0..7 and EXIT_PRIORITY is [7,2,6,3,1,4,5,0]

Unit tests are generated from this BDD description.
*/
import { afterAll, describe, expect, it } from '@rstest/core';
import { EXIT_PRIORITY, ExitCode } from '../src/exit-codes.ts';
import { main, USAGE } from '../src/main.ts';
import { nodeIo } from '../src/node-ports.ts';
import { cleanupProjects, linkWorkspace, makeProject } from './support/project.ts';

afterAll(cleanupProjects);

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

describe('better-effect router', () => {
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

  it('every command is wired and rejects an unknown flag with exit 2', async () => {
    for (const command of ['upgrade', 'check', 'bench']) {
      const c = capture();
      expect(await main([command, '--frobnicate'], c.io)).toBe(2);
      expect(c.err.join('')).toContain('--frobnicate');
    }
  });

  it('check runs on the working directory', async () => {
    const dir = await makeProject({
      'package.json': '{"name":"plain","type":"module"}',
      'src/index.ts': 'export const one = 1;\n',
    });
    const c = capture();
    expect(await main(['check'], { ...c.io, cwd: dir })).toBe(0);
  });

  it('report prints the written report, or asks for upgrade first', async () => {
    const dir = await makeProject({ 'be-migration/report.md': '# Migration report\n' });
    const c = capture();
    expect(await main(['report'], { ...c.io, cwd: dir })).toBe(0);
    expect(c.out.join('')).toContain('# Migration report');
    const empty = await makeProject({});
    const d = capture();
    expect(await main(['report'], { ...d.io, cwd: empty })).toBe(2);
    expect(d.err.join('')).toContain('upgrade');
  });

  it('upgrade prints a short summary on stdout', async () => {
    const dir = await makeProject({
      'package.json': JSON.stringify({
        name: 'sample',
        type: 'module',
        engines: { node: '>=20' },
        dependencies: { effect: '3.0.0' },
      }),
      'pnpm-lock.yaml': 'lockfileVersion: 9\n',
      'src/index.ts':
        "import { Effect } from 'effect';\nexport const plain = () => Effect.runPromise(Effect.succeed(1));\n",
    });
    await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
    const c = capture();
    const io = {
      ...c.io,
      cwd: dir,
      git: { isClean: () => Promise.resolve(true), headSha: () => Promise.resolve('abc1234') },
    };
    const code = await main(['upgrade', '--no-bench', '--no-install'], io);
    const lines = c.out
      .join('')
      .split('\n')
      .filter((line) => line.trim() !== '');
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.length).toBeLessThanOrEqual(5);
    const text = lines.join('\n');
    expect(text).toMatch(new RegExp(`exit code:? ${String(code)}`, 'i'));
    expect(text).toMatch(/exact \d+/);
    expect(text).toMatch(/inferred \d+/);
    expect(text).toMatch(/defaulted \d+/);
    expect(text).toMatch(/fallback \d+/);
    expect(text).toContain('be-migration/report.md');
    expect(text).not.toMatch(/exact 0 .*inferred 0 .*defaulted 0/);
  });

  it('exit codes match the doc', () => {
    expect(Object.values(ExitCode)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(EXIT_PRIORITY).toEqual([7, 2, 6, 3, 1, 4, 5, 0]);
  });
});
