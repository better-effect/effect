import { readFileSync } from 'node:fs';
import { err, ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GitError } from '@better-effect/zf-model';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { describe, expect, it } from '@rstest/core';
import { checkLock, comparedLock, lockedPackages } from '../src/lock-check.ts';
import type { LockCheck } from '../src/lock-check.ts';

const WORKTREE = '/wt';
const HEAD = 'a'.repeat(40);
const LOCKFILE = 'pnpm-lock.yaml';
const TOP = "---\nlockfileVersion: '9.0'\n\n";

function entry(name: string): string {
  return `  ${name}:\n    resolution: {integrity: sha512-x}\n\n`;
}

function lockOf(...names: readonly string[]): string {
  return `${TOP}packages:\n\n${names.map(entry).join('')}`;
}

const UNFIT: readonly (readonly [string, number])[] = [
  [`${TOP}packages:\n\n  evil@1.0.0: {resolution: {integrity: a}}\n`, 6],
  [`packages:\n  evil@1.0.0: \n  other@1.0.0: \n`, 2],
  [`packages:\n\n  evil@1.0.0: # note\n`, 3],
  [`${TOP}packages:\n  "evil@1.0.0":\n`, 5],
  [`${lockOf('a@1.0.0')}  ? evil@1.0.0\n`, 9],
  [`packages:\n\n\n    evil@1.0.0:\n`, 4],
  [`lockfileVersion: '9.0'\npackages: {evil@1.0.0: {}}\n`, 2],
  [`\npackages: \n`, 2],
  [`\n\npackages: # note\n`, 3],
  [`lockfileVersion: '9.0'\n\n"packages":\n`, 3],
  [`  packages:\n`, 1],
  [`${TOP}--- evil\n`, 4],
  [`packages:\n\n  evil@1.0.0:\r  other@1.0.0:\n`, 3],
];

function gitOf(
  texts: Readonly<Record<string, string>>,
  fails?: string,
): { readonly showFile: (ref: string, path: string) => Op<string | undefined, GitError> } {
  return {
    showFile: (ref, path) => async () =>
      Promise.resolve(
        ref === fails
          ? err(new GitError({ message: 'boom', args: [], stderr: '' }))
          : ok(texts[`${ref}:${path}`]),
      ),
  };
}

function knownTexts(head: string, main: string): Readonly<Record<string, string>> {
  return { [`${HEAD}:${LOCKFILE}`]: head, [`origin/main:${LOCKFILE}`]: main };
}

async function checked(
  texts: Readonly<Record<string, string>>,
  tree: string | undefined,
  fails?: string,
): Promise<LockCheck> {
  const files = memoryFolder(tree === undefined ? {} : { [`${WORKTREE}/${LOCKFILE}`]: tree });
  const place = { git: gitOf(texts, fails), files, worktree: WORKTREE, head: HEAD };
  return valueOf(await run(checkLock(place)));
}

describe('check of a lockfile', () => {
  it('[LKC-01] the packages of each document come from its packages part, also with CRLF', () => {
    const lock = [
      '---',
      "lockfileVersion: '9.0'",
      '',
      'packages:',
      '',
      "  '@pnpm/exe@12.6.0':",
      '    resolution: {integrity: sha512-x}',
      '---',
      "lockfileVersion: '9.0'",
      'importers:',
      '  .:',
      '    dependencies: {}',
      'packages:',
      '',
      '  left-pad@1.3.0-beta.1:',
      '    resolution: {integrity: sha512-y}',
      '',
      '  local@file:vendor/local:',
      '    resolution: {directory: vendor/local, type: directory}',
      '',
      'snapshots:',
      '',
      '  only-snapshot@9.9.9: {}',
      '',
    ].join('\n');
    const expected = {
      kind: 'read',
      documents: [[], ['@pnpm/exe@12.6.0'], ['left-pad@1.3.0-beta.1', 'local@file:vendor/local']],
    };
    expect(lockedPackages(lock)).toStrictEqual(expected);
    expect(lockedPackages(lock.replaceAll('\n', '\r\n'))).toStrictEqual(expected);
    expect(lockedPackages('')).toStrictEqual({ kind: 'read', documents: [[]] });
  });

  it('[LKC-02] each form that pnpm does not write is unfit at its first line', () => {
    expect(UNFIT.map(([text]) => lockedPackages(text))).toStrictEqual(
      UNFIT.map(([, line]) => ({ kind: 'unfit', line })),
    );
  });

  it('[LKC-03] the real lockfile of the repository is read whole and is listed against itself', () => {
    const lock = readFileSync(new URL('../../../../pnpm-lock.yaml', import.meta.url), 'utf8');
    const read = lockedPackages(lock);
    const resolutions = lock.split('\n').filter((line) => line.startsWith('    resolution:'));
    expect(read.kind).toBe('read');
    expect(resolutions.length).toBeGreaterThan(0);
    expect(read.kind === 'read' ? read.documents.flat().length : 0).toBe(resolutions.length);
    expect(comparedLock(lock, { head: lock })).toStrictEqual({ kind: 'listed' });
  });

  it('[LKC-04] a package that no known lockfile holds is unlisted, wherever it stands', () => {
    const known = { head: lockOf('a@1.0.0'), main: lockOf('b@2.0.0') };
    const unlisted = { kind: 'unlisted', text: 'evil@1.0.0' };
    const second = `packages:\n\n${entry('evil@1.0.0')}`;
    expect(comparedLock(lockOf('a@1.0.0', 'b@2.0.0'), known)).toStrictEqual({ kind: 'listed' });
    expect(comparedLock(lockOf('a@1.0.1'), known)).toStrictEqual({
      kind: 'unlisted',
      text: 'a@1.0.1',
    });
    expect(comparedLock(`${lockOf('a@1.0.0')}${second}`, known)).toStrictEqual(unlisted);
    expect(comparedLock(`${lockOf('a@1.0.0')}---\n${second}`, known)).toStrictEqual(unlisted);
    expect(comparedLock(`---\n${second}${lockOf('a@1.0.0')}`, known)).toStrictEqual(unlisted);
  });

  it('[LKC-05] at most five names are given, and an unfit lockfile names its place and line', () => {
    const names = ['f@1.0.0', 'e@1.0.0', 'd@1.0.0', 'c@1.0.0', 'b@1.0.0', 'a@1.0.0'];
    expect(comparedLock(lockOf(...names), { head: lockOf() })).toStrictEqual({
      kind: 'unlisted',
      text: 'f@1.0.0, e@1.0.0, d@1.0.0, c@1.0.0, b@1.0.0',
    });
    expect(comparedLock(lockOf(), { head: lockOf(), main: '\n  packages:\n' })).toStrictEqual({
      kind: 'unfit',
      text: 'line 2 of main',
    });
    expect(comparedLock('\n\n  packages:\n', { head: lockOf() })).toStrictEqual({
      kind: 'unfit',
      text: 'line 3 of pnpm-lock.yaml',
    });
  });

  it('[LKC-06] a failed read is unread, and a lockfile that does not exist holds nothing', async () => {
    const lock = lockOf('a@1.0.0');
    const texts = knownTexts(lock, lock);
    expect(await checked(texts, lock, HEAD)).toStrictEqual({ kind: 'unread' });
    expect(await checked(texts, lock, 'origin/main')).toStrictEqual({ kind: 'unread' });
    const files = memoryFolder({ [`${WORKTREE}/${LOCKFILE}`]: lock });
    files.failNext('readText');
    const place = { git: gitOf(texts), files, worktree: WORKTREE, head: HEAD };
    expect(valueOf(await run(checkLock(place)))).toStrictEqual({ kind: 'unread' });
    expect(await checked({ [`origin/main:${LOCKFILE}`]: lock }, lock)).toStrictEqual({
      kind: 'listed',
    });
    expect(await checked({}, lock)).toStrictEqual({ kind: 'unlisted', text: 'a@1.0.0' });
    expect(await checked(texts, undefined)).toStrictEqual({ kind: 'listed' });
  });
});
