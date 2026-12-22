import { describe, expect, it } from '@rstest/core';
import { run as runOp } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { corePort } from '../src/core.ts';
import { coreGaps, gapsOf } from '../src/contract-gaps.ts';
import { CORE_FIELDS, CORE_METHODS } from '../src/core-decode.ts';
import { CoreError } from '@better-effect/zf-model';
import { KNOWN_PROGRAMS, result, scriptedCore, valueOf } from '@better-effect/zf-testkit';
import type { Scripted, Sent } from '@better-effect/zf-testkit';

const OURS = {
  name: 's1',
  address: 't1',
  state: 'live',
  labels: {
    ad: 'agent-director',
    'ad-slot': 's1',
    'ad-instance': 'test-instance',
    'herdr.space': 'sp4',
  },
  foreground: { pid: 5, name: 'zsh', argv: ['zsh', '-l'], cwd: '/repo' },
  status: null,
  turn: 0,
};
const FOREIGN = { ...OURS, name: 'other', address: 't9', labels: { 'herdr.space': 'sp1' } };

function rigged(script: (sent: Sent) => Scripted) {
  const scripted = scriptedCore(script);
  const port = corePort({
    command: ['hc'],
    exec: scripted.exec,
    harnessOf: KNOWN_PROGRAMS,
    instance: 'test-instance',
  });
  return { port, sent: scripted.sent };
}

async function codeOf(step: Op<unknown, unknown>): Promise<string> {
  const settled = await runOp(step);
  if (settled.kind !== 'failure') return settled.kind;
  return settled.error instanceof CoreError ? settled.error.code : 'other';
}

describe('herdr-core placement and gaps: unit tests generated from this BDD description: Given a scripted exec that stands for hc connect, When a placement is set or read and the gaps of the contract are asked, Then the placement is the herdr.space label of an own terminal, a terminal that is not ours is never written, and each gap of the contract is given as one summary and one line for each method, field or generation', () => {
  it('[ADHP-10] place writes the label herdr.space with terminal.label on the address of an own terminal (valid; safety)', async () => {
    const { port, sent } = rigged((line) =>
      line.method === 'terminal.get' ? result(OURS) : result({ turn: 1 }),
    );
    valueOf(await runOp(port.place('s1', 'sp9')));
    expect(sent.map((line) => [line.method, line.params])).toStrictEqual([
      ['terminal.get', { terminal: 's1' }],
      ['terminal.label', { terminal: 't1', labels: { 'herdr.space': 'sp9' } }],
    ]);
  });

  it('[ADHP-11] place to a terminal that is not ours fails with not_ours and writes no label, and place to an unknown terminal is not_found (invalid; safety)', async () => {
    const { port, sent } = rigged((line) =>
      line.method === 'terminal.get' ? result(FOREIGN) : result({}),
    );
    expect(await codeOf(port.place('other', 'sp9'))).toBe('not_ours');
    expect(sent.map((line) => line.method)).toStrictEqual(['terminal.get']);
    const missing = rigged(() => ({ kind: 'rpc-error', code: 'not_found' }));
    expect(await codeOf(missing.port.place('nope', 'sp9'))).toBe('not_found');
    expect(missing.sent.map((line) => line.method)).toStrictEqual(['terminal.get']);
  });

  it('[ADHP-12] placementOf reads the herdr.space label with terminal.get, gives none for a terminal with no label, and an error stays an error (valid, invalid, exceptional)', async () => {
    const { port, sent } = rigged(() => result(OURS));
    expect(valueOf(await runOp(port.placementOf('t1')))).toBe('sp4');
    expect(sent.map((line) => [line.method, line.params])).toStrictEqual([
      ['terminal.get', { terminal: 't1' }],
    ]);
    const bare = rigged(() => result({ ...OURS, labels: { ad: 'agent-director' } }));
    expect(valueOf(await runOp(bare.port.placementOf('t1')))).toBeUndefined();
    const down = rigged(() => ({ kind: 'exec-error', reason: 'timeout' }));
    expect(await codeOf(down.port.placementOf('t1'))).toBe('no-answer');
  });

  it('[ADHP-13] open with a placement sets the label, and a placement that is blank still goes through as the given text (valid, exceptional)', async () => {
    const { port, sent } = rigged(() => result({ name: 's1', address: 't1' }));
    valueOf(
      await runOp(port.open({ name: 's1', cwd: '/r', shell: 'sh', where: 'w', placement: '' })),
    );
    expect(sent[0]?.params['labels']).toMatchObject({ 'herdr.space': '' });
  });

  it('[ADHP-14] gapsOf gives no gap for no gap, one summary and one line for each missing method, field and generation (valid, invalid)', () => {
    expect(gapsOf({ methods: [], fields: [], generation: undefined })).toStrictEqual([]);
    expect(gapsOf({ methods: ['a', 'b'], fields: ['x'], generation: 2 })).toStrictEqual([
      { summary: 'missing methods: a, b', lines: ['missing method a', 'missing method b'] },
      { summary: 'missing fields: x', lines: ['missing field x'] },
      { summary: 'generation 2', lines: ['generation 2 is not generation 1'] },
    ]);
    expect(gapsOf(coreGaps({ methods: [], generation: 1, doc: {} }))).toStrictEqual([
      {
        summary: `missing methods: ${CORE_METHODS.join(', ')}`,
        lines: CORE_METHODS.map((name) => `missing method ${name}`),
      },
      {
        summary: `missing fields: ${CORE_FIELDS.join(', ')}`,
        lines: CORE_FIELDS.map((name) => `missing field ${name}`),
      },
    ]);
  });

  it('[ADHP-15] the gaps of the port read hello and rpc.discover and map the contract to the summaries, and a failed hello is a CoreError (valid, exceptional)', async () => {
    const { port, sent } = rigged((line) =>
      line.method === 'hello'
        ? result({ methods: ['hello'], generation: 2, version: '0.1.23' })
        : result({ methods: [] }),
    );
    const gaps = valueOf(await runOp(port.gaps()));
    expect(gaps.map((gap) => gap.summary)[gaps.length - 1]).toBe('generation 2');
    expect(sent.map((line) => line.method)).toStrictEqual(['hello', 'rpc.discover']);
    const down = rigged(() => ({ kind: 'exec-error', reason: 'not-installed' }));
    expect(await codeOf(down.port.gaps())).toBe('not-installed');
  });
});
