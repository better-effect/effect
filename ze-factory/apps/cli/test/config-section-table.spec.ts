import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { AUTO_SIZE } from '@better-effect/zf-model';
import { decodeConfig } from '../src/cli-config.ts';
import {
  flag,
  fractionIn,
  optional,
  poolSizeIn,
  section,
  sectionOf,
  whole,
  wholeIn,
} from '../src/cli-config-section.ts';
import { readSection } from '../src/cli-config-sections.ts';

describe('the shared section reader and the section tables of the config', () => {
  it('[CSTBL-01] a whole number at its minimum is taken, one below is refused, and a missing key gives the fallback (valid, invalid)', () => {
    expect([
      wholeIn({}, 'n', 7),
      wholeIn(null, 'n', 7),
      wholeIn({ n: 5 }, 'n', 7, 5),
      wholeIn({ n: 4 }, 'n', 7, 5),
      wholeIn({ n: 1 }, 'n', 7),
      wholeIn({ n: 0 }, 'n', 7),
      wholeIn({ n: 2.5 }, 'n', 7),
      wholeIn({ n: '9' }, 'n', 7),
    ]).toStrictEqual([7, 7, 5, undefined, 1, undefined, undefined, undefined]);
  });

  it('[CSTBL-02] a pool size is auto or a whole number from 0, and a missing key gives the fallback (valid, invalid)', () => {
    expect([
      poolSizeIn({ n: AUTO_SIZE }, 'n', 3),
      poolSizeIn({}, 'n', 3),
      poolSizeIn(null, 'n', 3),
      poolSizeIn({ n: 0 }, 'n', 3),
      poolSizeIn({ n: 6 }, 'n', 3),
      poolSizeIn({ n: -1 }, 'n', 3),
      poolSizeIn({ n: 'many' }, 'n', 3),
    ]).toStrictEqual([AUTO_SIZE, 3, 3, 0, 6, undefined, undefined]);
  });

  it('[CSTBL-03] a fraction takes both ends of 0 to 1 and refuses a number just outside (valid, invalid)', () => {
    expect([
      fractionIn({ n: 0 }, 'n', 0.25),
      fractionIn({ n: 1 }, 'n', 0.25),
      fractionIn({ n: -0.01 }, 'n', 0.25),
      fractionIn({ n: 1.01 }, 'n', 0.25),
      fractionIn({}, 'n', 0.25),
      fractionIn({ n: '0.5' }, 'n', 0.25),
    ]).toStrictEqual([0, 1, undefined, undefined, 0.25, undefined]);
  });

  it('[CSTBL-04] a part reads its own keys, a missing part gives the fallbacks, and a broken part is named once (valid, exceptional)', () => {
    const problems: string[] = [];
    const at = sectionOf({ inner: { count: 9 }, broken: 3, zero: 0 }, 'top', problems);
    expect([at.has('inner'), at.has('missing'), at.has('toString')]).toStrictEqual([
      true,
      false,
      false,
    ]);
    expect(at.part('inner').whole('count', 2)).toBe(9);
    expect(at.part('missing').whole('count', 2)).toBe(2);
    expect(at.whole('zero', 3, 0)).toBe(0);
    const broken = at.part('broken');
    expect([broken.whole('count', 2), broken.flag('on', true)]).toStrictEqual([2, true]);
    expect(problems).toStrictEqual(['top.broken']);
    const root: string[] = [];
    expect(sectionOf({ n: 0 }, '', root).whole('n', 4)).toBe(4);
    expect(root).toStrictEqual(['n']);
  });

  it('[CSTBL-05] a listed word and a flag are taken, a missing key gives the fallback, and a wrong value is named in order (valid, invalid)', () => {
    const problems: string[] = [];
    const at = sectionOf(
      { mode: 'drain', bad: 'later', on: false, odd: 'yes', none: null },
      's',
      problems,
    );
    const words = ['resume', 'drain'] as const;
    expect([
      at.word('mode', words, 'resume'),
      at.word('absent', words, 'resume'),
      at.word('bad', words, 'drain'),
      at.flag('on', true),
      at.flag('absent', true),
      at.flag('odd', false),
      at.whole('none', 5),
    ]).toStrictEqual(['drain', 'resume', 'drain', false, true, false, 5]);
    expect(problems).toStrictEqual(['s.bad', 's.odd', 's.none']);
  });

  it('[CSTBL-06] a table holds each field name in order as a frozen key list, and a field added later is not read (valid)', () => {
    const fields: Record<string, ReturnType<typeof flag>> = {
      second: flag(true),
      first: flag(false),
    };
    const table = section(fields);
    fields['later'] = flag(true);
    expect(table.keys).toStrictEqual({ second: 'value', first: 'value' });
    expect(Object.keys(table.keys)).toStrictEqual(['second', 'first']);
    expect(Object.isFrozen(table.keys)).toBe(true);
    expect(table.read({}, 'box', [])).toStrictEqual({ second: true, first: false });
  });

  it('[CSTBL-07] a table reads good values, gives defaults for missing keys, and names each bad key in field order (valid, invalid)', () => {
    const table = section({
      second: whole(8),
      first: flag(true),
      zero: whole(4, { min: 0 }),
    });
    const problems: string[] = [];
    const good = table.read({ zero: 0, first: false, second: 2 }, 'box', problems);
    expect(good).toStrictEqual({ second: 2, first: false, zero: 0 });
    expect(Object.keys(good)).toStrictEqual(['second', 'first', 'zero']);
    expect(table.read({}, 'box', problems)).toStrictEqual({ second: 8, first: true, zero: 4 });
    expect(problems).toStrictEqual([]);
    expect(table.read({ zero: -1, first: 'no', second: 0 }, 'box', problems)).toStrictEqual({
      second: 8,
      first: true,
      zero: 4,
    });
    expect(problems).toStrictEqual(['box.second', 'box.first', 'box.zero']);
  });

  it('[CSTBL-08] an optional field stays absent when it is missing or has the omitted value, and keeps false and 0 otherwise (valid, invalid)', () => {
    const table = section({
      kept: optional(flag(true)),
      off: optional(whole(0, { min: 0 }), 0),
      zero: optional(whole(6, { min: 0 })),
      age: optional(whole(0), 0),
      gone: optional(whole(9)),
    });
    const problems: string[] = [];
    expect(table.read({ kept: false, off: 0, zero: 0, age: 5 }, 'q', problems)).toStrictEqual({
      kept: false,
      zero: 0,
      age: 5,
    });
    expect(table.read({}, 'q', problems)).toStrictEqual({});
    expect(problems).toStrictEqual([]);
    expect(table.read({ age: 0, gone: 'x' }, 'q', problems)).toStrictEqual({ gone: 9 });
    expect(problems).toStrictEqual(['q.age', 'q.gone']);
  });

  it('[CSTBL-09] after earlier problems a bad field drops its section or keeps the default, and a good section stays (invalid, valid)', () => {
    const problems: string[] = ['earlier'];
    expect([
      readSection({ cleanup: { removeMerged: 1, passSeconds: -1 } }, 'cleanup', problems),
      readSection({ detachedJobs: { enabled: 1 } }, 'detachedJobs', problems),
      readSection({ earlyGates: { enabled: 1 } }, 'earlyGates', problems),
      readSection({ gateJudge: { exact: 1 } }, 'gateJudge', problems),
      readSection({ jobs: { fromAnswer: 1 } }, 'jobs', problems),
      readSection({ prLines: { everyMinutes: -1 } }, 'prLines', problems),
      readSection({ stageViews: { perPass: -1 } }, 'stageViews', problems),
    ]).toStrictEqual([
      {},
      {},
      { earlyGates: { enabled: false } },
      {},
      {},
      { prLines: { everyMinutes: 0 } },
      { stageViews: { perPass: 5 } },
    ]);
    expect(problems).toStrictEqual([
      'earlier',
      'cleanup.removeMerged',
      'cleanup.passSeconds',
      'detachedJobs.enabled',
      'earlyGates.enabled',
      'gateJudge.exact',
      'jobs.fromAnswer',
      'prLines.everyMinutes',
      'stageViews.perPass',
    ]);
    expect(
      readSection({ cleanup: { removeMerged: false, passSeconds: 30 } }, 'cleanup', problems),
    ).toStrictEqual({ cleanup: { removeMerged: false, passSeconds: 30 } });
    expect(readSection({ cleanup: { passSeconds: 0 } }, 'cleanup', problems)).toStrictEqual({
      cleanup: { removeMerged: true },
    });
    const other: string[] = [];
    expect(readSection({ jobs: 3 }, 'jobs', other)).toStrictEqual({});
    expect(readSection({}, 'cleanup', other)).toStrictEqual({});
    expect(other).toStrictEqual(['jobs']);
  });

  it('[CSTBL-10] [regression] a config with many wrong keys names them all in the order of the readers, then the unknown keys (invalid)', () => {
    const sample = sampleConfig();
    const found = decodeConfig(
      JSON.stringify({
        ...sample,
        heavyQueue: {
          ...sample.heavyQueue,
          width: 0,
          followWindowSeconds: -1,
          prepareWidth: '2',
          shortByCores: 'x',
          machineLoadPerCore: -1,
          cpuTarget: 3,
          backgroundAgeSeconds: 0,
          zzQueue: 1,
        },
        cleanup: { removeMerged: 1, passSeconds: -1, zzOdd: 1 },
        prLines: { everyMinutes: -1 },
        jobs: { fromAnswer: 1 },
        jobsFolder: '../bad',
        detachedJobs: { enabled: 1 },
        stageViews: { perPass: -1 },
        earlyGates: { enabled: 1 },
        gateJudge: { exact: 1 },
      }),
    );
    expect(found.kind === 'failure' ? found.error.message : 'ok').toBe(
      'the config file has no valid heavyQueue.width, heavyQueue.followWindowSeconds, heavyQueue.prepareWidth, heavyQueue.shortByCores, heavyQueue.machineLoadPerCore, heavyQueue.cpuTarget, heavyQueue.backgroundAgeSeconds, gateJudge.exact, earlyGates.enabled, stageViews.perPass, cleanup.removeMerged, cleanup.passSeconds, detachedJobs.enabled, jobs.fromAnswer, jobsFolder, prLines.everyMinutes, heavyQueue.zzQueue (an unknown key), cleanup.zzOdd (an unknown key)',
    );
  });

  it('[CSTBL-11] [regression] an absent section and an absent or zero queue field leave no key on the decoded config (valid)', () => {
    const sample = sampleConfig();
    const found = decodeConfig(
      JSON.stringify({
        ...sample,
        heavyQueue: { ...sample.heavyQueue, followWindowSeconds: 0, prepareWidth: 0 },
      }),
    );
    expect(found.kind).toBe('ok');
    if (found.kind !== 'ok') return;
    const { value } = found;
    expect([
      Object.hasOwn(value, 'cleanup'),
      Object.hasOwn(value, 'detachedJobs'),
      Object.hasOwn(value, 'earlyGates'),
      Object.hasOwn(value, 'gateJudge'),
      Object.hasOwn(value, 'jobs'),
      Object.hasOwn(value, 'jobsFolder'),
      Object.hasOwn(value, 'prLines'),
      Object.hasOwn(value, 'stageViews'),
      Object.hasOwn(value.heavyQueue, 'followWindowSeconds'),
      Object.hasOwn(value.heavyQueue, 'prepareWidth'),
      Object.hasOwn(value.heavyQueue, 'backgroundAgeSeconds'),
    ]).toStrictEqual([false, false, false, false, false, false, false, false, false, false, false]);
  });
});
