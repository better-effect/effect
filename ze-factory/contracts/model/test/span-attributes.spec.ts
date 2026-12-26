import { describe, expect, it } from '@rstest/core';
import {
  attributesOfSpan,
  gateOfLabel,
  programOfLabel,
  stepNameOf,
  wordOr,
} from '../src/span-attributes.ts';
import type { RawAttributes } from '../src/span-attributes.ts';

const RUN = 'o/m/w1@20261224T100000Z';
const FREE_TEXT = 'please read this sentence';
const LOOKS_LIKE_TOKEN = `ghx_${'a1B2'.repeat(9)}`;

describe('attributes of the spans: unit tests generated from this BDD description: Given values of the event log, When the attributes of a span are made, Then only names of the closed list stay, each word must have the form of its name, and a sentence, a path, a command or a token never gets through', () => {
  it('[OTA-01] the known names with a value of the right form stay (valid)', () => {
    const raw: RawAttributes = {
      issue: 7,
      lane: 0,
      slot: 'w1',
      'run.id': RUN,
      state: 'green',
      harness: 'claude',
      model: 'm-1.5',
      gate: 'clean-room',
      group: 'short',
      kind: 'gate',
      program: 'pnpm nx',
      status: 'ok',
      outcome: 'handed-off',
      approx: true,
    };
    expect(attributesOfSpan(raw)).toStrictEqual(raw);
    expect(attributesOfSpan({ state: 'job', outcome: 'other', program: 'other' })).toStrictEqual({
      state: 'job',
      outcome: 'other',
      program: 'other',
    });
  });

  it('[OTA-06] the numbers of a tick and the name of an error stay, and a message of an error does not (valid, invalid)', () => {
    const tick = {
      tick: 4,
      'slots.busy': 2,
      'slots.free': 1,
      'loop.lag_ms': 12,
      children: 3,
      'heavy.waiting': 0,
      'error.type': 'StateError',
    };
    expect(attributesOfSpan(tick)).toStrictEqual(tick);
    expect(attributesOfSpan({ 'error.type': 'defect' })).toStrictEqual({ 'error.type': 'defect' });
    expect(attributesOfSpan({ 'error.type': 'State file /a/b is broken' })).toStrictEqual({});
    expect(attributesOfSpan({ 'error.type': LOOKS_LIKE_TOKEN })).toStrictEqual({});
  });

  it('[OTA-02] free text, a token, a path and a number that is no number are left out for each name (invalid)', () => {
    const names = [
      'slot',
      'run.id',
      'state',
      'harness',
      'model',
      'gate',
      'group',
      'kind',
      'program',
      'status',
      'outcome',
    ] as const;
    for (const text of [FREE_TEXT, LOOKS_LIKE_TOKEN, '/some/folder/file', 'x'.repeat(49)]) {
      for (const name of names) expect(attributesOfSpan({ [name]: text })).toStrictEqual({});
    }
    expect(attributesOfSpan({ issue: 'seven', lane: Number.NaN, approx: 'yes' })).toStrictEqual({});
  });

  it('[OTA-03] a name outside the list is never copied (exceptional)', () => {
    const raw = { reason: 'word', summary: 'word', text: 'word', issue: 1 };
    expect(attributesOfSpan(raw)).toStrictEqual({ issue: 1 });
  });

  it('[OTA-04] a label gives its program or its gate from a closed list, and nothing else of the command (valid, invalid)', () => {
    const labels = [
      'pnpm nx run core:test',
      'pnpm install --offline',
      'pnpm run prepare',
      'pnpm dlx something',
      'node /some/folder/node_modules/@rstest/core/bin.js a.spec.ts',
      'node script.ts',
      'git fetch',
      'gate-2-red-proof-1.log',
      'curl secret',
    ];
    expect(labels.map(programOfLabel)).toStrictEqual([
      'pnpm nx',
      'pnpm install',
      'pnpm run',
      'pnpm',
      'node rstest',
      'node',
      'git',
      'gate',
      'other',
    ]);
    expect(programOfLabel(undefined)).toBe('other');
    expect(gateOfLabel('gate-2-red-proof-1.log')).toBe('red-proof');
    expect(gateOfLabel('gate-x.log')).toBeUndefined();
    expect(gateOfLabel(undefined)).toBeUndefined();
  });

  it('[OTA-05] the name of a step loses the number of its effect, and a step with free text has no name (valid, invalid)', () => {
    expect(stepNameOf('effects:3:swap-state-label')).toBe('effects:swap-state-label');
    expect(stepNameOf('finish:gates')).toBe('finish:gates');
    expect(stepNameOf(FREE_TEXT)).toBeUndefined();
    expect(stepNameOf(LOOKS_LIKE_TOKEN)).toBeUndefined();
    expect(stepNameOf('a'.repeat(49))).toBeUndefined();
    expect(wordOr('gate', 'job')).toBe('gate');
    expect(wordOr(FREE_TEXT, 'job')).toBe('job');
    expect(wordOr(undefined, 'job')).toBe('job');
  });
});
