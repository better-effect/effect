import { describe, expect, it } from '@rstest/core';
import {
  CORE_FIELDS,
  CORE_METHODS,
  decodeFailure,
  decodeReply,
  isNotFound,
  isShellName,
  statusOf,
  toAgent,
  toForeground,
  toPlace,
  toRead,
  toTerminalRow,
} from '../agent-director/src/core-decode.ts';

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

describe('herdr-core decoding: unit tests generated from this BDD description: Given the JSON that herdr-core answers with, When the decoder reads a reply, a status, a terminal, a place or a read, Then it keeps what the director needs, maps each status word to one of six, and drops what is not a terminal', () => {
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
    expect(toAgent(live({ foreground: { name: 'codex', argv: ['/x/bin/codex'] } }))?.kind).toBe(
      'codex',
    );
    const named = {
      foreground: { name: 'grok-1.0.116-macos-aarch64', argv: ['/x/grok-1.0.116-macos-aarch64'] },
      labels: { 'ad-harness': 'grok' },
    };
    expect(toAgent(live(named))?.kind).toBe('grok');
    expect(toAgent(live({ foreground: { name: 'node', argv: ['node'] } }))?.kind).toBe('');
    expect(toAgent(live({ foreground: { name: 'node' } }))?.kind).toBe('');
  });

  it('[AD-HRC-22] shell names, also with a leading dash or a folder, are shells, and node is not (valid)', () => {
    expect(isShellName('-zsh')).toBe(true);
    expect(isShellName('/bin/fish')).toBe(true);
    expect(isShellName('bash')).toBe(true);
    expect(isShellName('node')).toBe(false);
    expect(isShellName('')).toBe(false);
    expect(toAgent(live({ foreground: { name: '-zsh', argv: ['-zsh'] } }))).toBeUndefined();
    expect(toForeground(live({}))).toStrictEqual(['claude']);
    expect(toForeground(live({ foreground: null }))).toBeUndefined();
    expect(toForeground('nope')).toBeUndefined();
  });

  it('[AD-HRC-23] a row with no address or no name is dropped, a finished terminal has no agent, and a non-object is dropped (invalid)', () => {
    expect(toTerminalRow(live({ address: undefined }))).toBeUndefined();
    expect(toTerminalRow(live({ name: null }))).toBeUndefined();
    expect(toTerminalRow(7)).toBeUndefined();
    expect(toTerminalRow(null)).toBeUndefined();
    expect(toAgent(live({ state: 'finished', foreground: null }))).toBeUndefined();
    expect(toAgent(live({ state: 'finished' }))).toBeUndefined();
    expect(toAgent(live({ foreground: null }))).toBeUndefined();
    expect(toAgent('nope')).toBeUndefined();
    expect(
      toTerminalRow(live({ labels: { ad: 'agent-director', 'ad-slot': 's1' } })),
    ).toStrictEqual({
      name: 's1',
      address: 't1',
      ours: true,
      slot: 's1',
      space: undefined,
      agent: { name: 's1', address: 't1', kind: 'claude', status: 'idle', turn: 2 },
    });
    expect(
      toTerminalRow(live({ labels: { ad: 'agent-director', 'herdr.space': 'sp4' } }))?.space,
    ).toBe('sp4');
    expect(toTerminalRow(live({ labels: { ad: 'someone-else', n: 4 } }))?.ours).toBe(false);
    expect(toAgent(live({ turn: undefined, status: null }))).toMatchObject({
      turn: 0,
      status: 'unknown',
    });
  });

  it('[AD-HRC-96] a terminal that is not live carries the reason of herdr-core, else its state; a live terminal carries none (valid, invalid)', () => {
    expect(toTerminalRow(live({ state: 'finished', reason: 'killed' }))?.ended).toBe('killed');
    expect(toTerminalRow(live({ state: 'finished' }))?.ended).toBe('finished');
    expect(toTerminalRow(live({ state: 'finished', reason: '' }))?.ended).toBe('finished');
    expect(toTerminalRow(live({ state: 'finished', reason: 7 }))?.ended).toBe('finished');
    expect(toTerminalRow(live({ reason: 'killed' }))).not.toHaveProperty('ended');
    expect(toTerminalRow(live({ state: undefined }))).not.toHaveProperty('ended');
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
});
