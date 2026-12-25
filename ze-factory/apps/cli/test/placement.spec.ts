import { unreachable } from '@better-effect/core';
import { run as runOp } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { corePort, herdrHost } from '@better-effect/zf-session-host-herdr';
import { UsageError } from '@better-effect/zf-model';
import { parseFlags } from '../src/flags.ts';
import type { Answer } from '@better-effect/zf-model';
import { ensureSlots, repositorySpace, runnerPlacement } from '@better-effect/zf-sessions';
import {
  result,
  scriptedCore,
  KNOWN_PROGRAMS,
  sampleAnswer,
  sampleFlags,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import { fakeSessionHost } from '@better-effect/zf-testkit';
import type { Rig, RigOptions } from '@better-effect/zf-sessions/testkit';
import {
  callsOf,
  drive,
  failing,
  SERVER,
  sessionRig,
  valueOf,
} from '@better-effect/zf-sessions/testkit';

const FIRST = 'mbp-worker-1';
const SONNET = 'claude-sonnet-5-5';

function answerOf(): Answer {
  return sampleAnswer({ lines: [{ harness: 'claude', model: SONNET, workers: 1 }] });
}

async function ensure(rig: Rig) {
  return drive(ensureSlots(rig.deps, { answer: answerOf(), coreId: SERVER })({}), rig.clock);
}

function withTerminal(space: string | undefined, over: Partial<RigOptions> = {}): Rig {
  return sessionRig({
    state: sampleState({ slots: [sampleSlot()] }),
    core: {
      coreId: SERVER,
      terminals: [
        { name: FIRST, address: 't1', ...(space === undefined ? {} : { placement: space }) },
      ],
    },
    ...over,
  });
}

function placeCalls(rig: Rig): readonly (readonly unknown[])[] {
  return callsOf(rig.core, 'place');
}

async function placementOf(rig: Rig, name: string): Promise<string | undefined> {
  return valueOf(await runOp(rig.core.placementOf(name)));
}

describe("space: unit tests generated from this BDD description: Given a Herdr space that a person names with --space, with AGENT_DIRECTOR_SPACE, or through the terminal that runs the director, When the sessions are opened or reused, Then every slot terminal that the director opens carries the label herdr.space with the id, a reused terminal gets the label repaired when it is missing or differs, a terminal that is not the director's is never labelled, no label is written when no space is known, and the summary says whether the sessions show as tabs or stay hidden", () => {
  it('[ADSP-01] --space takes an id, nothing gives no space, and an empty word, a word with a space and a missing value are usage errors (valid, invalid)', () => {
    expect(
      parseFlags(['--space', 'sp-7']).kind === 'ok' ? parseFlags(['--space', 'sp-7']) : undefined,
    ).toMatchObject({
      value: { placement: 'sp-7' },
    });
    expect(parseFlags([])).toMatchObject({ value: { placement: undefined } });
    for (const args of [['--space', ''], ['--space', 'a b'], ['--space', '-x'], ['--space']]) {
      const parsed = parseFlags(args);
      expect(parsed.kind).toBe('failure');
      expect(parsed.kind === 'failure' ? parsed.error : undefined).toBeInstanceOf(UsageError);
    }
    const bad = parseFlags(['--space', 'a b']);
    expect(bad.kind === 'failure' ? bad.error.message : '').toBe('--space needs the id of a space');
  });

  it('[ADSP-02] the flag wins over the variable, the variable over the terminal, and a blank variable counts as none (valid)', async () => {
    const core = fakeSessionHost({
      coreId: SERVER,
      terminals: [{ name: 'term-9', placement: 'from-terminal' }],
    });
    const env = { AGENT_DIRECTOR_SPACE: 'from-env', HC_TERMINAL_ID: 'term-9' };
    const flagged = sampleFlags({ placement: 'from-flag' });
    expect(
      valueOf(await runOp(runnerPlacement({ flags: flagged, env, core, host: herdrHost }))),
    ).toBe('from-flag');
    expect(
      valueOf(await runOp(runnerPlacement({ flags: sampleFlags(), env, core, host: herdrHost }))),
    ).toBe('from-env');
    expect(core.calls).toHaveLength(0);
    const blank = { AGENT_DIRECTOR_SPACE: '  ', HC_TERMINAL_ID: 'term-9' };
    expect(
      valueOf(
        await runOp(runnerPlacement({ flags: sampleFlags(), env: blank, core, host: herdrHost })),
      ),
    ).toBe('from-terminal');
  });

  it('[ADSP-03] with neither flag nor variable the space is the herdr.space label of the terminal in HC_TERMINAL_ID; no label, no terminal, an unreadable terminal and a dry run give no space (valid, invalid, exceptional)', async () => {
    const core = fakeSessionHost({
      coreId: SERVER,
      terminals: [{ name: 'term-9', placement: 'sp3' }, { name: 'bare' }],
    });
    const space = async (env: Readonly<Record<string, string | undefined>>, dryRun = false) =>
      valueOf(
        await runOp(
          runnerPlacement({ flags: sampleFlags({ dryRun }), env, core, host: herdrHost }),
        ),
      );
    expect(await space({ HC_TERMINAL_ID: 'term-9' })).toBe('sp3');
    expect(await space({ HC_TERMINAL_ID: 'bare' })).toBeUndefined();
    expect(await space({ HC_TERMINAL_ID: 'missing' })).toBeUndefined();
    expect(await space({})).toBeUndefined();
    expect(await space({ HC_TERMINAL_ID: ' ' })).toBeUndefined();
    const before = core.calls.length;
    expect(await space({ HC_TERMINAL_ID: 'term-9' }, true)).toBeUndefined();
    expect(core.calls).toHaveLength(before);
    const broken = fakeSessionHost({
      coreId: SERVER,
      terminals: [{ name: 'term-9', placement: 'sp3' }],
    });
    broken.failNext('placementOf', 'no-answer');
    expect(
      valueOf(
        await runOp(
          runnerPlacement({
            flags: sampleFlags(),
            env: { HC_TERMINAL_ID: 'term-9' },
            core: broken,
            host: herdrHost,
          }),
        ),
      ),
    ).toBeUndefined();
  });

  it('[ADSP-04] the adapter opens the terminal with the herdr.space label next to the labels of the director, and with no label when no space is known (valid)', async () => {
    const scripted = scriptedCore(() => result({ name: 's1', address: 't1' }));
    const port = corePort({
      command: ['hc'],
      exec: scripted.exec,
      harnessOf: KNOWN_PROGRAMS,
      instance: 'test-instance',
    });
    const base = { name: 's1', cwd: '/repo', shell: 'zsh', where: 's1 model' };
    await runOp(port.open({ ...base, placement: 'sp9' }));
    await runOp(port.open(base));
    await runOp(port.open({ ...base, placement: undefined }));
    const labels = scripted.sent.map((line) => line.params['labels']);
    expect(labels).toStrictEqual([
      {
        ad: 'agent-director',
        'ad-instance': 'test-instance',
        'ad-slot': 's1',
        'ad-summary': 'free',
        where: 's1 model',
        'herdr.space': 'sp9',
      },
      ...[0, 1].map(() => ({
        ad: 'agent-director',
        'ad-instance': 'test-instance',
        'ad-slot': 's1',
        'ad-summary': 'free',
        where: 's1 model',
      })),
    ]);
  });

  it('[ADSP-05] the adapter reads the labels of a terminal with terminal.get, with no label guard, and an error stays an error (valid, invalid)', async () => {
    const scripted = scriptedCore(() =>
      result({ name: 'x', address: 't4', labels: { 'herdr.space': 'sp2', n: 3 } }),
    );
    const port = corePort({
      command: ['hc'],
      exec: scripted.exec,
      harnessOf: KNOWN_PROGRAMS,
      instance: 'test-instance',
    });
    expect(valueOf(await runOp(port.terminalLabels('t4')))).toStrictEqual({ 'herdr.space': 'sp2' });
    expect(scripted.sent.map((line) => [line.method, line.params])).toStrictEqual([
      ['terminal.get', { terminal: 't4' }],
    ]);
    const down = corePort({
      command: ['hc'],
      exec: scriptedCore(() => ({ kind: 'exec-error', reason: 'timeout' })).exec,
      harnessOf: KNOWN_PROGRAMS,
      instance: 'test-instance',
    });
    const failed = await runOp(down.terminalLabels('t4'));
    expect(failed.kind === 'failure' ? failed.error.code : unreachable('no failure')).toBe(
      'no-answer',
    );
  });

  it('[ADSP-06] a new slot terminal is opened with the space, and carries the herdr.space label (valid)', async () => {
    const rig = sessionRig({ placement: 'sp1' });
    await ensure(rig);
    expect(callsOf(rig.core, 'open')).toHaveLength(1);
    expect(callsOf(rig.core, 'open')[0]).toMatchObject([{ name: FIRST, placement: 'sp1' }]);
    expect(await placementOf(rig, FIRST)).toBe('sp1');
    expect(rig.core.labelsOf(FIRST)?.['ad']).toBe('agent-director');
    expect(placeCalls(rig)).toStrictEqual([]);
  });

  it('[ADSP-07] a reused terminal with no label or another label gets the label repaired, with one event; the right label writes nothing (valid)', async () => {
    const missing = withTerminal(undefined, { placement: 'sp1' });
    await ensure(missing);
    expect(placeCalls(missing)).toStrictEqual([[FIRST, 'sp1']]);
    expect(await placementOf(missing, FIRST)).toBe('sp1');
    expect(missing.log.events.filter((event) => event.event === 'space-label-set')).toHaveLength(1);
    const other = withTerminal('old', { placement: 'sp1' });
    await ensure(other);
    expect(await placementOf(other, FIRST)).toBe('sp1');
    const right = withTerminal('sp1', { placement: 'sp1' });
    await ensure(right);
    expect(placeCalls(right)).toStrictEqual([]);
    expect(right.log.events.some((event) => event.event.startsWith('space-label'))).toBe(false);
  });

  it('[ADSP-08] a refused repair is logged and the slot still starts (exceptional)', async () => {
    const rig = withTerminal(undefined, {
      placement: 'sp1',
      wrap: (base) => ({ ...base, place: () => failing('unavailable') }),
    });
    const report = valueOf(await ensure(rig));
    expect(report?.reports[0]?.start).toBe('ready');
    const event = rig.log.events.find((entry) => entry.event === 'space-label-failed');
    expect(event?.detail).toStrictEqual({ code: 'unavailable', space: 'sp1' });
  });

  it('[ADSP-09] no known space opens and reuses with no herdr.space label, and leaves a label that a person set (invalid)', async () => {
    const fresh = sessionRig();
    await ensure(fresh);
    expect(callsOf(fresh.core, 'open')[0]).toStrictEqual([
      { name: FIRST, cwd: '/work/effect', shell: '/bin/zsh', where: `${FIRST} ${SONNET}` },
    ]);
    expect(await placementOf(fresh, FIRST)).toBeUndefined();
    const kept = withTerminal('by-hand');
    await ensure(kept);
    expect(placeCalls(kept)).toStrictEqual([]);
    expect(await placementOf(kept, FIRST)).toBe('by-hand');
  });

  it("[ADSP-10] a terminal with the name of a slot that is not the director's gets no label (invalid; safety)", async () => {
    const rig = sessionRig({
      state: sampleState({ slots: [sampleSlot()] }),
      core: { coreId: SERVER, terminals: [{ name: FIRST, address: 't1', ours: false }] },
      placement: 'sp1',
    });
    const report = valueOf(await ensure(rig));
    expect(report?.reports[0]?.start).toBe('needs-person');
    expect(callsOf(rig.core, 'label')).toHaveLength(0);
    expect(placeCalls(rig)).toHaveLength(0);
  });

  it('[ADSP-12] with no flag, no variable and no space of the terminal, the space is the name of the repository; a named space wins, and a dry run or a name that is no id gives none (valid, invalid)', async () => {
    const core = fakeSessionHost({
      coreId: SERVER,
      terminals: [{ name: 'term-9', placement: 'sp3' }, { name: 'bare' }],
    });
    const space = async (
      env: Readonly<Record<string, string | undefined>>,
      repository: string,
      dryRun = false,
    ) =>
      valueOf(
        await runOp(
          runnerPlacement({
            flags: sampleFlags({ dryRun }),
            env,
            core,
            host: herdrHost,
            repository,
          }),
        ),
      );
    expect(await space({}, 'better-effect/effect')).toBe('effect');
    expect(await space({ HC_TERMINAL_ID: 'bare' }, 'better-effect/effect')).toBe('effect');
    expect(await space({ HC_TERMINAL_ID: 'missing' }, 'better-effect/effect')).toBe('effect');
    expect(await space({ HC_TERMINAL_ID: 'term-9' }, 'better-effect/effect')).toBe('sp3');
    expect(await space({ AGENT_DIRECTOR_SPACE: 'named' }, 'better-effect/effect')).toBe('named');
    expect(await space({}, 'better-effect/effect', true)).toBeUndefined();
    expect(await space({}, 'owner/')).toBeUndefined();
    expect(repositorySpace('owner/my repo')).toBeUndefined();
    expect(repositorySpace('owner/-x')).toBeUndefined();
    expect(repositorySpace(undefined)).toBeUndefined();
    expect(repositorySpace('solo')).toBe('solo');
  });

  it('[ADSP-11] the line of the space names the id when known and names --space when not (valid, invalid)', () => {
    const line = herdrHost.texts.placementLine;
    expect(line('sp7')).toBe('Herdr window: each session shows as a tab in the space sp7.');
    expect(line(undefined)).toBe(
      'Herdr window: the sessions stay hidden. Give --space <id> to show each one as a tab.',
    );
  });
});
