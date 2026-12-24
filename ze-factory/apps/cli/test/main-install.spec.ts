import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { watchedPaths } from '@better-effect/zf-director';
import {
  fakeExec,
  fakeGit,
  fakePrompter,
  sampleConfig,
  sampleFlags,
} from '@better-effect/zf-testkit';
import type { ExecRule } from '@better-effect/zf-testkit';
import { moveAfterDrain, moveAndInstall, moveInputOf } from '../src/main-install.ts';
import type { MoveInput } from '../src/main-install.ts';

const OLD = 'a'.repeat(40);
const NEW = 'b'.repeat(40);
const INSTALL = ['pnpm', 'install', '--frozen-lockfile', '--prefer-offline'];

function rig(
  rules: readonly ExecRule[],
  changed: readonly string[],
  patch: Partial<MoveInput> = {},
) {
  const git = fakeGit({
    head: OLD,
    remote: { 'origin/main': NEW },
    changedBy: { [`${OLD}..${NEW}`]: changed },
  });
  const exec = fakeExec(rules);
  const prompter = fakePrompter([]);
  const input: MoveInput = {
    dryRun: false,
    restart: true,
    installOnMove: true,
    prompter,
    git,
    exec,
    mainClone: '/main',
    baseRef: 'origin/main',
    ...patch,
  };
  return { input, exec, prompter, git };
}

describe('main install: unit tests generated from this BDD description: Given a main clone that moves to the base ref at go and a fake exec, When the move changed pnpm-lock.yaml, Then pnpm install --frozen-lockfile runs once in the main clone, when the lockfile is the same or the clone did not move or the setting is off or the run is a dry run nothing runs, and a failing install is a WARN line while the start goes on (AD-RST-15)', () => {
  it('[AD-RST-11] a move that changed the lockfile runs the install once in the main clone and returns both heads (valid)', async () => {
    const { input, exec, prompter } = rig([{ match: INSTALL }], ['pnpm-lock.yaml']);
    const result = await run(moveAndInstall(input));
    expect(result.kind === 'ok' ? result.value : undefined).toStrictEqual({
      before: OLD,
      after: NEW,
      newCode: false,
    });
    expect(exec.calls).toHaveLength(1);
    expect(exec.calls[0]?.cwd).toBe('/main');
    expect(prompter.said.some((line) => line.includes('pnpm install runs'))).toBe(true);
  });

  it('[AD-RST-12] a move that left the lockfile as it was runs nothing (valid)', async () => {
    const { input, exec } = rig([{ match: INSTALL }], []);
    await run(moveAndInstall(input));
    expect(exec.calls).toHaveLength(0);
  });

  it('[AD-RST-13] an install that fails or exits with a code is a WARN line with the fix, and the start goes on (invalid)', async () => {
    const failing = rig([{ match: INSTALL, output: { code: 1 } }], ['pnpm-lock.yaml']);
    const first = await run(moveAndInstall(failing.input));
    expect(first.kind).toBe('ok');
    expect(failing.prompter.said.some((line) => line.startsWith('WARN pnpm install'))).toBe(true);
    const missing = rig([], ['pnpm-lock.yaml']);
    const second = await run(moveAndInstall(missing.input));
    expect(second.kind).toBe('ok');
    expect(missing.prompter.said.some((line) => line.includes('--frozen-lockfile'))).toBe(true);
  });

  it('[AD-RST-14] the setting off and a dry run install nothing, and a dry run does not even move (exceptional)', async () => {
    const off = rig([{ match: INSTALL }], ['pnpm-lock.yaml'], { installOnMove: false });
    await run(moveAndInstall(off.input));
    expect(off.exec.calls).toHaveLength(0);
    const dry = rig([{ match: INSTALL }], ['pnpm-lock.yaml'], { dryRun: true });
    const result = await run(moveAndInstall(dry.input));
    expect(dry.exec.calls).toHaveLength(0);
    expect(result.kind === 'ok' ? result.value.after : undefined).toBe(OLD);
  });

  it('[AD-RST-15] a clone that did not move because it has changed files installs nothing (exceptional)', async () => {
    const { input, exec } = rig([{ match: INSTALL }], ['pnpm-lock.yaml']);
    const dirty = fakeGit({
      head: OLD,
      status: ['M x.ts'],
      remote: { 'origin/main': NEW },
      changedBy: { [`${OLD}..${NEW}`]: ['pnpm-lock.yaml'] },
    });
    await run(moveAndInstall({ ...input, git: dirty }));
    expect(exec.calls).toHaveLength(0);
  });

  it('[AD-RST-16] a move that changed a watched path says newCode, and the drain move installs and moves with the same rules (valid)', async () => {
    const { input } = rig([{ match: INSTALL }], ['ze-factory/a.ts', 'pnpm-lock.yaml']);
    const result = await run(moveAndInstall({ ...input, selfWatch: ['ze-factory'] }));
    expect(result.kind === 'ok' ? result.value.newCode : undefined).toBe(true);
    const drained = rig([{ match: INSTALL }], ['pnpm-lock.yaml']);
    await run(moveAfterDrain({ ...drained.input, say: drained.prompter.say }));
    expect(drained.exec.calls).toHaveLength(1);
    expect(drained.git.calls.filter((call) => call.method === 'standOn')).toHaveLength(1);
  });

  it('[AD-RST-17] [regression] the move input watches the paths of the runner for a pinned base and for a base that is not followed too, so a start with --base-ref notices other code (valid, invalid)', () => {
    const { input } = rig([], []);
    const deps = { prompter: input.prompter, git: () => input.git, exec: input.exec, restart: 0 };
    const config = sampleConfig();
    const watched = watchedPaths(config);
    expect(watched.length).toBeGreaterThan(0);
    const pinned = moveInputOf(
      deps,
      {
        flags: sampleFlags({ baseRef: 'origin/issue-1', pinnedBase: true }),
        config,
        mainClone: '/main',
      },
      'a/b',
    );
    expect(pinned.selfWatch).toStrictEqual(watched);
    expect(pinned.baseRef).toBe('origin/issue-1');
    const still = sampleConfig({ base: { ...config.base, follow: false } });
    const unfollowed = moveInputOf(
      deps,
      { flags: sampleFlags(), config: still, mainClone: '/main' },
      'a/b',
    );
    expect(unfollowed.selfWatch).toStrictEqual(watchedPaths(still));
    expect(
      moveInputOf(deps, { flags: sampleFlags(), config, mainClone: '/main' }, 'a/b').selfWatch,
    ).toStrictEqual(watched);
  });
});
