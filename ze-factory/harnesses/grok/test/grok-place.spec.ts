import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import type { HarnessHost, HarnessPlace } from '@better-effect/zf-harness-contract';
import { GROK_DENY, grokDenyWords } from '../src/deny-rules.ts';
import { grokHarness } from '../src/grok.ts';

const HOST: HarnessHost = {
  exec: () => async () => Promise.resolve(ok({ code: 0, stdout: '', stderr: '' })),
  env: {},
  userHome: '/home/kit',
  readText: () => async () => Promise.resolve(ok(undefined)),
  listedModels: () => [],
};
const TREE = '/main/.worktrees/wt-1';
const EDITABLE: HarnessPlace = {
  root: '/run/one',
  writable: ['/run/one', TREE],
  readOnly: ['/main', '/main/.git', `${TREE}/.git`],
  confine: true,
  textReply: true,
};
const READ_ONLY: HarnessPlace = {
  root: '/run/one',
  writable: ['/run/one'],
  readOnly: ['/main', '/main/.git', TREE],
  confine: true,
  textReply: true,
};

const input = (place: HarnessPlace) => ({ model: 'm', slot: 's', place });

describe('grok text reply place: unit tests generated from this BDD description: Given the place of a text reply session, When Grok builds its start command, Then the command has the --cwd root, the file tools and the accept edits mode, no approve all word and no --add-dir word, because Grok 1.0.116 refuses a session with an added folder and writes a file by its absolute path without one (GKP-01), a read only worktree adds no folder (GKP-02), a place that is not a text reply keeps no folder word (GKP-03), a place that is not confined or a relative path adds none (GKP-04), a text reply denies the edits of each read-only folder but leaves the entry of the main clone that holds its own folders (GKP-05), a folder that holds no own folder is denied whole (GKP-06), an open place, a work order and a folder whose own entries cannot be told apart get no such word (GKP-07)', () => {
  const grok = grokHarness(HOST);

  it('[GKP-01] an editable worktree adds no folder word: the command ends with the root (valid)', () => {
    const words = grok.session.startCommand(input(EDITABLE));
    expect(words).toContain('Read,Glob,Grep,Write,Edit');
    expect(words[words.indexOf('--permission-mode') + 1]).toBe('acceptEdits');
    expect(words).not.toContain('--always-approve');
    expect(words.slice(words.indexOf('--cwd'), words.indexOf('--cwd') + 2)).toStrictEqual([
      '--cwd',
      '/run/one',
    ]);
  });

  it('[GKP-02] a read only worktree adds no folder (invalid)', () => {
    const words = grok.session.startCommand(input(READ_ONLY));
    expect(words).not.toContain('--add-dir');
    expect(words).not.toContain(TREE);
    expect(words).toContain(`Edit(${TREE}/**)`);
  });

  it('[GKP-03] a place that is not a text reply keeps the approve all word and adds no folder word (valid)', () => {
    const words = grok.session.startCommand(input({ ...EDITABLE, textReply: false }));
    expect(words).toContain('--always-approve');
    expect(words).not.toContain('--add-dir');
  });

  it('[GKP-04] a place that is not confined or a relative path adds no folder (exceptional)', () => {
    expect(grok.session.startCommand(input({ ...EDITABLE, confine: false }))).not.toContain(
      '--add-dir',
    );
    expect(
      grok.session.startCommand(input({ ...EDITABLE, writable: ['/run/one', 'wt-1'] })),
    ).not.toContain('--add-dir');
  });

  it('[GKP-05] an editable worktree in the main clone denies every other entry of the clone and the .git file (valid)', () => {
    const run = '/main/.worktrees/runs/one';
    const place = { ...EDITABLE, root: run, writable: [run, TREE] };
    const rules = grokDenyWords(place).filter((word) => word !== GROK_DENY);
    expect(rules).toStrictEqual([
      'Edit(/main/[!.]*)',
      'Edit(/main/[!.]*/**)',
      'Edit(/main/.[!w]*)',
      'Edit(/main/.[!w]*/**)',
      'Edit(/main/.git)',
      'Edit(/main/.git/**)',
      `Edit(${TREE}/.git)`,
      `Edit(${TREE}/.git/**)`,
    ]);
    const words = grok.session.startCommand(input(place));
    expect(words.filter((word) => word === GROK_DENY)).toHaveLength(rules.length);
  });

  it('[GKP-08] a review with one writable run folder in the main clone denies the other entries at each level down to that folder, so a review room beside the runs folder is denied although the place does not name it (valid)', () => {
    const run = '/main/.worktrees/runs/one';
    const place = { ...READ_ONLY, root: run, writable: [run], readOnly: ['/main', '/main/.git'] };
    const rules = grokDenyWords(place).filter((word) => word !== GROK_DENY);
    expect(rules).toStrictEqual([
      'Edit(/main/[!.]*)',
      'Edit(/main/[!.]*/**)',
      'Edit(/main/.[!w]*)',
      'Edit(/main/.[!w]*/**)',
      'Edit(/main/.worktrees/[!r]*)',
      'Edit(/main/.worktrees/[!r]*/**)',
      'Edit(/main/.worktrees/r[!u]*)',
      'Edit(/main/.worktrees/r[!u]*/**)',
      'Edit(/main/.worktrees/runs/[!o]*)',
      'Edit(/main/.worktrees/runs/[!o]*/**)',
      'Edit(/main/.worktrees/runs/o[!n]*)',
      'Edit(/main/.worktrees/runs/o[!n]*/**)',
      'Edit(/main/.git)',
      'Edit(/main/.git/**)',
    ]);
  });

  it('[GKP-06] a read-only folder that holds no writable folder is denied whole (valid)', () => {
    expect(grokDenyWords({ ...READ_ONLY, readOnly: ['/main'] })).toStrictEqual([
      GROK_DENY,
      'Edit(/main)',
      GROK_DENY,
      'Edit(/main/**)',
    ]);
  });

  it('[GKP-07] an open place, a work order, two entries, an own root and an odd name get no deny word (invalid, exceptional)', () => {
    expect(grokDenyWords({ ...EDITABLE, confine: false })).toStrictEqual([]);
    expect(grokDenyWords({ ...EDITABLE, textReply: false })).toStrictEqual([]);
    for (const writable of [['/main/a1', '/main/b1'], ['/main'], ['/main/]x'], ['/main/a']]) {
      expect(grokDenyWords({ ...EDITABLE, writable, readOnly: ['/main'] })).toStrictEqual([]);
    }
  });
});
