import { panic } from '@better-effect/core';
import { cancellation } from '@better-effect/kernel/internal';
import { describe, expect, it } from '@rstest/core';
import { chooseAgent } from '../src/check/fix-agent.ts';
import type { HarnessName } from '../src/polish.ts';
import { launcherFor } from '../src/polish/launchers.ts';
import type { Exec } from '../src/ports.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { valueOfOp } from './support/op-value.ts';

const REPO = '/work/my checkout';
const BATCH = 'src/a.ts:1 "--full-auto"\r\n--full-auto';
const REQUEST = Object.freeze({ batch: BATCH, repo: REPO, round: 3 });

const promptFor = (round: number): string =>
  'You are fixing findings reported by `better-effect check` in this repository. ' +
  'Fix as many of the findings below as you can, editing source files only. ' +
  'Rules: never weaken, skip, rename or delete a test or an assertion, never loosen a matcher, ' +
  'and never edit anything under the be-migration report folder.' +
  `\n\nRound ${String(round)}. Findings:\n${BATCH}`;

const DEFAULTS: readonly (readonly [HarnessName, string, readonly string[]])[] = [
  ['claude-code', 'claude', ['-p', '--permission-mode', 'acceptEdits']],
  ['codex', 'codex', ['exec', '--full-auto']],
  ['cursor', 'cursor-agent', ['-p', '--force']],
  ['gemini', 'gemini', ['-p', '--approval-mode', 'auto_edit']],
];

describe('launcher arguments', () => {
  it('[LARG-1] fix passes each complete prompt once and runs exactly the returned arguments', async () => {
    const world = fakeWorld();
    const prompts: string[] = [];
    const custom = launcherFor('codex', world.ports, (prompt) => {
      prompts.push(prompt);
      return ['exec', '--custom', prompt, '--full-auto'];
    });
    const standard = launcherFor('codex', world.ports);
    await custom.version();
    expect(prompts).toStrictEqual([]);
    await custom.fix(REQUEST);
    await custom.fix({ ...REQUEST, round: 7 });
    expect(prompts).toStrictEqual([promptFor(3), promptFor(7)]);
    expect(world.execCalls).toStrictEqual([
      { command: 'codex', cwd: '.', args: ['--version'] },
      { command: 'codex', cwd: REPO, args: ['exec', '--custom', promptFor(3), '--full-auto'] },
      { command: 'codex', cwd: REPO, args: ['exec', '--custom', promptFor(7), '--full-auto'] },
    ]);
    expect(custom.promptHash).toBe(standard.promptHash);
    expect(custom.promptFile).toBe(standard.promptFile);
  });

  it('[LARG-2] a failed argument builder rejects the fix before exec', async () => {
    const world = fakeWorld();
    const error = new Error('cannot build arguments');
    const custom = launcherFor('codex', world.ports, () => panic(error));
    await expect(custom.fix(REQUEST)).rejects.toBe(error);
    expect(world.execCalls).toStrictEqual([]);
  });

  it('[LARG-3] the selected Codex receives the fix signal and the sandbox arguments', async () => {
    const world = fakeWorld({ files: { '/bin/codex': '' } });
    const received: (AbortSignal | undefined)[] = [];
    const exec: Exec = {
      run: async (command, args, cwd, options) => {
        received.push(options?.signal);
        return world.ports.exec.run(command, args, cwd, options);
      },
    };
    const ports = { ...world.ports, exec };
    const { harness } = await valueOfOp(chooseAgent('codex', ports, { env: { PATH: '/bin' } }));
    const { signal } = cancellation();
    await harness?.fix({ ...REQUEST, signal });
    expect(world.execCalls).toStrictEqual([
      {
        command: 'codex',
        cwd: REPO,
        args: ['exec', '--sandbox', 'workspace-write', promptFor(3)],
      },
    ]);
    expect(received).toHaveLength(1);
    expect(received[0]).toBe(signal);
  });

  it('[LARG-4] [regression] an explicit undefined keeps the default arguments of each harness', async () => {
    const world = fakeWorld();
    for (const [name] of DEFAULTS) {
      await launcherFor(name, world.ports, undefined).fix(REQUEST);
    }
    expect(world.execCalls).toStrictEqual(
      DEFAULTS.map(([, command, flags]) => ({
        command,
        cwd: REPO,
        args: [...flags, promptFor(3)],
      })),
    );
  });
});
