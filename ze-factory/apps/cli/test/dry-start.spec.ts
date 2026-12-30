import { describe, expect, it } from '@rstest/core';
import { ok, run } from '@better-effect/kernel';
import { RUN_FILES, StateError } from '@better-effect/zf-model';
import type { DirectorState, SlotRecord } from '@better-effect/zf-model';
import {
  fakeFiles,
  sampleConfig,
  sampleOrder,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import type { FakeFiles } from '@better-effect/zf-testkit';
import { dryStartLine } from '../src/cli-modes.ts';
import { CONFIG_FILE, filesOf as processFiles, started } from './support/start-rig.ts';
import type { Started } from './support/start-rig.ts';

const PID = 777;
const RUN = sampleRun({ issue: 7 });
const ORDER_FILE = `${RUN.runDir}/${RUN_FILES.order}`;
const ORDER = JSON.stringify(sampleOrder());

function slotOf(promptSentAt: string | null): SlotRecord {
  return sampleSlot({ phase: 'running', run: { ...RUN, promptSentAt } });
}

function filesOf(state: DirectorState, texts: Readonly<Record<string, string>>): FakeFiles {
  return fakeFiles({ lockPid: PID, state, texts });
}

async function asked(
  files: FakeFiles,
  args: readonly string[] = [],
): Promise<{ readonly end: Started; readonly woken: readonly number[] }> {
  const woken: number[] = [];
  const end = await started(['--stop', 'resume', ...args], [], {
    files,
    wake: (pid) => {
      woken.push(pid);
    },
  });
  return { end, woken };
}

async function refused(files: FakeFiles, args?: readonly string[]): Promise<readonly string[]> {
  const { end, woken } = await asked(files, args);
  expect(end.result).toStrictEqual({ kind: 'ok', value: { kind: 'done', code: 1 } });
  expect(woken).toStrictEqual([]);
  expect(await run(files.stop.read())).toStrictEqual({ kind: 'ok', value: undefined });
  expect(end.prompter.said[0]).toBe(dryStartLine(PID));
  return end.prompter.said.slice(1);
}

describe('dry start before a resume stop: unit tests generated from this BDD description: Given a live runner with runs in flight, When --stop resume runs with the code on disk, Then it stops the runner only when that code decodes the state and each live work order (RSM-39); When a work order or the config file is not valid, Then nothing is stopped and the lines say why (RSM-40); When the state cannot be read or the work order of a started run is missing, Then nothing is stopped, while a run with no prompt needs no work order (RSM-41)', () => {
  it('[RSM-39] a state and a work order that decode let the stop go (valid)', async () => {
    const files = filesOf(sampleState({ slots: [slotOf('2026-12-18T09:00:00Z')] }), {
      [ORDER_FILE]: ORDER,
    });
    const { end, woken } = await asked(files);
    expect(end.result).toStrictEqual({ kind: 'ok', value: { kind: 'done', code: 0 } });
    expect(woken).toStrictEqual([PID]);
    expect(await run(files.stop.read())).toStrictEqual({ kind: 'ok', value: 'resume flag\n' });
  });

  it('[RSM-40] a work order or a config that the new code refuses stops nothing and is named (invalid)', async () => {
    const state = sampleState({ slots: [slotOf('2026-12-18T09:00:00Z')] });
    const orders = await refused(filesOf(state, { [ORDER_FILE]: '{"version":99}' }));
    expect(orders).toStrictEqual(['  the run of #7: the new code cannot read its work order']);
    const config = await refused(filesOf(state, { [ORDER_FILE]: ORDER, [CONFIG_FILE]: '{}' }), [
      '--config',
      CONFIG_FILE,
    ]);
    expect(config).toHaveLength(1);
  });

  it('[RSM-41] a missing work order refuses a started run only, and a state that cannot be read refuses the stop (exceptional)', async () => {
    const lines = await refused(
      filesOf(sampleState({ slots: [slotOf('2026-12-18T09:00:00Z')] }), {}),
    );
    expect(lines).toStrictEqual(['  the run of #7: its work order is missing']);
    const waiting = await asked(filesOf(sampleState({ slots: [slotOf(null)] }), {}));
    expect(waiting.woken).toStrictEqual([PID]);
    const base = filesOf(sampleState(), {});
    const broken: FakeFiles = {
      ...base,
      state: {
        ...base.state,
        read: () => async () =>
          Promise.resolve({
            kind: 'failure',
            error: new StateError({
              message: 'state.json: a newer version',
              file: 'state.json',
              problems: [],
            }),
          }),
      },
    };
    expect(await refused(broken)).toStrictEqual(['  state.json: a newer version']);
  });

  it('[ADSU-41] --dry-start with no live runner names a work order that does not decode and a missing process file, exits 1 and writes no stop file; a run flag beside it is refused (valid, invalid, exceptional)', async () => {
    const state = sampleState({ slots: [slotOf('2026-12-18T09:00:00Z')] });
    const files = filesOf(state, { [ORDER_FILE]: '{"version":99}' });
    const end = await started(['--dry-start', '--config', CONFIG_FILE], [], { files });
    expect(end.result).toStrictEqual({ kind: 'ok', value: { kind: 'done', code: 1 } });
    expect(end.prompter.said).toContain(
      'dry-start: the run of #7: the new code cannot read its work order',
    );
    expect(await run(files.stop.read())).toStrictEqual({ kind: 'ok', value: undefined });
    const none = await started(['--dry-start'], [], { files });
    expect(none.prompter.said.some((line) => line.includes('--config is missing'))).toBe(true);
    const mixed = await started(['--dry-start', '--once'], [], { files });
    expect(mixed.result.kind).toBe('failure');
  });

  it('[ADSU-42] --dry-start says what the App login can do, a refused App is a problem, an App that was not checked is none, and no App is not asked (valid, invalid, exceptional)', async () => {
    const app = { appId: 11, installationId: 22, privateKeyFile: '/keys/app.pem' };
    const github = { app, actsFor: { 'runner-app[bot]': 'octo' } };
    const ask = async (
      kind: 'ok' | 'refused' | 'unchecked',
      config: object,
    ): Promise<{ readonly end: Started; readonly asked: readonly string[] }> => {
      const files = processFiles({
        [CONFIG_FILE]: JSON.stringify({ ...sampleConfig(), ...config }),
      });
      const checked: string[] = [];
      const end = await started(['--dry-start', '--config', CONFIG_FILE], [], {
        files,
        checkApp: (repository) => {
          checked.push(repository);
          return async () => Promise.resolve(ok({ kind, lines: [`GitHub App: ${kind}`] }));
        },
      });
      return { end, asked: checked };
    };
    const fine = await ask('ok', { github });
    expect(fine.end.prompter.said).toContain('GitHub App: ok');
    const problemsOf = (end: Started): readonly string[] =>
      end.prompter.said.filter((line) => line.includes('dry-start: GitHub App'));
    expect(problemsOf(fine.end)).toStrictEqual([]);
    expect(fine.asked).toHaveLength(1);
    const refusedApp = await ask('refused', { github });
    expect(refusedApp.end.result).toStrictEqual({ kind: 'ok', value: { kind: 'done', code: 1 } });
    expect(refusedApp.end.prompter.said).toContain('dry-start: GitHub App: refused');
    const away = await ask('unchecked', { github });
    expect(away.end.prompter.said).toContain('GitHub App: unchecked');
    expect(problemsOf(away.end)).toStrictEqual([]);
    expect((await ask('ok', {})).asked).toStrictEqual([]);
  });
});
