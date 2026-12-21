import { describe, expect, it } from '@rstest/core';
import {
  APPROVAL_SIGNS,
  BOTTOM_LINES,
  bottomOf,
  dialogsFor,
  lastLine,
  matchDialog,
  showsDialog,
} from '@better-effect/zf-sessions/internal/dialogs.ts';
import { claudeHarness } from '@better-effect/zf-harness-claude/internal/claude.ts';
import { isSafeDialog } from '@better-effect/zf-harness-contract/internal/contract.ts';
import type { Dialog } from '@better-effect/zf-harness-contract/internal/contract.ts';
import { grokHarness } from '@better-effect/zf-harness-grok/internal/grok.ts';
import { codexHarness } from '@better-effect/zf-harness-codex/internal/codex.ts';
import { probeHost } from '@better-effect/zf-harness-contract/testkit';

const CLAUDE = claudeHarness(probeHost()).session.dialogs;

const TRUST = 'Welcome\nDo you trust the files in this folder?\n  1. Yes\n  2. No\n';
const BYPASS = 'WARNING: Bypass Permissions mode\n  1. No, exit\n  2. Yes, I accept\n';

function below(count: number): string {
  return Array.from({ length: count }, (_, at) => `below ${String(at)}`).join('\n');
}

function padded(text: string, above: number): string {
  return `${Array.from({ length: above }, (_, at) => `line ${String(at)}`).join('\n')}\n${text}`;
}

describe('dialogs: unit tests generated from this BDD description: Given a screen of a harness and a phase, When the closed list of dialogs is matched, Then only a listed dialog at the bottom of the screen of its harness and phase gets keys, a screen that looks like an approval gets none, and no listed entry can approve anything', () => {
  it('[ADDL-01] the trust dialog of Claude Code at the start gets enter', () => {
    const dialog = matchDialog(TRUST, CLAUDE, 'start');
    expect(dialog?.name).toBe('trust-folder');
    expect(dialog?.keys).toStrictEqual(['enter']);
  });

  it('[ADDL-02] the bypass warning needs both texts and gets down, enter', () => {
    const dialog = matchDialog(BYPASS, CLAUDE, 'start');
    expect(dialog?.name).toBe('bypass-warning');
    expect(dialog?.keys).toStrictEqual(['down', 'enter']);
    expect(matchDialog('WARNING: Bypass Permissions mode\n', CLAUDE, 'start')).toBeUndefined();
  });

  it('[ADDL-03] the last line for a notification skips the empty lines', () => {
    expect(lastLine('top\n  Allow bash: rm -rf dist?  \n\n\n')).toBe('Allow bash: rm -rf dist?');
    expect(lastLine(`${'x'.repeat(300)}\n`)).toHaveLength(200);
  });

  it('[ADDL-04] a start dialog is not answered during a run', () => {
    expect(matchDialog(TRUST, CLAUDE, 'run')).toBeUndefined();
  });

  it('[ADDL-05] another harness gets no Claude dialog', () => {
    expect(matchDialog(TRUST, codexHarness(probeHost()).session.dialogs, 'start')).toBeUndefined();
    expect(dialogsFor(grokHarness(probeHost()).session.dialogs, 'start')).toStrictEqual([]);
  });

  it('[ADDL-06] text above the bottom of the screen does not match', () => {
    const buried = `Do you trust the files in this folder\n${below(30)}`;
    expect(matchDialog(buried, CLAUDE, 'start')).toBeUndefined();
    expect(matchDialog(`${buried}\n${TRUST}`, CLAUDE, 'start')?.name).toBe('trust-folder');
    expect(bottomOf(padded('end', 30)).split('\n')).toHaveLength(BOTTOM_LINES);
  });

  it('[ADDL-07] no entry of the list approves anything', () => {
    for (const dialog of CLAUDE) {
      expect(isSafeDialog(dialog)).toBe(true);
      expect(dialog.keys.some((key) => key === 'y' || /^\d$/u.test(key))).toBe(false);
    }
    const unsafe: Dialog = {
      name: 'allow-command',
      patterns: [/ok/u],
      keys: ['enter'],
      when: 'run',
    };
    const byPattern: Dialog = { ...unsafe, name: 'fine', patterns: [/Approve it/u] };
    expect(isSafeDialog(unsafe)).toBe(false);
    expect(isSafeDialog(byPattern)).toBe(false);
  });

  it('[ADDL-08] a dialog is recognised by its chrome at the bottom of the screen', () => {
    const chrome = 'Do you want to proceed?\n❯ 1. Yes\n  2. No';
    expect(showsDialog(chrome)).toBe(true);
    expect(showsDialog('Allow this tool?\n› 1. Allow once\n  2. Deny')).toBe(true);
    expect(matchDialog(chrome, CLAUDE, 'run')).toBeUndefined();
    expect(APPROVAL_SIGNS.length).toBeGreaterThan(0);
    expect(showsDialog('All done, ready for input')).toBe(false);
  });

  it('[ADDL-09] a pattern with the flag g matches twice in a row', () => {
    const sticky: Dialog = {
      name: 'update-notice',
      patterns: [/Update available/gu],
      keys: ['esc'],
      when: 'any',
    };
    const screen = 'Update available';
    expect(matchDialog(screen, [sticky], 'run')?.name).toBe('update-notice');
    expect(matchDialog(screen, [sticky], 'run')?.name).toBe('update-notice');
    expect(matchDialog(screen, [sticky], 'start')?.name).toBe('update-notice');
  });

  it('[ADDL-10] an empty screen matches nothing', () => {
    expect(matchDialog('', CLAUDE, 'start')).toBeUndefined();
    expect(showsDialog('')).toBe(false);
    expect(lastLine('')).toBe('');
    expect(bottomOf('\n\n')).toBe('');
  });

  it('[ADDL-12] the words of the model are no dialog: approve, allow and y/n in prose and a selector without a sign', () => {
    expect(showsDialog('verdict: approve\nthe change is fine; allow the merge (y/n)')).toBe(false);
    expect(showsDialog('Allow\nApprove\nDo you want to proceed?')).toBe(false);
    expect(showsDialog('Here are the steps:\n❯ 1. read the file\n  2. write the file')).toBe(false);
  });

  it('[ADDL-13] chrome above the last five lines of the screen is no dialog', () => {
    const chrome = 'Do you want to proceed?\n❯ 1. Yes\n  2. No';
    expect(showsDialog(padded(chrome, 0))).toBe(true);
    expect(showsDialog(`${chrome}\n${below(6)}`)).toBe(false);
  });

  it('[ADDL-11] the run list is empty', () => {
    expect(CLAUDE.filter((dialog) => dialog.when !== 'start')).toStrictEqual([]);
  });
});
