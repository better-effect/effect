import { describe, expect, it } from '@rstest/core';
import {
  CORE_FIELDS,
  CORE_METHODS,
  decodeFailure,
  decodeReply,
  statusOf,
  toAgent,
  toForeground,
  toPlace,
  toRead,
  toTerminalRow,
} from '../src/core-decode.ts';
import { isNotFound, isShellName } from '@better-effect/zf-session-host-contract';
import type { ProgramLookup } from '@better-effect/zf-session-host-contract';
import { KNOWN_PROGRAMS } from '@better-effect/zf-testkit';

const live = (overrides: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> => ({
  name: 's1',
  address: 't1',
  state: 'live',
  labels: {},
  foreground: { pid: 1, name: 'claude', argv: ['claude'], cwd: '/r' },
  status: { state: 'idle' },
  turn: 2,
  ...overrides,
});

describe('herdr-core decoding: unit tests generated from this BDD description: Given the JSON that herdr-core answers with, When the decoder reads a reply, a status, a terminal, a place or a read, Then it keeps what the director needs, maps each status word to one of six, and drops what is not a terminal, and the harness of a program comes from the lookup that the caller gives and from no list of its own (AD-HRC-97, AD-HRC-98, AD-HRC-99), and a live row of the list carries its foreground program (AD-HRC-101)', () => {
  it('[AD-HRC-20] idle, working, done, blocked and error map to themselves, error is no longer a dialog, and null or an unknown word maps to unknown (valid, invalid)', () => {
    for (const word of ['idle', 'working', 'done', 'blocked', 'error']) {
      expect(statusOf({ state: word })).toBe(word);
    }
    expect(statusOf({ state: 'error', msg: 'x' })).toBe('error');
    expect(statusOf(null)).toBe('unknown');
    expect(statusOf(undefined)).toBe('unknown');
    expect(statusOf({ state: 'thinking' })).toBe('unknown');
    expect(statusOf('idle')).toBe('unknown');
  });

  it('[AD-HRC-21] the kind is the basename of foreground.argv[0], else the ad-harness label, else empty (valid, invalid)', () => {
    expect(
      toAgent(live({ foreground: { name: 'codex', argv: ['/x/bin/codex'] } }), KNOWN_PROGRAMS)
        ?.kind,
    ).toBe('codex');
    const named = {
      foreground: { name: 'grok-1.0.116-macos-aarch64', argv: ['/x/grok-1.0.116-macos-aarch64'] },
      labels: { 'ad-harness': 'grok' },
    };
    expect(toAgent(live(named), KNOWN_PROGRAMS)?.kind).toBe('grok');
    expect(
      toAgent(live({ foreground: { name: 'node', argv: ['node'] } }), KNOWN_PROGRAMS)?.kind,
    ).toBe('');
    expect(toAgent(live({ foreground: { name: 'node' } }), KNOWN_PROGRAMS)?.kind).toBe('');
  });

  it('[AD-HRC-22] shell names, also with a leading dash or a folder, are shells, and node is not (valid)', () => {
    expect(isShellName('-zsh')).toBe(true);
    expect(isShellName('/bin/fish')).toBe(true);
    expect(isShellName('bash')).toBe(true);
    expect(isShellName('node')).toBe(false);
    expect(isShellName('')).toBe(false);
    expect(
      toAgent(live({ foreground: { name: '-zsh', argv: ['-zsh'] } }), KNOWN_PROGRAMS),
    ).toBeUndefined();
    expect(toForeground(live({}))).toStrictEqual(['claude']);
    expect(toForeground(live({ foreground: null }))).toBeUndefined();
    expect(toForeground('nope')).toBeUndefined();
  });

  it('[AD-HRC-23] a row with no address or no name is dropped, a finished terminal has no agent, and a non-object is dropped (invalid)', () => {
    expect(toTerminalRow(live({ address: undefined }), KNOWN_PROGRAMS)).toBeUndefined();
    expect(toTerminalRow(live({ name: null }), KNOWN_PROGRAMS)).toBeUndefined();
    expect(toTerminalRow(7, KNOWN_PROGRAMS)).toBeUndefined();
    expect(toTerminalRow(null, KNOWN_PROGRAMS)).toBeUndefined();
    expect(toAgent(live({ state: 'finished', foreground: null }), KNOWN_PROGRAMS)).toBeUndefined();
    expect(toAgent(live({ state: 'finished' }), KNOWN_PROGRAMS)).toBeUndefined();
    expect(toAgent(live({ foreground: null }), KNOWN_PROGRAMS)).toBeUndefined();
    expect(toAgent('nope', KNOWN_PROGRAMS)).toBeUndefined();
    expect(
      toTerminalRow(live({ labels: { ad: 'agent-director', 'ad-slot': 's1' } }), KNOWN_PROGRAMS),
    ).toStrictEqual({
      name: 's1',
      address: 't1',
      ours: true,
      slot: 's1',
      placement: undefined,
      labels: { ad: 'agent-director', 'ad-slot': 's1' },
      foreground: ['claude'],
      agent: { name: 's1', address: 't1', kind: 'claude', status: 'idle', turn: 2 },
    });
    expect(
      toTerminalRow(
        live({ labels: { ad: 'agent-director', 'herdr.space': 'sp4' } }),
        KNOWN_PROGRAMS,
      )?.placement,
    ).toBe('sp4');
    expect(
      toTerminalRow(live({ labels: { ad: 'someone-else', n: 4 } }), KNOWN_PROGRAMS)?.ours,
    ).toBe(false);
    expect(toAgent(live({ turn: undefined, status: null }), KNOWN_PROGRAMS)).toMatchObject({
      turn: 0,
      status: 'unknown',
    });
  });

  it('[AD-HRC-101] a live row carries its foreground program, and a row with no foreground or of a finished terminal carries none (valid, invalid)', () => {
    const shell = live({ foreground: { name: 'zsh', argv: ['/bin/zsh', '-l'] } });
    expect(toTerminalRow(shell, KNOWN_PROGRAMS)).toMatchObject({
      foreground: ['zsh'],
      agent: undefined,
    });
    for (const bare of [live({ foreground: null }), live({ state: 'finished' })]) {
      expect(toTerminalRow(bare, KNOWN_PROGRAMS)).not.toHaveProperty('foreground');
    }
  });

  it('[AD-HRC-96] a terminal that is not live carries the reason of herdr-core, else its state; a live terminal carries none (valid, invalid)', () => {
    expect(
      toTerminalRow(live({ state: 'finished', reason: 'killed' }), KNOWN_PROGRAMS)?.ended,
    ).toBe('killed');
    expect(toTerminalRow(live({ state: 'finished' }), KNOWN_PROGRAMS)?.ended).toBe('finished');
    expect(toTerminalRow(live({ state: 'finished', reason: '' }), KNOWN_PROGRAMS)?.ended).toBe(
      'finished',
    );
    expect(toTerminalRow(live({ state: 'finished', reason: 7 }), KNOWN_PROGRAMS)?.ended).toBe(
      'finished',
    );
    expect(toTerminalRow(live({ reason: 'killed' }), KNOWN_PROGRAMS)).not.toHaveProperty('ended');
    expect(toTerminalRow(live({ state: undefined }), KNOWN_PROGRAMS)).not.toHaveProperty('ended');
  });

  it('[AD-HRC-29] a live terminal with no foreground record and an ad-harness label is an agent of unknown status that carries the label as its kind, and one with no label, a finished state or a blank label is none (valid, invalid, exceptional)', () => {
    const missing = live({ foreground: null, status: { state: 'working' }, turn: 5 });
    const labeled = { ...missing, labels: { 'ad-harness': 'codex' } };
    expect(toAgent(labeled, KNOWN_PROGRAMS)).toStrictEqual({
      name: 's1',
      address: 't1',
      kind: 'codex',
      status: 'unknown',
      turn: 5,
    });
    expect(
      toAgent({ ...labeled, foreground: undefined, turn: undefined }, KNOWN_PROGRAMS),
    ).toMatchObject({
      status: 'unknown',
      turn: 0,
    });
    expect(toAgent(missing, KNOWN_PROGRAMS)).toBeUndefined();
    expect(toAgent({ ...labeled, state: 'finished' }, KNOWN_PROGRAMS)).toBeUndefined();
    expect(toAgent({ ...labeled, labels: { 'ad-harness': '' } }, KNOWN_PROGRAMS)).toBeUndefined();
    expect(toAgent({ ...labeled, name: undefined }, KNOWN_PROGRAMS)).toBeUndefined();
    expect(toTerminalRow(labeled, KNOWN_PROGRAMS)?.agent?.status).toBe('unknown');
  });

  it('[AD-HRC-24] decodeReply keeps data.kind, falls back to failed, and rejects a line with a wrong jsonrpc shape (valid, invalid)', () => {
    const body = (extra: string): string => `{"jsonrpc":"2.0","id":1,${extra}}`;
    expect(decodeReply(body('"result":{"a":1}'))).toStrictEqual({ ok: { a: 1 } });
    expect(
      decodeReply(body('"error":{"code":-32000,"message":"m","data":{"kind":"not_found"}}')),
    ).toStrictEqual({ error: { code: 'not_found', message: 'm' } });
    expect(decodeReply(body('"error":{"code":-32601,"message":"no method"}'))).toStrictEqual({
      error: { code: 'failed', message: 'no method' },
    });
    expect(decodeReply(body('"error":{}'))).toStrictEqual({
      error: { code: 'failed', message: '' },
    });
    expect(decodeReply('{"id":1,"result":1}')).toBe('bad-json');
    expect(decodeReply('{"jsonrpc":"1.0","id":1,"result":1}')).toBe('bad-json');
    expect(decodeReply(body('"other":1'))).toBe('bad-json');
    expect(decodeReply('')).toBe('bad-json');
    expect(decodeReply('[]')).toBe('bad-json');
  });

  it('[AD-HRC-25] a failure body of the CLI reads its kind, and text with no error gives nothing (valid, invalid)', () => {
    expect(
      decodeFailure('{"error":{"kind":"unavailable","message":"m","hint":"h"}}'),
    ).toStrictEqual({
      error: { code: 'unavailable', message: 'm' },
    });
    expect(decodeFailure('{"result":1}')).toBeUndefined();
    expect(decodeFailure('plain')).toBeUndefined();
    expect(decodeFailure('')).toBeUndefined();
  });

  it('[AD-HRC-26] a run result gives name and address, a read gives text and complete, and a missing part gives nothing (valid, invalid)', () => {
    expect(toPlace({ name: 's1', address: 't3', extra: 1 })).toStrictEqual({
      name: 's1',
      address: 't3',
    });
    expect(toPlace({ name: 's1' })).toBeUndefined();
    expect(toPlace(null)).toBeUndefined();
    expect(toRead({ text: 'abc', complete: false })).toStrictEqual({
      text: 'abc',
      complete: false,
    });
    expect(toRead({ text: 'abc' })).toStrictEqual({ text: 'abc', complete: true });
    expect(toRead({ complete: true })).toBeUndefined();
  });

  it('[AD-HRC-27] only not_found and finished mean that the terminal is not there (valid, invalid)', () => {
    expect(isNotFound('not_found')).toBe(true);
    expect(isNotFound('finished')).toBe(true);
    expect(isNotFound('blocked')).toBe(false);
    expect(isNotFound('failed')).toBe(false);
  });

  it('[AD-HRC-28] the contract lists hold the methods and fields that the decoder reads, each once (valid)', () => {
    expect(CORE_METHODS).toContain('terminal.label');
    expect(CORE_FIELDS).toContain('turn');
    expect(new Set(CORE_METHODS).size).toBe(CORE_METHODS.length);
    expect(new Set(CORE_FIELDS).size).toBe(CORE_FIELDS.length);
  });

  it('[AD-HRC-97] a lookup that knows pi maps the argv program /x/bin/pi to pi, so the decoder holds no fixed list of harnesses (valid)', () => {
    const known: ProgramLookup = (program) => (program === 'pi' ? 'pi' : undefined);
    const terminal = live({ foreground: { name: 'pi', argv: ['/x/bin/pi'] } });
    expect(toAgent(terminal, known)?.kind).toBe('pi');
    expect(toAgent(terminal, KNOWN_PROGRAMS)?.kind).toBe('');
    expect(toTerminalRow(terminal, known)?.agent?.kind).toBe('pi');
  });

  it('[AD-HRC-98] a lookup that knows nothing falls back to the ad-harness label, then to the empty kind (invalid)', () => {
    const none: ProgramLookup = () => undefined;
    const labelled = live({
      labels: { 'ad-harness': 'codex' },
      foreground: { name: 'node', argv: ['node'] },
    });
    expect(toAgent(labelled, none)?.kind).toBe('codex');
    expect(toAgent(live({ foreground: { name: 'claude', argv: ['claude'] } }), none)?.kind).toBe(
      '',
    );
  });

  it('[AD-HRC-99] a lookup that answers undefined for every program and a terminal with no labels and no argv give the empty kind and no throw (exceptional)', () => {
    const none: ProgramLookup = () => undefined;
    expect(toAgent(live({ foreground: { name: 'node' } }), none)?.kind).toBe('');
    expect(
      toAgent(live({ labels: undefined, foreground: { name: 'node', argv: [] } }), none)?.kind,
    ).toBe('');
    expect(toTerminalRow(live({ foreground: { name: 'node' } }), none)?.agent?.kind).toBe('');
  });
});
