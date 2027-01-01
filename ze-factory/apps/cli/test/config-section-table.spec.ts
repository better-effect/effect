import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { isBoolean, isNumber, isRecord, propertyOf } from '@better-effect/kernel/guards';
import { sampleConfig } from '@better-effect/zf-testkit';
import { AUTO_SIZE } from '@better-effect/zf-model';
import { decodeConfig } from '../src/cli-config.ts';
import {
  flag,
  fractionIn,
  harnesses,
  list,
  optional,
  pattern,
  poolSize,
  poolSizeIn,
  ratio,
  section,
  sectionOf,
  whole,
  wholeIn,
} from '../src/cli-config-section.ts';
import { readSection, ROOT_SECTIONS } from '../src/cli-config-sections.ts';
import { knownKeys } from '../src/cli-config-known-table.ts';

function messageOf(result: ReturnType<typeof decodeConfig>): string {
  return result.kind === 'failure' ? result.error.message : 'ok';
}

function tableKeyNames(value: unknown, child?: string): string[] {
  const keys = propertyOf(value, 'keys', isRecord);
  const table =
    child === undefined ? keys : propertyOf(propertyOf(keys, child, isRecord), 'keys', isRecord);
  return table === undefined ? [] : Object.keys(table);
}

function cpuMemoryMessage(sample: ReturnType<typeof sampleConfig>, minFreeMemoryPercent: number) {
  const heavyQueue = {
    ...sample.heavyQueue,
    cpuTarget: { ...sample.heavyQueue.cpuTarget, minFreeMemoryPercent },
  };
  return messageOf(decodeConfig(JSON.stringify({ ...sample, heavyQueue })));
}

function memoryProjection(result: ReturnType<typeof decodeConfig>) {
  const config = propertyOf(result, 'value', isRecord);
  const [heavy, room, finish, speed] = ['heavyQueue', 'roomPool', 'finish', 'orderSpeed'].map(
    (key) => propertyOf(config, key, isRecord),
  );
  const [cpu, short] = ['cpuTarget', 'shortByCores'].map((key) => propertyOf(heavy, key, isRecord));
  return [
    Object.keys(cpu ?? {}),
    ...['maxLanes', 'minFreeMemoryPercent'].map((key) => propertyOf(cpu, key, isNumber)),
    propertyOf(short, 'minFreeMemoryPercent', isNumber),
    ...['minFreeMemoryPercent', 'maxSize'].map((key) => propertyOf(room, key, isNumber)),
    propertyOf(finish, 'poolSize', isNumber),
    propertyOf(finish, 'carryFacts', isBoolean),
    ...['sharedLook', 'prepareStepsApart'].map((key) => propertyOf(heavy, key, isBoolean)),
    propertyOf(speed, 'nextQuestionWaitMs', isNumber),
    propertyOf(speed, 'upfrontScratch', isBoolean),
    propertyOf(speed, 'parallelRuns', isBoolean),
    propertyOf(speed, 'keepUntouchedBuild', isBoolean),
  ];
}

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

  it('[CSTBL-12] root tables, nested keys and start flags keep their declared order (valid)', () => {
    const expected = {
      heavyQueue:
        'width shortWidth longGates slowWaitMinutes loadLimit staggerSeconds followWindowSeconds prepareWidth shortByCores machineLoadPerCore cpuTarget backgroundAgeSeconds sharedLook upkeepLane prepareStepsApart keepPlacesMinutes'.split(
          ' ',
        ),
      roomPool:
        'size everySeconds maxAgeMinutes minFreeGb parallel maxSize loadPerCore minFreeMemoryPercent mendFirst clone cloneOnAsk'.split(
          ' ',
        ),
      finish: 'holdSlot poolSize carryFacts'.split(' '),
      warmStart: 'enabled harnesses reviewTrees'.split(' '),
      profiles: ['harnesses'],
      orderSpeed:
        'nextQuestionCacheMs upfrontScratch nextQuestionWaitMs lazyRoomHarnesses prepareSteps parallelRuns requestSteps keepUntouchedBuild'.split(
          ' ',
        ),
      cloneCare: 'everyHours mergedBranches mergedBranchDays'.split(' '),
      lintParts: ['beside', 'alone'],
    };
    expect(
      Object.fromEntries(
        Object.keys(expected).map((name) => [
          name,
          tableKeyNames(propertyOf(ROOT_SECTIONS, name, isRecord)),
        ]),
      ),
    ).toStrictEqual(expected);
    const queue = propertyOf(knownKeys(), 'heavyQueue', isRecord);
    expect([
      tableKeyNames(queue),
      tableKeyNames(queue, 'shortByCores'),
      tableKeyNames(queue, 'cpuTarget'),
    ]).toStrictEqual([
      expected.heavyQueue,
      'loadPerCore minFreeMemoryPercent ownJobLanes widthEverySeconds'.split(' '),
      'busyShare band everySeconds maxLanes minFreeMemoryPercent eventEverySeconds'.split(' '),
    ]);
    expect(
      Object.keys(knownKeys()).filter((key) =>
        ['leanPnpm', 'dropEmptyHooks', 'skipMatchedInstall'].includes(key),
      ),
    ).toStrictEqual(['leanPnpm', 'dropEmptyHooks', 'skipMatchedInstall']);
  });

  it('[CSTBL-13] bounded ratios keep inclusive values and refuse excluded, missing and nonfinite values (valid, invalid)', () => {
    const inclusive = ratio(0.25, { min: 0, max: 0.5 });
    const required = ratio(0.25, {
      min: 0,
      max: 0.5,
      excludeMin: true,
      excludeMax: true,
      required: true,
    });
    const problems: string[] = [];
    const at = sectionOf(
      {
        zero: 0,
        half: 0.5,
        over: 0.51,
        negative: -1,
        nan: NaN,
        infinite: Infinity,
        lower: 0,
        upper: 0.5,
      },
      'q',
      problems,
    );
    expect(
      ['zero', 'half', 'over', 'negative', 'nan', 'infinite'].map((key) => inclusive(at, key)),
    ).toStrictEqual([0, 0.5, 0.25, 0.25, 0.25, 0.25]);
    expect(['lower', 'upper', 'missing'].map((key) => required(at, key))).toStrictEqual([
      0.25, 0.25, 0.25,
    ]);
    expect(problems).toStrictEqual([
      'q.over',
      'q.negative',
      'q.nan',
      'q.infinite',
      'q.lower',
      'q.upper',
      'q.missing',
    ]);
  });

  it('[CSTBL-14] bounded pools and pattern and harness lists keep exact values and refuse bad entries (valid, invalid)', () => {
    const fields = section({
      pool: poolSize(12, 64),
      names: harnesses([]),
      patterns: list([], pattern),
    });
    const problems: string[] = [];
    const inputs = [
      { pool: 0, names: ['claude', 'grok'], patterns: ['^apps/', 'x$'] },
      { pool: 64, names: [], patterns: [] },
      { pool: AUTO_SIZE },
      { pool: 65 },
      { pool: 1.5 },
      { names: ['claude', 'claude'] },
      { patterns: ['('] },
      { patterns: [''] },
    ];
    expect(inputs.map((input) => fields.read(input, 'q', problems))).toStrictEqual([
      { pool: 0, names: ['claude', 'grok'], patterns: ['^apps/', 'x$'] },
      { pool: 64, names: [], patterns: [] },
      { pool: AUTO_SIZE, names: [], patterns: [] },
      ...Array.from({ length: 5 }, () => ({ pool: 12, names: [], patterns: [] })),
    ]);
    expect(problems).toStrictEqual(['q.pool', 'q.pool', 'q.names', 'q.patterns', 'q.patterns']);
  });

  it('[CSTBL-15] [regression] empty short bounds and CPU and order speed errors stay exact and ordered (invalid)', () => {
    const sample = sampleConfig();
    const found = decodeConfig(
      JSON.stringify({
        ...sample,
        heavyQueue: {
          ...sample.heavyQueue,
          shortByCores: {},
          cpuTarget: {
            busyShare: 0,
            band: 0.6,
            everySeconds: 0,
            minFreeMemoryPercent: 100,
            eventEverySeconds: 0,
            maxLanes: 257,
            zzCpu: 1,
          },
        },
        orderSpeed: { ...sample.orderSpeed, prepareSteps: { green: [] }, parallelRuns: 'yes' },
      }),
    );
    expect(messageOf(found)).toBe(
      'the config file has no valid heavyQueue.shortByCores.loadPerCore, heavyQueue.shortByCores.minFreeMemoryPercent, heavyQueue.cpuTarget.maxLanes, heavyQueue.cpuTarget.busyShare, heavyQueue.cpuTarget.band, heavyQueue.cpuTarget.everySeconds, heavyQueue.cpuTarget.minFreeMemoryPercent, heavyQueue.cpuTarget.eventEverySeconds, orderSpeed.prepareSteps.green (an unknown key), orderSpeed.parallelRuns, heavyQueue.cpuTarget.zzCpu (an unknown key)',
    );
  });

  it('[CSTBL-16] [regression] lane output order, distinct memory limits, both pools and false values stay intact (valid, invalid)', () => {
    const sample = sampleConfig();
    const found = decodeConfig(
      JSON.stringify({
        ...sample,
        heavyQueue: {
          ...sample.heavyQueue,
          sharedLook: false,
          prepareStepsApart: false,
          cpuTarget: { ...sample.heavyQueue.cpuTarget, maxLanes: 256, minFreeMemoryPercent: 99 },
          shortByCores: { loadPerCore: 1, minFreeMemoryPercent: 99.5 },
        },
        roomPool: { minFreeMemoryPercent: 100, maxSize: 0 },
        finish: { poolSize: 64, carryFacts: false },
        orderSpeed: {
          upfrontScratch: false,
          nextQuestionWaitMs: 0,
          parallelRuns: false,
          keepUntouchedBuild: false,
        },
      }),
    );
    expect(memoryProjection(found)).toStrictEqual([
      'busyShare band everySeconds minFreeMemoryPercent eventEverySeconds maxLanes'.split(' '),
      256,
      99,
      99.5,
      100,
      0,
      64,
      false,
      false,
      false,
      0,
      false,
      false,
      false,
    ]);
    expect([cpuMemoryMessage(sample, 99.5), cpuMemoryMessage(sample, 100)]).toStrictEqual([
      'the config file has no valid heavyQueue.cpuTarget.minFreeMemoryPercent',
      'the config file has no valid heavyQueue.cpuTarget.minFreeMemoryPercent',
    ]);
  });

  it('[CSTBL-17] [regression] the committed config decodes every converted section and root start flag (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const text = readFileSync(file, 'utf8');
    const source: unknown = JSON.parse(text);
    const heavy = propertyOf(source, 'heavyQueue', isRecord) ?? {};
    const queue = Object.fromEntries(
      Object.entries(heavy).filter(([key]) => key !== 'followWindowSeconds'),
    );
    const order = propertyOf(source, 'orderSpeed', isRecord) ?? {};
    const decoded = propertyOf(decodeConfig(text), 'value', isRecord);
    const names =
      'heavyQueue roomPool finish warmStart profiles orderSpeed cloneCare lintParts'.split(' ');
    expect(propertyOf(heavy, 'followWindowSeconds', isNumber)).toBe(0);
    expect(names.map((key) => propertyOf(decoded, key, isRecord))).toStrictEqual([
      queue,
      propertyOf(source, 'roomPool', isRecord),
      propertyOf(source, 'finish', isRecord),
      propertyOf(source, 'warmStart', isRecord),
      propertyOf(source, 'profiles', isRecord),
      { nextQuestionCacheMs: 0, upfrontScratch: true, ...order },
      propertyOf(source, 'cloneCare', isRecord),
      propertyOf(source, 'lintParts', isRecord),
    ]);
    const starts = ['leanPnpm', 'dropEmptyHooks', 'skipMatchedInstall'];
    expect(starts.map((key) => propertyOf(decoded, key, isBoolean))).toStrictEqual(
      starts.map((key) => propertyOf(source, key, isBoolean)),
    );
  });
});
