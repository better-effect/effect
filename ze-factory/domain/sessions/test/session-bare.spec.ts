import { ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { HarnessID } from '@better-effect/zf-model';
import { sampleSlot, sampleState } from '@better-effect/zf-testkit';
import type { BareFound, HarnessPlugin } from '@better-effect/zf-harness-contract';
import { BARE_FAILED_EVENT, BARE_FOUND_EVENT, bareWords } from '../src/session-bare.ts';
import { booted, harnessLine } from '../src/session-boot.ts';
import type { BootInput } from '../src/session-boot.ts';
import { shellQuote } from '../src/session-env.ts';
import type { Rig, WrapCore } from '../src/testkit/session-kit.ts';
import { callsOf, drive, RIG_PLACE, SERVER } from '../src/testkit/session-kit.ts';
import { dialogRig } from './support/dialog-rig.ts';

const FIRST = 'mbp-worker-1';
const INPUT: BootInput = {
  slot: FIRST,
  harness: 'claude',
  model: 'claude-sonnet-5-5',
  place: RIG_PLACE,
};
const FOUND: BareFound = {
  words: [
    '-c',
    'mcp_servers.node_repl.enabled=false',
    '-c',
    'skills.config=[{path="/h/o\'k/SKILL.md"}]',
  ],
  counts: { mcpOff: 1, skillsOff: 1, dropped: 2, capped: 0 },
  failed: undefined,
};
const FAILED: BareFound = { words: [], counts: {}, failed: 'codex mcp list exited with code 1' };

interface Seen {
  readonly inputs: unknown[];
}

function withDiscovery(rig: Rig, found: BareFound | undefined, seen: Seen): Rig {
  const harnessOf = (id: HarnessID): HarnessPlugin | undefined => {
    const plugin = rig.deps.harnessOf(id);
    if (plugin === undefined || found === undefined || id !== 'claude') return plugin;
    const discover =
      (input: unknown): Op<BareFound> =>
      async () => {
        seen.inputs.push(input);
        return Promise.resolve(ok(found));
      };
    return {
      ...plugin,
      session: { ...plugin.session, bare: { ...plugin.session.bare, discover } },
    };
  };
  return { ...rig, deps: { ...rig.deps, harnessOf } };
}

function shellRig(wrap?: WrapCore): Rig {
  return dialogRig({
    state: sampleState({ slots: [sampleSlot()] }),
    core: { coreId: SERVER, terminals: [{ name: FIRST, address: 't1' }] },
    ...(wrap === undefined ? {} : { wrap }),
  });
}

function typedLines(rig: Rig): readonly string[] {
  return callsOf(rig.core, 'send')
    .map((args) => String(args[1]))
    .filter((text) => text.startsWith('/bin/sh -c ') && text.includes("'claude'"));
}

describe('session bare discovery: unit tests generated from this BDD description: Given a harness with and without a discovery member of its bare part, When the session start builds the harness line, Then the discovered words are appended after the start command and the bare words and one event with the counts only is logged (SBD-01), a failed discovery gives the static words and one failure event with the first error line (SBD-02), a harness with no discovery gives no word and no event (SBD-03), the typed line holds each discovered word in single quotes, even a word with a single quote, and the discovery gets the model, the slot and the place (SBD-04), a failed discovery types the static line (SBD-05), and a harness that exits at once is found by the same line that was typed (SBD-06)', () => {
  it('[SBD-01] the found words are returned and one event with the counts only is logged (valid)', async () => {
    const seen: Seen = { inputs: [] };
    const rig = withDiscovery(shellRig(), FOUND, seen);
    const words = await run(bareWords(rig.deps, INPUT));
    expect(words).toStrictEqual({ kind: 'ok', value: FOUND.words });
    expect(rig.log.events).toStrictEqual([
      {
        slot: FIRST,
        event: BARE_FOUND_EVENT,
        detail: { harness: 'claude', mcpOff: 1, skillsOff: 1, dropped: 2, capped: 0 },
      },
    ]);
    expect(JSON.stringify(rig.log.events)).not.toContain('node_repl');
  });

  it('[SBD-02] a failed discovery gives no word and one failure event with the first error line (invalid)', async () => {
    const rig = withDiscovery(shellRig(), FAILED, { inputs: [] });
    expect(await run(bareWords(rig.deps, INPUT))).toStrictEqual({ kind: 'ok', value: [] });
    expect(rig.log.events).toStrictEqual([
      {
        slot: FIRST,
        event: BARE_FAILED_EVENT,
        detail: { harness: 'claude', why: 'codex mcp list exited with code 1' },
      },
    ]);
  });

  it('[SBD-03] a harness with no discovery or an unregistered harness gives no word and no event (exceptional)', async () => {
    const rig = shellRig();
    expect(await run(bareWords(rig.deps, INPUT))).toStrictEqual({ kind: 'ok', value: [] });
    const unknown = shellRig();
    const lost = { ...INPUT, harness: 'codex' as const };
    expect(
      await run(bareWords({ ...unknown.deps, harnessOf: () => undefined }, lost)),
    ).toStrictEqual({ kind: 'ok', value: [] });
    expect(rig.log.events).toStrictEqual([]);
    expect(unknown.log.events).toStrictEqual([]);
  });

  it('[SBD-04] the typed line holds each discovered word in single quotes and the discovery gets the model, the slot and the place (valid)', async () => {
    const seen: Seen = { inputs: [] };
    const rig = withDiscovery(shellRig(), FOUND, seen);
    const result = await drive(booted(rig.deps, INPUT)({}), rig.clock);
    expect(result).toStrictEqual({ kind: 'ok', value: { go: true } });
    const quoted = FOUND.words.map((word) => shellQuote(word, 'posix')).join(' ');
    const [line] = typedLines(rig);
    expect(line?.endsWith(quoted)).toBe(true);
    expect(line).toContain(`'skills.config=[{path="/h/o'\\''k/SKILL.md"}]'`);
    expect(line).toBe(harnessLine(rig.deps, INPUT, FOUND.words));
    expect(seen.inputs).toStrictEqual([{ model: INPUT.model, slot: FIRST, place: RIG_PLACE }]);
    expect(harnessLine(rig.deps, INPUT)).not.toBe(line);
  });

  it('[SBD-05] a failed discovery types the static line and logs the failure once (invalid)', async () => {
    const rig = withDiscovery(shellRig(), FAILED, { inputs: [] });
    await drive(booted(rig.deps, INPUT)({}), rig.clock);
    expect(typedLines(rig)).toStrictEqual([harnessLine(rig.deps, INPUT)]);
    expect(rig.log.events.filter((event) => event.event === BARE_FAILED_EVENT)).toHaveLength(1);
    expect(rig.log.events.filter((event) => event.event === BARE_FOUND_EVENT)).toHaveLength(0);
  });

  it('[SBD-06] a harness that exits at once is found by the line with the discovered words (exceptional)', async () => {
    const boom = 'Error: unknown configuration key';
    const wrap: WrapCore = (base) => ({
      ...base,
      send: (name, text) => async (ctx) => {
        const sent = await base.send(name, text)(ctx);
        if (text.startsWith('/bin/sh -c ') && text.includes("'claude'")) {
          base.exitHarness(name);
          base.setScreen(name, `$ ${text}\n${boom}\n$ `);
        }
        return sent;
      },
    });
    const rig = withDiscovery(shellRig(wrap), FOUND, { inputs: [] });
    const result = await drive(booted(rig.deps, INPUT)({}), rig.clock);
    expect(result).toMatchObject({ kind: 'ok', value: { go: false, result: { why: boom } } });
    expect(rig.log.events.map((event) => event.event)).toContain('start-exited');
  });
});
