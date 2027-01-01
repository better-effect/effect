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

function configOf(result: ReturnType<typeof decodeConfig>) {
  return result.kind === 'ok' ? result.value : undefined;
}

function tableKeyNames(value: unknown): string[] {
  const keys = propertyOf(value, 'keys', isRecord);
  return keys === undefined ? [] : Object.keys(keys);
}

function nestedTableKeyNames(value: unknown, child: string): string[] {
  const keys = propertyOf(value, 'keys', isRecord);
  const nested = propertyOf(keys, child, isRecord);
  const nestedKeys = propertyOf(nested, 'keys', isRecord);
  return nestedKeys === undefined ? [] : Object.keys(nestedKeys);
}

function cpuMemoryMessage(sample: ReturnType<typeof sampleConfig>, minFreeMemoryPercent: number) {
  return messageOf(
    decodeConfig(
      JSON.stringify({
        ...sample,
        heavyQueue: {
          ...sample.heavyQueue,
          cpuTarget: { ...sample.heavyQueue.cpuTarget, minFreeMemoryPercent },
        },
      }),
    ),
  );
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
      heavyQueue: [
        'width',
        'shortWidth',
        'longGates',
        'slowWaitMinutes',
        'loadLimit',
        'staggerSeconds',
        'followWindowSeconds',
        'prepareWidth',
        'shortByCores',
        'machineLoadPerCore',
        'cpuTarget',
        'backgroundAgeSeconds',
        'sharedLook',
        'upkeepLane',
        'prepareStepsApart',
        'keepPlacesMinutes',
      ],
      roomPool: [
        'size',
        'everySeconds',
        'maxAgeMinutes',
        'minFreeGb',
        'parallel',
        'maxSize',
        'loadPerCore',
        'minFreeMemoryPercent',
        'mendFirst',
        'clone',
        'cloneOnAsk',
      ],
      finish: ['holdSlot', 'poolSize', 'carryFacts'],
      warmStart: ['enabled', 'harnesses', 'reviewTrees'],
      profiles: ['harnesses'],
      orderSpeed: [
        'nextQuestionCacheMs',
        'upfrontScratch',
        'nextQuestionWaitMs',
        'lazyRoomHarnesses',
        'prepareSteps',
        'parallelRuns',
        'requestSteps',
        'keepUntouchedBuild',
      ],
      cloneCare: ['everyHours', 'mergedBranches', 'mergedBranchDays'],
      lintParts: ['beside', 'alone'],
    };
    const roots = Object.entries(ROOT_SECTIONS);
    expect(roots.filter(([key]) => key in expected).map(([key]) => key)).toStrictEqual(
      Object.keys(expected),
    );
    for (const [name, keys] of Object.entries(expected)) {
      const root = roots.find(([key]) => key === name)?.[1];
      expect(tableKeyNames(root), name).toStrictEqual(keys);
    }
    const heavyQueue = propertyOf(knownKeys(), 'heavyQueue', isRecord);
    expect(tableKeyNames(heavyQueue)).toStrictEqual(expected.heavyQueue);
    expect(nestedTableKeyNames(heavyQueue, 'shortByCores')).toStrictEqual([
      'loadPerCore',
      'minFreeMemoryPercent',
      'ownJobLanes',
      'widthEverySeconds',
    ]);
    expect(nestedTableKeyNames(heavyQueue, 'cpuTarget')).toStrictEqual([
      'busyShare',
      'band',
      'everySeconds',
      'maxLanes',
      'minFreeMemoryPercent',
      'eventEverySeconds',
    ]);
    const startKeys = ['leanPnpm', 'dropEmptyHooks', 'skipMatchedInstall'];
    expect(Object.keys(knownKeys()).filter((key) => startKeys.includes(key))).toStrictEqual(
      startKeys,
    );
    expect(readSection({ cleanup: { removeMerged: false } }, 'cleanup', [])).toStrictEqual({
      cleanup: { removeMerged: false },
    });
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
    expect([
      inclusive(at, 'zero'),
      inclusive(at, 'half'),
      inclusive(at, 'over'),
      inclusive(at, 'negative'),
      inclusive(at, 'nan'),
      inclusive(at, 'infinite'),
    ]).toStrictEqual([0, 0.5, 0.25, 0.25, 0.25, 0.25]);
    expect([required(at, 'lower'), required(at, 'upper'), required(at, 'missing')]).toStrictEqual([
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
    expect(
      fields.read(
        { pool: 0, names: ['claude', 'grok'], patterns: ['^apps/', 'x$'] },
        'q',
        problems,
      ),
    ).toStrictEqual({ pool: 0, names: ['claude', 'grok'], patterns: ['^apps/', 'x$'] });
    expect(fields.read({ pool: 64, names: [], patterns: [] }, 'q', problems)).toStrictEqual({
      pool: 64,
      names: [],
      patterns: [],
    });
    expect(fields.read({ pool: AUTO_SIZE }, 'q', problems)).toStrictEqual({
      pool: AUTO_SIZE,
      names: [],
      patterns: [],
    });
    expect(
      fields.read({ pool: 65, names: ['claude', 'claude'], patterns: ['('] }, 'q', problems),
    ).toStrictEqual({ pool: 12, names: [], patterns: [] });
    expect(fields.read({ pool: 1.5, patterns: [''] }, 'q', problems)).toStrictEqual({
      pool: 12,
      names: [],
      patterns: [],
    });
    expect(problems).toStrictEqual(['q.pool', 'q.names', 'q.patterns', 'q.pool', 'q.patterns']);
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
        roomPool: { ...sample.roomPool, minFreeMemoryPercent: 100, maxSize: 0 },
        finish: { ...sample.finish, poolSize: 64, carryFacts: false },
        orderSpeed: {
          nextQuestionCacheMs: 0,
          upfrontScratch: false,
          nextQuestionWaitMs: 0,
          parallelRuns: false,
          keepUntouchedBuild: false,
        },
      }),
    );
    const config = configOf(found);
    const cpuTarget = propertyOf(config?.heavyQueue, 'cpuTarget', isRecord);
    expect(Object.keys(cpuTarget ?? {})).toStrictEqual([
      'busyShare',
      'band',
      'everySeconds',
      'minFreeMemoryPercent',
      'eventEverySeconds',
      'maxLanes',
    ]);
    expect([
      propertyOf(cpuTarget, 'maxLanes', isNumber),
      propertyOf(cpuTarget, 'minFreeMemoryPercent', isNumber),
      propertyOf(
        propertyOf(config?.heavyQueue, 'shortByCores', isRecord),
        'minFreeMemoryPercent',
        isNumber,
      ),
      propertyOf(config?.roomPool, 'minFreeMemoryPercent', isNumber),
      propertyOf(config?.roomPool, 'maxSize', isNumber),
      propertyOf(config?.finish, 'poolSize', isNumber),
      propertyOf(config?.finish, 'carryFacts', isBoolean),
      propertyOf(config?.heavyQueue, 'sharedLook', isBoolean),
      propertyOf(config?.heavyQueue, 'prepareStepsApart', isBoolean),
      propertyOf(config?.orderSpeed, 'nextQuestionWaitMs', isNumber),
      propertyOf(config?.orderSpeed, 'upfrontScratch', isBoolean),
      propertyOf(config?.orderSpeed, 'parallelRuns', isBoolean),
      propertyOf(config?.orderSpeed, 'keepUntouchedBuild', isBoolean),
    ]).toStrictEqual([256, 99, 99.5, 100, 0, 64, false, false, false, 0, false, false, false]);
    expect([cpuMemoryMessage(sample, 99.5), cpuMemoryMessage(sample, 100)]).toStrictEqual([
      'the config file has no valid heavyQueue.cpuTarget.minFreeMemoryPercent',
      'the config file has no valid heavyQueue.cpuTarget.minFreeMemoryPercent',
    ]);
  });

  it('[CSTBL-17] [regression] the committed config decodes every converted section and root start flag (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind).toBe('ok');
    if (found.kind !== 'ok') return;
    expect({
      heavyQueue: found.value.heavyQueue,
      roomPool: found.value.roomPool,
      finish: found.value.finish,
      warmStart: found.value.warmStart,
      profiles: found.value.profiles,
      orderSpeed: found.value.orderSpeed,
      cloneCare: found.value.cloneCare,
      lintParts: found.value.lintParts,
      starts: [found.value.leanPnpm, found.value.dropEmptyHooks, found.value.skipMatchedInstall],
    }).toStrictEqual({
      heavyQueue: {
        width: 3,
        shortWidth: 5,
        longGates: ['preflight', 'red-lint-types', 'lint-types'],
        slowWaitMinutes: 10,
        loadLimit: 0,
        staggerSeconds: 15,
        prepareWidth: 5,
        shortByCores: {
          loadPerCore: 1.5,
          minFreeMemoryPercent: 10,
          ownJobLanes: 12,
          widthEverySeconds: 15,
        },
        machineLoadPerCore: 0,
        cpuTarget: {
          busyShare: 0.9,
          band: 0.05,
          everySeconds: 3,
          minFreeMemoryPercent: 10,
          eventEverySeconds: 60,
          maxLanes: 24,
        },
        backgroundAgeSeconds: 600,
        sharedLook: true,
        upkeepLane: 'prepare',
        prepareStepsApart: true,
        keepPlacesMinutes: 30,
      },
      roomPool: {
        size: 'auto',
        everySeconds: 20,
        maxAgeMinutes: 1440,
        minFreeGb: 40,
        parallel: 4,
        maxSize: 24,
        loadPerCore: 2,
        minFreeMemoryPercent: 10,
        mendFirst: true,
        clone: true,
        cloneOnAsk: true,
      },
      finish: { holdSlot: false, poolSize: 'auto', carryFacts: true },
      warmStart: { enabled: true, harnesses: ['claude', 'grok'], reviewTrees: true },
      profiles: { harnesses: [] },
      orderSpeed: {
        nextQuestionCacheMs: 0,
        upfrontScratch: true,
        nextQuestionWaitMs: 3000,
        lazyRoomHarnesses: ['claude', 'grok'],
        prepareSteps: { 'code-review': [], 'red-review': ['install', 'build-lint'] },
        parallelRuns: true,
        requestSteps: ['install', 'build-lint'],
        keepUntouchedBuild: true,
      },
      cloneCare: { everyHours: 6, mergedBranches: [], mergedBranchDays: 7 },
      lintParts: { beside: true, alone: ['^apps/'] },
      starts: [true, true, true],
    });
  });
});
