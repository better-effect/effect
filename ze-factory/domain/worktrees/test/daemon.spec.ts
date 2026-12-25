import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { fakeExec, fakeGit } from '@better-effect/zf-testkit';
import type { ExecOutput } from '@better-effect/zf-ports';
import type { ExecRule } from '@better-effect/zf-testkit';
import { isBuildDaemon, stopBuildDaemons } from '../src/daemon.ts';

const TREE = '/main/.worktrees/red-12';
const PNPM_SCRIPT = `${TREE}/node_modules/.pnpm/nx@24.0.6/node_modules/nx/dist/src/daemon/server/start.js`;
const PLAIN_SCRIPT = `${TREE}/node_modules/nx/src/daemon/server/start.js`;

describe('build daemon: unit tests generated from this BDD description: Given the full command line of a process that works in a worktree, When the runner asks whether it is the build daemon of that worktree, Then only a command line that starts node, with option words only, on the nx daemon server script under the node_modules of that same worktree is the daemon, and any other command, another worktree, a look-alike path or an empty worktree name is not (ADWT-80)', () => {
  it('[ADWT-80] the command line of the nx daemon server script under the node_modules of the worktree is the daemon, in the pnpm layout and in the plain layout (valid)', () => {
    expect(isBuildDaemon(`/usr/local/bin/node ${PNPM_SCRIPT}`, TREE)).toBe(true);
    expect(isBuildDaemon(`node ${PLAIN_SCRIPT}`, TREE)).toBe(true);
    expect(
      isBuildDaemon(`node --max-old-space-size=4096 --trace-warnings ${PNPM_SCRIPT}`, TREE),
    ).toBe(true);
    expect(isBuildDaemon(`/opt/node/bin/node ${PNPM_SCRIPT} --port 1`, TREE)).toBe(true);
  });

  it('[ADWT-96] an editor, a pager, a tail, a sed or a bare script path that only names the daemon script as an argument is no daemon (invalid)', () => {
    for (const program of ['vim', 'less', 'tail -f', 'sed -n 1p', 'cat', 'nodemon', '/bin/nodex']) {
      expect(isBuildDaemon(`${program} ${PNPM_SCRIPT}`, TREE), program).toBe(false);
    }
    expect(isBuildDaemon(PNPM_SCRIPT, TREE)).toBe(false);
    expect(isBuildDaemon(`node other.js ${PNPM_SCRIPT}`, TREE)).toBe(false);
    expect(isBuildDaemon(`node ${PNPM_SCRIPT}.log`, TREE)).toBe(false);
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

const DAEMON_LINE = `/usr/local/bin/node ${PNPM_SCRIPT}`;

async function stopped(fresh: Partial<ExecOutput> | 'not-installed') {
  const rules: ExecRule[] =
    fresh === 'not-installed'
      ? [{ match: ['kill'] }]
      : [{ match: ['ps', '-o', 'args=', '-p', '77'], output: fresh }, { match: ['kill'] }];
  const exec = fakeExec(rules);
  const git = fakeGit({ processes: { [TREE]: [{ pid: 77, command: DAEMON_LINE }] } });
  await run(stopBuildDaemons(git, exec, TREE));
  return exec.calls.map((call) => [call.command, ...call.args].join(' '));
}

describe('stop build daemons: unit tests generated from this BDD description: Given a process list that shows the build daemon of a worktree, When the runner stops the daemons of that worktree, Then it reads the command line of the pid again right before the signal and signals the pid only when that fresh line is still the daemon of the same worktree, so that a pid the system gave to another program in between is never signalled (ADWT-104, ADWT-105, ADWT-106)', () => {
  it('[ADWT-104] the pid whose fresh command line is still the daemon of the worktree gets one SIGTERM, after the fresh read (valid)', async () => {
    expect(await stopped({ code: 0, stdout: `${DAEMON_LINE}\n` })).toStrictEqual([
      'ps -o args= -p 77',
      'kill -TERM 77',
    ]);
  });

  it('[ADWT-105] a pid whose fresh command line is another program, is gone, or cannot be read gets no signal (invalid)', async () => {
    const reused = await stopped({ code: 0, stdout: `vim ${PNPM_SCRIPT}\n` });
    expect(reused).toStrictEqual(['ps -o args= -p 77']);
    const gone = await stopped({ code: 1, stdout: '' });
    expect(gone).toStrictEqual(['ps -o args= -p 77']);
    const broken = await stopped({ code: 2, stdout: '', stderr: 'ps: broken' });
    expect(broken).toStrictEqual(['ps -o args= -p 77']);
    const other = await stopped({
      code: 0,
      stdout: `node ${PNPM_SCRIPT.replace('red-12', 'red-13')}\n`,
    });
    expect(other).toStrictEqual(['ps -o args= -p 77']);
  });

  it('[ADWT-106] a ps that cannot start gives no signal, and a process list that is empty runs no command (exceptional)', async () => {
    expect(await stopped('not-installed')).toStrictEqual(['ps -o args= -p 77']);
    const exec = fakeExec([{ match: ['kill'] }]);
    await run(stopBuildDaemons(fakeGit({}), exec, TREE));
    expect(exec.calls).toStrictEqual([]);
  });
});
