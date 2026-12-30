import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { isNumber, isRecord } from '@better-effect/kernel/guards';
import { sampleConfig } from '@better-effect/zf-testkit';
import { DEFAULT_GH_BUDGET } from '@better-effect/zf-model';
import { decodeConfig } from '../src/cli-config.ts';
import { list, section, sectionOf } from '../src/cli-config-section.ts';
import { ROOT_SECTIONS } from '../src/cli-config-sections.ts';

type Sections = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

const WRONG: Sections = Object.freeze({
  claimWalk: {
    freshReads: -1,
    queueWaitMinutes: -1,
    warmWidth: 0,
    findPull: 1,
    stopOnLimit: 1,
    listSlots: 1,
    writeWidth: -1,
    laneWaitSeconds: -1,
    shareNewWork: 1,
  },
  finishTail: { detach: 1, scratches: 1 },
  faults: {
    retryWaitsSeconds: [-1],
    requeues: -1,
    requeueSeconds: 0,
    generateTries: -1,
    keepMainOutputs: 1,
    mergeMainInRun: 1,
    requeueUntilRepeat: 1,
    waitForLimit: 1,
    testsAfterMain: 1,
  },
  intake: {
    runnerTakes: 1,
    skipIdlePass: 1,
    batch: -1,
    setsKinds: 1,
    readsOnce: 1,
    clearsEvents: 1,
  },
  prepareAhead: { states: [], count: -1, everySeconds: 9, maxAgeMinutes: 9, minFreeGb: 0 },
  readyBuffer: {
    size: -1,
    parallel: 0,
    trees: -1,
    everySeconds: 4,
    maxAgeMinutes: 1,
    keepForRun: 1,
  },
  startChecks: {
    limitSeconds: 0,
    fetchSeconds: 0,
    telemetrySeconds: 0,
    retries: -1,
    rateLimitMinutes: -1,
  },
  start: {
    claimFirst: 1,
    claimOnReady: 1,
    boardMaxAgeMinutes: 0,
    savedLogin: 1,
    renewSupervisor: 1,
    healthyMinutes: 0,
  },
  flow: {
    maxOpenPrs: -1,
    softOpenPrs: -1,
    planBuffer: -1,
    readyPlansPerPriority: -1,
    latestFirst: 1,
    startedFirst: 1,
  },
  changeFeed: { enabled: 1, everySeconds: 4, maxAgeSeconds: -1 },
  gauges: { everySeconds: -1 },
  stall: {
    ownerWaits: -1,
    afterMinutes: -1,
    maxRuns: -1,
    withoutLimit: 1,
    rootsFirst: 1,
    unblock: { enabled: 1, perPass: -1 },
  },
  sessionChecks: { enabled: 1, width: 0, command: [1] },
  ghBudget: {
    createsPerHour: 1,
    cacheEntries: -1,
    reservePercent: -1,
    shareMs: -1,
    heldEveryMs: -1,
    etagSaveMs: -1,
    writeGapMs: -1,
    claimPercent: -1,
    firstPercent: -1,
    claimCreates: -1,
    batchMs: -1,
    beatGridMs: -1,
  },
});

const LEAST: Sections = Object.freeze({
  claimWalk: {
    freshReads: 0,
    queueWaitMinutes: 0,
    warmWidth: 1,
    writeWidth: 0,
    laneWaitSeconds: 0,
  },
  finishTail: { detach: false },
  faults: {
    retryWaitsSeconds: [0],
    requeues: 0,
    requeueSeconds: 1,
    generateTries: 0,
    keepMainOutputs: false,
    mergeMainInRun: false,
    requeueUntilRepeat: false,
    waitForLimit: false,
    testsAfterMain: false,
  },
  intake: {
    runnerTakes: false,
    skipIdlePass: false,
    batch: 0,
    setsKinds: false,
    readsOnce: false,
    clearsEvents: false,
  },
  prepareAhead: {
    states: ['green'],
    count: 0,
    everySeconds: 10,
    maxAgeMinutes: 10,
    minFreeGb: 1,
  },
  readyBuffer: {
    size: 0,
    parallel: 1,
    trees: 0,
    everySeconds: 5,
    maxAgeMinutes: 2,
    keepForRun: false,
  },
  startChecks: {
    limitSeconds: 1,
    fetchSeconds: 1,
    telemetrySeconds: 1,
    retries: 0,
    rateLimitMinutes: 0,
  },
  start: {
    claimFirst: false,
    claimOnReady: false,
    boardMaxAgeMinutes: 1,
    savedLogin: false,
    renewSupervisor: false,
    healthyMinutes: 1,
  },
  flow: {
    maxOpenPrs: 0,
    softOpenPrs: 0,
    planBuffer: 0,
    readyPlansPerPriority: 0,
    latestFirst: false,
    startedFirst: false,
  },
  changeFeed: { enabled: false, everySeconds: 5, maxAgeSeconds: 0 },
  gauges: { everySeconds: 0 },
  stall: {
    afterMinutes: 0,
    maxRuns: 0,
    withoutLimit: false,
    rootsFirst: false,
    unblock: { enabled: false, perPass: 0 },
  },
  sessionChecks: { enabled: false, width: 1, command: [] },
  ghBudget: {
    createsPerHour: 0,
    cacheEntries: 0,
    reservePercent: 0,
    shareMs: 0,
    heldEveryMs: 0,
    etagSaveMs: 0,
    writeGapMs: 0,
    claimPercent: 0,
    firstPercent: 0,
    claimCreates: 0,
    batchMs: 0,
    beatGridMs: 0,
  },
});

const NAMES: readonly string[] = Object.freeze(Object.keys(WRONG));

function sectionsOf(text: string): readonly (readonly [string, unknown])[] {
  const found = decodeConfig(text);
  const value = new Map<string, unknown>(found.kind === 'ok' ? Object.entries(found.value) : []);
  return NAMES.map((name) => [name, value.get(name)] as const);
}

function messageOf(patch: Record<string, unknown>): string | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'failure' ? found.error.message : undefined;
}

function turned(source: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(source).toReversed());
}

describe('the config sections of whole numbers, flags and short lists as tables of the section reader', () => {
  it('[CNFT-01] a list field takes what its check gives, gives the fallback for a missing key, and names a list that the check refuses or a value that is no list (valid, invalid)', () => {
    const numbers = (found: readonly unknown[]): readonly number[] | undefined => {
      const kept = found.filter(isNumber);
      return kept.length === found.length ? kept.toReversed() : undefined;
    };
    const table = section({ n: list([7, 8], numbers) });
    const problems: string[] = [];
    const read = (source: unknown): unknown => table.read(source, 'box', problems);
    expect([read({ n: [1, 2] }), read({ n: [] }), read({}), read(null)]).toStrictEqual([
      { n: [2, 1] },
      { n: [] },
      { n: [7, 8] },
      { n: [7, 8] },
    ]);
    expect(problems).toStrictEqual([]);
    expect([
      read({ n: [1, 'x'] }),
      read({ n: '12' }),
      read({ n: null }),
      read({ n: { length: 0 } }),
    ]).toStrictEqual([{ n: [7, 8] }, { n: [7, 8] }, { n: [7, 8] }, { n: [7, 8] }]);
    expect(problems).toStrictEqual(['box.n', 'box.n', 'box.n', 'box.n']);
  });

  it('[CNFT-02] a field refuses its own value with the reason after the dotted name, and with the bare key at the root (invalid)', () => {
    const problems: string[] = [];
    sectionOf({}, 'box', problems).refuse('n', ' (why)');
    sectionOf({}, '', problems).refuse('n');
    expect(problems).toStrictEqual(['box.n (why)', 'n']);
  });

  it('[CNFT-03] each converted section has a root table that holds its keys in the order of the messages (valid)', () => {
    const tables: Readonly<Record<string, { readonly keys: object }>> = ROOT_SECTIONS;
    const names = NAMES.filter((name) => name !== 'stall');
    expect(names.map((name) => [name, Object.keys(tables[name]?.keys ?? {})])).toStrictEqual(
      names.map((name) => [name, Object.keys(WRONG[name] ?? {})]),
    );
  });

  it('[CNFT-04] [regression] the config file of the repository gives each converted section as it is written, with the default of the one key that it leaves out (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const text = readFileSync(file, 'utf8');
    const parsed: unknown = JSON.parse(text);
    const written = new Map<string, unknown>(isRecord(parsed) ? Object.entries(parsed) : []);
    expect(NAMES.filter((name) => !isRecord(written.get(name)))).toStrictEqual([]);
    const budget = written.get('ghBudget');
    written.set('ghBudget', {
      ...(isRecord(budget) ? budget : {}),
      etagSaveMs: DEFAULT_GH_BUDGET.etagSaveMs,
    });
    expect(sectionsOf(text)).toStrictEqual(NAMES.map((name) => [name, written.get(name)]));
  });

  it('[CNFT-05] [regression] each least value, each false that is kept and each empty list comes back as written (valid)', () => {
    expect(sectionsOf(JSON.stringify({ ...sampleConfig(), ...LEAST }))).toStrictEqual(
      Object.entries(LEAST),
    );
  });

  it('[CNFT-06] [regression] a wrong value of each key is named in the order of the readers and not of the file, and so is an empty command word (invalid)', () => {
    const file = Object.fromEntries(
      Object.entries(WRONG).map(([name, keys]) => [name, turned(keys)]),
    );
    expect(messageOf(file)).toBe(
      'the config file has no valid claimWalk.freshReads, claimWalk.queueWaitMinutes, claimWalk.warmWidth, claimWalk.findPull, claimWalk.stopOnLimit, claimWalk.listSlots, claimWalk.writeWidth, claimWalk.laneWaitSeconds, claimWalk.shareNewWork, finishTail.detach, finishTail.scratches, faults.retryWaitsSeconds, faults.requeues, faults.requeueSeconds, faults.generateTries, faults.keepMainOutputs, faults.mergeMainInRun, faults.requeueUntilRepeat, faults.waitForLimit, faults.testsAfterMain, intake.runnerTakes, intake.skipIdlePass, intake.batch, intake.setsKinds, intake.readsOnce, intake.clearsEvents, prepareAhead.states, prepareAhead.count, prepareAhead.everySeconds, prepareAhead.maxAgeMinutes, prepareAhead.minFreeGb, readyBuffer.size, readyBuffer.parallel, readyBuffer.trees, readyBuffer.everySeconds, readyBuffer.maxAgeMinutes, readyBuffer.keepForRun, startChecks.limitSeconds, startChecks.fetchSeconds, startChecks.telemetrySeconds, startChecks.retries, startChecks.rateLimitMinutes, start.claimFirst, start.claimOnReady, start.boardMaxAgeMinutes, start.savedLogin, start.renewSupervisor, start.healthyMinutes, flow.maxOpenPrs, flow.softOpenPrs, flow.planBuffer, flow.readyPlansPerPriority, flow.latestFirst, flow.startedFirst, changeFeed.enabled, changeFeed.everySeconds, changeFeed.maxAgeSeconds, gauges.everySeconds, stall.ownerWaits, stall.afterMinutes, stall.maxRuns, stall.withoutLimit, stall.rootsFirst, stall.unblock.enabled, stall.unblock.perPass, sessionChecks.enabled, sessionChecks.width, sessionChecks.command, ghBudget.createsPerHour (use 0 for no limit, or at least 2: a new issue with a parent needs 2 creates), ghBudget.cacheEntries, ghBudget.reservePercent, ghBudget.shareMs, ghBudget.heldEveryMs, ghBudget.etagSaveMs, ghBudget.writeGapMs, ghBudget.claimPercent, ghBudget.firstPercent, ghBudget.claimCreates, ghBudget.batchMs, ghBudget.beatGridMs',
    );
    expect(messageOf({ sessionChecks: { command: [''] } })).toBe(
      'the config file has no valid sessionChecks.command',
    );
  });

  it('[CNFT-07] [regression] a soft level of open PRs equal to the maximum is kept, and one above it is named after the other keys (valid, invalid)', () => {
    const found = decodeConfig(
      JSON.stringify({ ...sampleConfig(), flow: { maxOpenPrs: 10, softOpenPrs: 10 } }),
    );
    expect(found.kind === 'ok' ? found.value.flow : undefined).toStrictEqual({
      maxOpenPrs: 10,
      softOpenPrs: 10,
      planBuffer: 0,
      readyPlansPerPriority: 5,
    });
    expect(messageOf({ flow: { maxOpenPrs: 10, softOpenPrs: 11, latestFirst: 1 } })).toBe(
      'the config file has no valid flow.latestFirst, flow.softOpenPrs',
    );
  });
});
