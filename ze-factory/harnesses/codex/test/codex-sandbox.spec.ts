import { describe, expect, it } from '@rstest/core';
import {
  CODEX_PROFILE,
  CODEX_PROFILE_SELECT,
  codexSandboxWords,
  codexWritableTable,
} from '../src/codex-sandbox.ts';

const OPEN = `permissions.${CODEX_PROFILE}={extends=":workspace", network={enabled=true}`;

describe('codex sandbox words: unit tests generated from this BDD description: Given the place of a session, When the plugin builds the words of the Codex sandbox, Then a confined place starts in its root with a named permission profile that extends the workspace profile, turns the network on and lists each writable folder as a write rule, with no --sandbox word and no --add-dir word (CXB-01), a place with no writable folder lists no filesystem rule (CXB-02), a free place starts with the bypass word only (CXB-03), a relative root and a relative or repeated folder are dropped (CXB-04), a folder with a quote, a backslash or a space is written as a TOML string that a parser reads back as the same path (CXB-05), and the table is a pure function of the folders (CXB-06)', () => {
  it('[CXB-01] a confined place gives the root, the profile select word, the profile table and the approval word, and no --sandbox and no --add-dir (valid)', () => {
    const words = codexSandboxWords({
      root: '/work/tree',
      writable: ['/work/run', '/work/git/objects'],
      confine: true,
    });
    expect(words).toStrictEqual([
      '-C',
      '/work/tree',
      '-c',
      CODEX_PROFILE_SELECT,
      '-c',
      `${OPEN}, filesystem={"/work/run"="write", "/work/git/objects"="write"}}`,
      '--ask-for-approval',
      'never',
    ]);
    expect(words).not.toContain('--sandbox');
    expect(words).not.toContain('--add-dir');
    expect(words).not.toContain('--dangerously-bypass-approvals-and-sandbox');
  });

  it('[CXB-02] a confined place with no writable folder lists no filesystem rule, and the network stays on (valid)', () => {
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

  it('[CXB-03] a free place starts in its root with the bypass word and no profile word (valid)', () => {
    const words = codexSandboxWords({
      root: '/work/room',
      writable: ['/work/run'],
      confine: false,
    });
    expect(words).toStrictEqual(['-C', '/work/room', '--dangerously-bypass-approvals-and-sandbox']);
  });

  it('[CXB-04] a relative root is left out, and a relative or repeated writable folder is dropped (invalid, exceptional)', () => {
    expect(
      codexSandboxWords({
        root: 'tree',
        writable: ['run', '/work/run', '/work/run', './x'],
        confine: true,
      }),
    ).toStrictEqual([
      '-c',
      CODEX_PROFILE_SELECT,
      '-c',
      `${OPEN}, filesystem={"/work/run"="write"}}`,
      '--ask-for-approval',
      'never',
    ]);
    expect(codexSandboxWords({ root: 'room', writable: [], confine: false })).toStrictEqual([
      '--dangerously-bypass-approvals-and-sandbox',
    ]);
  });

  it('[CXB-05] a folder with a space, a quote or a backslash is a TOML basic string, so the profile table reads back with the same paths (exceptional)', () => {
    const folders = ['/work/tree a', '/work/q"uote', String.raw`/work/back\slash`];
    const table = codexWritableTable(folders);
    expect(table).toBe(
      String.raw`{"/work/tree a"="write", "/work/q\"uote"="write", "/work/back\\slash"="write"}`,
    );
    const entries = [...table.matchAll(/"((?:[^"\\]|\\.)*)"="write"/gu)].map((match): string =>
      String(JSON.parse(`"${match[1] ?? ''}"`)),
    );
    expect(entries).toStrictEqual(folders);
  });

  it('[CXB-06] the table of no folder is empty and the same folders give the same table (valid, exceptional)', () => {
    expect(codexWritableTable([])).toBe('{}');
    expect(codexWritableTable(['/a'])).toBe(codexWritableTable(['/a']));
  });

  it('[CXB-07] the profile name is a bare TOML key and the select word names it (valid)', () => {
    expect(CODEX_PROFILE).toMatch(/^[A-Za-z0-9_-]+$/u);
    expect(CODEX_PROFILE_SELECT).toBe(`default_permissions="${CODEX_PROFILE}"`);
  });
});
