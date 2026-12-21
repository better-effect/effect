import { describe, expect, it } from '@rstest/core';
import { isBuildDaemon } from '../src/daemon.ts';

const TREE = '/main/.worktrees/red-12';
const PNPM_SCRIPT = `${TREE}/node_modules/.pnpm/nx@24.0.6/node_modules/nx/dist/src/daemon/server/start.js`;
const PLAIN_SCRIPT = `${TREE}/node_modules/nx/src/daemon/server/start.js`;

describe('build daemon: unit tests generated from this BDD description: Given the full command line of a process that works in a worktree, When the runner asks whether it is the build daemon of that worktree, Then only a command line that runs the nx daemon server script under the node_modules of that same worktree is the daemon, and any other command, another worktree, a look-alike path or an empty worktree name is not (ADWT-80)', () => {
  it('[ADWT-80] the command line of the nx daemon server script under the node_modules of the worktree is the daemon, in the pnpm layout and in the plain layout (valid)', () => {
    expect(isBuildDaemon(`/usr/local/bin/node ${PNPM_SCRIPT}`, TREE)).toBe(true);
    expect(isBuildDaemon(`node ${PLAIN_SCRIPT}`, TREE)).toBe(true);
    expect(isBuildDaemon(PNPM_SCRIPT, TREE)).toBe(true);
  });

  it('[ADWT-81] the program name that lsof prints, a build script, a daemon script of another worktree or of a look-alike path, and a word that only mentions nx daemon are no daemon of this worktree (invalid)', () => {
    expect(isBuildDaemon('node', TREE)).toBe(false);
    expect(isBuildDaemon('node build.js', TREE)).toBe(false);
    expect(isBuildDaemon('node nx/daemon/server.js', TREE)).toBe(false);
    expect(isBuildDaemon(`node ${PNPM_SCRIPT.replace('red-12', 'red-13')}`, TREE)).toBe(false);
    expect(isBuildDaemon(`node ${PNPM_SCRIPT.replace('red-12', 'red-12-2')}`, TREE)).toBe(false);
    expect(isBuildDaemon(`vim ${TREE}/notes/nx/daemon/server/start.js`, TREE)).toBe(false);
    expect(isBuildDaemon(`node /main/node_modules/nx/dist/src/daemon/server/start.js`, TREE)).toBe(
      false,
    );
    expect(isBuildDaemon(`tail -f ${PNPM_SCRIPT}.log`, TREE)).toBe(false);
  });

  it('[ADWT-82] an empty worktree name and a command line that is empty are no daemon (exceptional)', () => {
    expect(isBuildDaemon(`node ${PNPM_SCRIPT}`, '')).toBe(false);
    expect(isBuildDaemon('', TREE)).toBe(false);
  });
});
