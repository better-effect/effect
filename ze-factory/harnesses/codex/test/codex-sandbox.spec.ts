import { describe, expect, it } from '@rstest/core';
import {
  CODEX_PROFILE,
  CODEX_PROFILE_SELECT,
  codexRulesTable,
  codexSandboxWords,
} from '../src/codex-sandbox.ts';

const OPEN = `permissions.${CODEX_PROFILE}={extends=":workspace", network={enabled=true}`;
const GIT_DIR = '/main/.git/worktrees/wt-1';

function tableWordOf(words: readonly string[]): string {
  const at = words.indexOf(CODEX_PROFILE_SELECT);
  return words[at + 2] ?? '';
}

describe('codex sandbox words: unit tests generated from this BDD description: Given the place of a session, When the plugin builds the words of the Codex sandbox, Then a confined place starts in its root with a named permission profile that extends the workspace profile, turns the network on, lists each writable folder as a write rule and then each read-only path as a read rule, with no --sandbox word and no --add-dir word (CXB-01), a place with no writable folder and no read-only path lists no filesystem rule (CXB-02), a free place starts with the bypass word only (CXB-03), a relative root and a relative or repeated path are dropped (CXB-04), a path with a space, a quote or a backslash is written as an escaped string (CXB-05), a path in both lists is a read rule only (CXB-06), the select word and the table name the same profile (CXB-07), a writable folder with an unsafe character is dropped (CXB-08), and an unsafe read-only path drops each writable folder that holds it so nothing stays writable without its guard (CXB-09), and a text reply place with an editable worktree lists the worktree as a write rule beside the run folder, keeps the main clone, the common git directory and the .git file of the worktree as read rules, turns the network off, and writes the worktree only for a place that lists it as writable (CXB-10)', () => {
  it('[CXB-01] a confined place gives the root, the profile select word, the profile table with the write rules and then the read rules, and the approval word, and no --sandbox and no --add-dir (valid)', () => {
    const words = codexSandboxWords({
      root: '/work/tree',
      writable: ['/work/run', GIT_DIR],
      readOnly: [`${GIT_DIR}/commondir`, `${GIT_DIR}/config`],
      confine: true,
    });
    expect(words).toStrictEqual([
      '-C',
      '/work/tree',
      '-c',
      CODEX_PROFILE_SELECT,
      '-c',
      `${OPEN}, filesystem={"/work/run"="write", "${GIT_DIR}"="write", "${GIT_DIR}/commondir"="read", "${GIT_DIR}/config"="read"}}`,
      '--ask-for-approval',
      'never',
    ]);
    expect(words).not.toContain('--sandbox');
    expect(words).not.toContain('--add-dir');
    expect(words).not.toContain('--dangerously-bypass-approvals-and-sandbox');
  });

  it('[CXB-02] a confined place with no writable folder and no read-only path lists no filesystem rule, and the network stays on (valid)', () => {
    expect(codexSandboxWords({ root: '/work/tree', writable: [], confine: true })).toStrictEqual([
      '-C',
      '/work/tree',
      '-c',
      CODEX_PROFILE_SELECT,
      '-c',
      `${OPEN}}`,
      '--ask-for-approval',
      'never',
    ]);
  });

  it('[CXB-03] a free place starts in its root with the bypass word and no profile word, and ignores the read-only list (valid)', () => {
    const words = codexSandboxWords({
      root: '/work/room',
      writable: ['/work/run'],
      readOnly: ['/work/run/frozen'],
      confine: false,
    });
    expect(words).toStrictEqual(['-C', '/work/room', '--dangerously-bypass-approvals-and-sandbox']);
  });

  it('[CXB-04] a relative root is left out, and a relative or repeated writable or read-only path is dropped (invalid, exceptional)', () => {
    expect(
      codexSandboxWords({
        root: 'tree',
        writable: ['run', '/work/run', '/work/run', './x'],
        readOnly: ['rel', '/work/run/frozen', '/work/run/frozen'],
        confine: true,
      }),
    ).toStrictEqual([
      '-c',
      CODEX_PROFILE_SELECT,
      '-c',
      `${OPEN}, filesystem={"/work/run"="write", "/work/run/frozen"="read"}}`,
      '--ask-for-approval',
      'never',
    ]);
    expect(codexSandboxWords({ root: 'room', writable: [], confine: false })).toStrictEqual([
      '--dangerously-bypass-approvals-and-sandbox',
    ]);
  });

  it('[CXB-05] a path with a space, a quote or a backslash is an escaped string, in the exact form that the table has (exceptional)', () => {
    expect(
      codexRulesTable(
        ['/work/tree a', '/work/q"uote', String.raw`/work/back\slash`],
        ['/work/tab\there'],
      ),
    ).toBe(
      String.raw`{"/work/tree a"="write", "/work/q\"uote"="write", "/work/back\\slash"="write", "/work/tab\there"="read"}`,
    );
  });

  it('[CXB-06] a path that is both writable and read-only is a read rule only, so the table never repeats a key (valid, exceptional)', () => {
    const word = tableWordOf(
      codexSandboxWords({
        root: '/work/tree',
        writable: ['/work/a', '/work/b'],
        readOnly: ['/work/b'],
        confine: true,
      }),
    );
    expect(word).toBe(`${OPEN}, filesystem={"/work/a"="write", "/work/b"="read"}}`);
  });

  it('[CXB-07] the table is one word and its name is the name of the select word (invalid)', () => {
    const words = codexSandboxWords({ root: '/work/tree', writable: [], confine: true });
    const word = tableWordOf(words);
    const named = /^permissions\.([^=]+)=/u.exec(word)?.[1];
    expect(CODEX_PROFILE_SELECT).toBe(`default_permissions="${named ?? ''}"`);
    expect(words.filter((each) => each.startsWith('permissions.'))).toHaveLength(1);
  });

  it('[CXB-08] a writable folder that holds a quote, a star, a question mark, a bracket or a line break is dropped, and the other folders stay (invalid, exceptional)', () => {
    const bad = ['/work/q"uote', '/work/star*', '/work/q?', '/work/[x]', '/work/line\nbreak'];
    const word = tableWordOf(
      codexSandboxWords({ root: '/work/tree', writable: [...bad, '/work/run'], confine: true }),
    );
    expect(word).toBe(`${OPEN}, filesystem={"/work/run"="write"}}`);
  });

  it('[CXB-09] an unsafe read-only path is dropped, and each writable folder that holds it is dropped too, while a folder that does not hold it stays (invalid, exceptional)', () => {
    const word = tableWordOf(
      codexSandboxWords({
        root: '/work/tree',
        writable: ['/main/.git/worktrees/we"ird', '/main/.git/worktrees', '/work/run'],
        readOnly: ['/main/.git/worktrees/we"ird/commondir', '/work/run/frozen'],
        confine: true,
      }),
    );
    expect(word).toBe(`${OPEN}, filesystem={"/work/run"="write", "/work/run/frozen"="read"}}`);
  });

  it('[CXB-10] a text reply place makes the worktree a write rule and keeps its .git file, the main clone and the common git directory read rules, the network off (valid, invalid)', () => {
    const place = {
      root: '/run/one',
      writable: ['/run/one', '/main/.worktrees/wt-1'],
      readOnly: ['/main', '/main/.git', '/main/.worktrees/wt-1/.git'],
      confine: true,
      textReply: true,
    };
    const closed = `permissions.${CODEX_PROFILE}={extends=":workspace", network={enabled=false}`;
    expect(tableWordOf(codexSandboxWords(place))).toBe(
      `${closed}, filesystem={"/run/one"="write", "/main/.worktrees/wt-1"="write", "/main"="read", "/main/.git"="read", "/main/.worktrees/wt-1/.git"="read"}}`,
    );
    const readOnlyTree = {
      ...place,
      writable: ['/run/one'],
      readOnly: ['/main', '/main/.git', '/main/.worktrees/wt-1'],
    };
    const words = tableWordOf(codexSandboxWords(readOnlyTree));
    expect(words).toContain('"/main/.worktrees/wt-1"="read"');
    expect(words).not.toContain('"/main/.worktrees/wt-1"="write"');
    expect(codexSandboxWords(place)).not.toContain('--dangerously-bypass-approvals-and-sandbox');
  });
});
