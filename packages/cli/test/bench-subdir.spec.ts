/*
Feature: the before worktree of bench and upgrade follows a project that lives in a subdirectory of the git root
  As a developer whose project is a package inside a larger repository
  I want the before side to be installed and measured in the same package path as my working tree
  So that better-effect bench and upgrade work when package.json is not at the git root

  Background:
    Given the git worktree of HEAD is added under a temp directory
    And the project path relative to the git root comes from git rev-parse --show-prefix

  @T-1010
  Scenario: a project at the git root installs in the worktree root
    Given git rev-parse --show-prefix prints an empty line
    When the before worktree is added
    Then the install runs in the worktree root
    And the before side path is the worktree root

  @T-1010
  Scenario: a project in a subdirectory installs and is measured in the same subdirectory of the worktree
    Given git rev-parse --show-prefix prints "lambda/stripe-webhook-router/"
    When the before worktree is added
    Then the install runs in <worktree root>/lambda/stripe-webhook-router
    And the before side path is <worktree root>/lambda/stripe-webhook-router
    And the worktree root is kept separately for removal

  @T-1010
  Scenario: removing the before worktree of a subdirectory project removes the worktree root
    Given a before worktree of a project in "lambda/stripe-webhook-router/"
    When the worktree is removed
    Then git worktree remove gets the worktree root, not the project subdirectory

  @T-1010
  Scenario: a failing install of a subdirectory project removes the worktree root
    Given git rev-parse --show-prefix prints "lambda/stripe-webhook-router/"
    And the install exits 1 with ERR_PNPM_NO_PKG_MANIFEST
    When the before worktree is added
    Then it fails naming the install command
    And git worktree remove gets the worktree root

  @T-1010
  Scenario: a failing git rev-parse stops before any worktree is added
    Given git rev-parse --show-prefix exits 128 with "not a git repository"
    When the before worktree is added
    Then it fails naming git rev-parse and the git output
    And no git worktree add was run


Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { addBeforeWorktree, removeWorktree } from '../src/worktree.ts';
import type { ExecCall } from './support/fake-ports.ts';
import { at, fakeWorld } from './support/fake-ports.ts';

const PROJECT = '/repo/lambda/stripe-webhook-router';
const PREFIX = 'lambda/stripe-webhook-router/';

const isPrefix = (c: ExecCall): boolean =>
  c.command === 'git' && c.args.includes('rev-parse') && c.args.includes('--show-prefix');
const isAdd = (c: ExecCall): boolean => c.args.includes('worktree') && c.args.includes('add');
const isRemove = (c: ExecCall): boolean => c.args.includes('worktree') && c.args.includes('remove');
const isInstall = (c: ExecCall): boolean => c.command === 'pnpm' && c.args.includes('install');

/** The worktree directory git was asked to add (the argument after `--detach`). */
function addedRoot(calls: readonly ExecCall[]): string {
  const add = calls.find(isAdd);
  const index = add === undefined ? -1 : add.args.indexOf('--detach');
  return add?.args[index + 1] ?? '<no worktree add>';
}

describe('before worktree of a project in a subdirectory of the git root', () => {
  it('[bench-subdir] a project at the git root installs in the worktree root', async () => {
    const w = fakeWorld({
      exec: (c) => ({ code: 0, stdout: isPrefix(c) ? '\n' : '', stderr: '' }),
    });
    const before = await addBeforeWorktree('/repo', w.ports);
    const root = addedRoot(w.execCalls);
    expect(w.execCalls.find(isInstall)?.cwd).toBe(root);
    expect(before.path).toBe(root);
    expect(before.root).toBe(root);
  });

  it('[bench-subdir] a project in a subdirectory installs and is measured in the same subdirectory of the worktree', async () => {
    const w = fakeWorld({
      exec: (c) => ({ code: 0, stdout: isPrefix(c) ? `${PREFIX}\n` : '', stderr: '' }),
    });
    const before = await addBeforeWorktree(PROJECT, w.ports);
    const root = addedRoot(w.execCalls);
    const project = at(root, 'lambda', 'stripe-webhook-router');
    expect(w.execCalls.find(isPrefix)?.cwd).toBe(PROJECT);
    expect(w.execCalls.find(isInstall)?.cwd).toBe(project);
    expect(before.path).toBe(project);
    expect(before.root).toBe(root);
    expect(before.gitSha).toBe(w.git.sha);
  });

  it('[bench-subdir] removing the before worktree of a subdirectory project removes the worktree root', async () => {
    const w = fakeWorld({
      exec: (c) => ({ code: 0, stdout: isPrefix(c) ? `${PREFIX}\n` : '', stderr: '' }),
    });
    const before = await addBeforeWorktree(PROJECT, w.ports);
    await removeWorktree(PROJECT, before.root, w.ports);
    const remove = w.execCalls.find(isRemove);
    expect(remove?.args).toContain(addedRoot(w.execCalls));
    expect(remove?.args).not.toContain(before.path);
  });

  it('[bench-subdir] a failing install of a subdirectory project removes the worktree root', async () => {
    const w = fakeWorld({
      exec: (c) => {
        if (isPrefix(c)) return { code: 0, stdout: `${PREFIX}\n`, stderr: '' };
        if (isInstall(c)) return { code: 1, stdout: '', stderr: 'ERR_PNPM_NO_PKG_MANIFEST' };
        return { code: 0, stdout: '', stderr: '' };
      },
    });
    await expect(addBeforeWorktree(PROJECT, w.ports)).rejects.toThrow(
      'pnpm install --frozen-lockfile failed: ERR_PNPM_NO_PKG_MANIFEST',
    );
    const remove = w.execCalls.find(isRemove);
    expect(remove?.args).toContain(addedRoot(w.execCalls));
    expect(remove?.args.some((arg) => arg.endsWith('stripe-webhook-router'))).toBe(false);
  });

  it('[bench-subdir] a failing git rev-parse stops before any worktree is added', async () => {
    const w = fakeWorld({
      exec: (c) =>
        isPrefix(c)
          ? { code: 128, stdout: '', stderr: 'fatal: not a git repository' }
          : { code: 0, stdout: '', stderr: '' },
    });
    await expect(addBeforeWorktree(PROJECT, w.ports)).rejects.toThrow(
      'git rev-parse --show-prefix failed: fatal: not a git repository',
    );
    expect(w.execCalls.some(isAdd)).toBe(false);
  });
});
