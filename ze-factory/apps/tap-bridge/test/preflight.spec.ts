import { describe, expect, it } from '@rstest/core';
import { allOk, reportOf, stepOf, STEPS } from '../src/model/guide.ts';
import { checksOf, preflight } from '../src/preflight.ts';
import type { PreflightInput } from '../src/preflight.ts';
import { messageOf } from '../src/model/types.ts';

interface World {
  readonly input: PreflightInput;
  readonly printed: string[];
  readonly ran: string[];
}

function world(broken: readonly string[]): World {
  const printed: string[] = [];
  const ran: string[] = [];
  return {
    printed,
    ran,
    input: {
      print: (line) => printed.push(line),
      works: async (command, args) => {
        const line = [command, ...args].join(' ');
        ran.push(line);
        return Promise.resolve(!broken.some((word) => line.startsWith(word)));
      },
      hostWorks: async () => Promise.resolve(!broken.includes('host')),
      hostFix: ['install herdr-core (the hc command)', 'start it with hc server start'],
    },
  };
}

describe('machine checks and guide: unit tests generated from this BDD description: Given a machine that has or lacks the programs of the bridge, When the owner runs the bridge, Then the bridge prints one line for each check with OK or MISSING, numbered steps under each missing one, one RESULT line, and it goes on only when all checks are OK', () => {
  it('[PF-01] a ready machine prints four OK lines and the result, and goes on (valid)', async () => {
    const run = world([]);
    const outcome = await preflight(run.input);
    expect(outcome.kind).toBe('ok');
    expect(run.printed).toEqual([
      'CHECK 1 of 4: the GitHub command (gh) is installed: OK',
      'CHECK 2 of 4: gh is signed in to GitHub: OK',
      'CHECK 3 of 4: Claude Code (claude) is installed: OK',
      'CHECK 4 of 4: herdr-core (hc) is running: OK',
      'RESULT: all checks are OK.',
    ]);
  });

  it('[PF-02] a machine with no gh sign-in prints the numbered steps and stops (invalid)', async () => {
    const run = world(['gh api']);
    const outcome = await preflight(run.input);
    expect(outcome.kind === 'ok' ? '' : messageOf(outcome)).toBe(
      'the machine is not ready: do the steps above',
    );
    expect(run.printed.slice(1, 5)).toEqual([
      'CHECK 2 of 4: gh is signed in to GitHub: MISSING',
      '  DO THIS:',
      '    1. Type: gh auth login',
      '    2. Press Enter. Answer its questions. Pick GitHub.com and the browser.',
    ]);
    expect(run.printed.at(-1)).toBe(
      'RESULT: 1 of 4 checks are MISSING. Do the steps above. Then run again: pnpm chat-bridge',
    );
  });

  it('[PF-03] with no gh the sign-in is not tried and its fix points at the first check (exceptional)', async () => {
    const run = world(['gh']);
    const checks = await checksOf(run.input);
    expect(run.ran).toEqual(['gh --version', 'claude --version']);
    expect(checks[1]).toEqual({
      name: 'gh is signed in to GitHub',
      ok: false,
      fix: ['Do the steps of CHECK 1 first.'],
    });
  });

  it('[PF-04] every missing program is reported in one run, with the fix of the host (exceptional)', async () => {
    const run = world(['gh', 'claude', 'host']);
    await preflight(run.input);
    expect(run.printed.filter((line) => line.endsWith('MISSING'))).toHaveLength(4);
    expect(run.printed).toContain('    2. start it with hc server start');
    expect(run.printed.at(-1)).toContain('RESULT: 4 of 4 checks are MISSING');
  });

  it('[PF-05] an empty list of checks is OK, and one failed check is not (valid, invalid)', () => {
    expect(allOk([])).toBe(true);
    expect(reportOf([])).toEqual(['RESULT: all checks are OK.']);
    expect(allOk([{ name: 'x', ok: false, fix: [] }])).toBe(false);
  });

  it('[PF-06] each step of the guide starts with an empty line and a STEP title, and an unknown step is one empty line (valid, exceptional)', () => {
    for (const key of ['endpoint', 'repository', 'workspace', 'channel', 'signIn', 'pair']) {
      const lines = stepOf(key);
      expect(lines[0]).toBe('');
      expect(lines[1]?.startsWith('STEP: ')).toBe(true);
      expect(lines.length).toBeGreaterThan(2);
    }
    expect(stepOf('ready')[1]).toBe('ALL SET. The bridge runs now.');
    expect(stepOf('nothing')).toEqual(['']);
    expect(stepOf('window')[1]).toBe(
      'NOTE: the desk terminal will not show as a tab in the herdr app.',
    );
    expect(stepOf('window').some((line) => line.includes('hc attach tap-desk'))).toBe(true);
    expect(Object.isFrozen(STEPS)).toBe(true);
  });
});
