import { describe, expect, it } from '@rstest/core';
import { err } from '@better-effect/kernel';
import { CheckFailed, NO_LIMIT, StateError } from '@better-effect/zf-model';
import { limitsOf } from '../src/limits.ts';
import { knowledgeOf, KNOWLEDGE_FIX } from '../src/knowledge.ts';
import type { TransitionsRead } from '../src/knowledge.ts';
import { fakeFiles, sampleConfig, SAMPLE_MAIN_CLONE } from '@better-effect/zf-testkit';

const CONFIG = sampleConfig();
const LIMITS =
  '- `lease`: A claim lease is 30 minutes.\n- `wip-plan`: 15. The WIP limit of plan review.';
const MARKERS = '- `claim`: `CLAIM stage=<state> worker=<agent id>`.';
const TEXTS = {
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.limitsFile}`]: LIMITS,
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.markersFile}`]: MARKERS,
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.transitionFiles[0] ?? ''}`]: 'table one',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.transitionFiles[1] ?? ''}`]: 'table two',
};

const READ: TransitionsRead = {
  rows: [
    {
      key: 'plan-to-review',
      file: 'table one',
      from: ['plan'],
      to: 'plan-review',
      event: undefined,
    },
  ],
  problems: [],
};

const parseOk = (): TransitionsRead => READ;

describe('knowledge: unit tests generated from this BDD description: Given the process files in a main clone, When the knowledge is loaded, Then limits, transitions and marker texts are read, and a missing file stops the start with a fix', () => {
  it('[ADK-01] a full load gives the limits, the transition rows and the marker texts', async () => {
    const seen: string[] = [];
    const result = await knowledgeOf({
      files: fakeFiles({ texts: TEXTS }),
      mainClone: SAMPLE_MAIN_CLONE,
      config: CONFIG,
      parse: (documents) => {
        seen.push(...documents.map((document) => document.text));
        return READ;
      },
    })({});
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(result.value.limits.lease).toBe(1_800_000);
    expect(result.value.limits.wipPlan).toBe(15);
    expect(result.value.limitsText).toBe(LIMITS);
    expect(result.value.transitions).toStrictEqual(READ.rows);
    expect(result.value.markerTexts.get('claim')).toBe('`CLAIM stage=<state> worker=<agent id>`.');
    expect(seen).toStrictEqual(['table one', 'table two']);
  });

  it('[ADK-02] a missing limits file is a CheckFailed with the fix', async () => {
    const texts = Object.fromEntries(
      Object.entries(TEXTS).filter(([file]) => !file.endsWith(CONFIG.limitsFile)),
    );
    const result = await knowledgeOf({
      files: fakeFiles({ texts }),
      mainClone: SAMPLE_MAIN_CLONE,
      config: CONFIG,
      parse: parseOk,
    })({});
    expect(result.kind).toBe('failure');
    if (result.kind !== 'failure') return;
    expect(result.error).toBeInstanceOf(CheckFailed);
    expect([result.error.check, result.error.fix]).toStrictEqual(['knowledge', KNOWLEDGE_FIX]);
    expect(result.error.message).toBe('process/limits.md is missing in /work/effect');
  });

  it('[ADK-03] each problem of the transition tables is named', async () => {
    const result = await knowledgeOf({
      files: fakeFiles({ texts: TEXTS }),
      mainClone: SAMPLE_MAIN_CLONE,
      config: CONFIG,
      parse: () => ({ rows: [], problems: ['row a has no To', 'row b repeats a key'] }),
    })({});
    expect(result.kind).toBe('failure');
    if (result.kind !== 'failure') return;
    expect(result.error.message).toBe(
      'the transition tables have problems: row a has no To; row b repeats a key',
    );
  });

  it('[ADK-04] a read error of a process file is a CheckFailed that names the file', async () => {
    const files = {
      ...fakeFiles({ texts: TEXTS }),
      readText: () => async () =>
        Promise.resolve(err(new StateError({ message: 'EACCES', file: 'x', problems: [] }))),
    };
    const result = await knowledgeOf({
      files,
      mainClone: SAMPLE_MAIN_CLONE,
      config: CONFIG,
      parse: parseOk,
    })({});
    expect(result.kind).toBe('failure');
    if (result.kind !== 'failure') return;
    expect(result.error.check).toBe('knowledge');
    expect(result.error.message).toBe('process/limits.md cannot be read: EACCES');
  });

  it('[ADK-05] the knowledge keeps the list of the limit keys that the file lacks, with the constant as the value (valid, exceptional)', async () => {
    const result = await knowledgeOf({
      files: fakeFiles({ texts: TEXTS }),
      mainClone: SAMPLE_MAIN_CLONE,
      config: CONFIG,
      parse: parseOk,
    })({});
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(result.value.missing).toContain('provider-wait');
    expect(result.value.missing).not.toContain('lease');
    expect(result.value.missing).toStrictEqual(limitsOf(LIMITS).missing);
    expect(result.value.limits.failedRuns).toStrictEqual({
      slotInRow: NO_LIMIT,
      runnerCount: NO_LIMIT,
      runnerWindowMs: 1_800_000,
    });
  });
});
