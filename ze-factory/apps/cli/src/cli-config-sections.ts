import { isNumber, isRecord, isString } from '@better-effect/kernel/guards';
import {
  AHEAD_AGE_MIN,
  AHEAD_DISK_MIN,
  AHEAD_EVERY_MIN,
  AHEAD_STATE_NAMES,
  CREATES_MIN,
  DEFAULT_CHANGE_FEED,
  DEFAULT_CLAIM_WALK,
  DEFAULT_CLEANUP,
  DEFAULT_DETACHED_JOBS,
  DEFAULT_EARLY_GATES,
  DEFAULT_FLOW,
  DEFAULT_GATE_JUDGE,
  DEFAULT_GAUGES,
  DEFAULT_GH_BUDGET,
  DEFAULT_INTAKE,
  DEFAULT_JOBS,
  DEFAULT_PREPARE_AHEAD,
  DEFAULT_PR_LINES,
  DEFAULT_READY_BUFFER,
  DEFAULT_READY_PLANS,
  DEFAULT_SESSION_CHECKS,
  DEFAULT_STAGE_VIEWS,
  DEFAULT_STALL,
  DEFAULT_START,
  DEFAULT_START_CHECKS,
  DEFAULT_UNBLOCK,
  FAULTS_OFF,
  READY_AGE_MIN,
  READY_EVERY_MIN,
  READY_PARALLEL_MIN,
} from '@better-effect/zf-model';
import type { AheadState, DirectorConfig } from '@better-effect/zf-model';
import { flag, list, optional, section, sectionRecordIn, whole } from './cli-config-section.ts';
import type { Section, SectionTable } from './cli-config-section.ts';

const CHANGE_FEED_EVERY_MIN = 5;

function omitZero() {
  return optional(whole(0, { min: 0 }), 0);
}

function fromZero(fallback: number) {
  return whole(fallback, { min: 0 });
}

function omitFalse() {
  return optional(flag(false), false);
}

function statesFrom(found: readonly unknown[]): readonly AheadState[] | undefined {
  const states = AHEAD_STATE_NAMES.filter((name) => found.includes(name));
  const same = states.length === found.length && new Set(found).size === found.length;
  return same && found.length > 0 ? states : undefined;
}

function waitsFrom(found: readonly unknown[]): readonly number[] | undefined {
  const waits = found.filter(isNumber);
  const valid = waits.every((wait) => Number.isInteger(wait) && wait >= 0);
  return valid && waits.length === found.length ? waits : undefined;
}

function wordsFrom(found: readonly unknown[]): readonly string[] | undefined {
  const words = found.filter(isString);
  return words.length === found.length && !words.includes('') ? words : undefined;
}

function createsPerHour(at: Section, key: string): number {
  const found = at.whole(key, DEFAULT_GH_BUDGET.createsPerHour, 0);
  if (found > 0 && found < CREATES_MIN) {
    at.refuse(
      key,
      ` (use 0 for no limit, or at least ${String(CREATES_MIN)}: a new issue with a parent needs ${String(CREATES_MIN)} creates)`,
    );
  }
  return found;
}

export const QUEUE_LIMITS = Object.freeze(
  section({
    followWindowSeconds: omitZero(),
    prepareWidth: omitZero(),
  }),
);

export const QUEUE_AGE = Object.freeze(section({ backgroundAgeSeconds: optional(whole(0), 0) }));

export const ROOT_SECTIONS = Object.freeze({
  cleanup: Object.freeze(
    section({
      removeMerged: flag(DEFAULT_CLEANUP.removeMerged),
      passSeconds: omitZero(),
    }),
  ),
  detachedJobs: Object.freeze(section({ enabled: flag(DEFAULT_DETACHED_JOBS.enabled) })),
  earlyGates: Object.freeze(section({ enabled: flag(DEFAULT_EARLY_GATES.enabled) })),
  gateJudge: Object.freeze(section({ exact: flag(DEFAULT_GATE_JUDGE.exact) })),
  jobs: Object.freeze(section({ fromAnswer: flag(DEFAULT_JOBS.fromAnswer) })),
  prLines: Object.freeze(
    section({ everyMinutes: whole(DEFAULT_PR_LINES.everyMinutes, { min: 0 }) }),
  ),
  stageViews: Object.freeze(section({ perPass: whole(DEFAULT_STAGE_VIEWS.perPass, { min: 0 }) })),
  claimWalk: Object.freeze(
    section({
      freshReads: fromZero(DEFAULT_CLAIM_WALK.freshReads),
      queueWaitMinutes: optional(fromZero(0)),
      warmWidth: optional(whole(1)),
      findPull: omitFalse(),
      stopOnLimit: omitFalse(),
      listSlots: omitFalse(),
      writeWidth: optional(fromZero(0)),
      laneWaitSeconds: optional(fromZero(0)),
      shareNewWork: omitFalse(),
    }),
  ),
  finishTail: Object.freeze(section({ detach: flag(false), scratches: omitFalse() })),
  faults: Object.freeze(
    section({
      retryWaitsSeconds: list(FAULTS_OFF.retryWaitsSeconds, waitsFrom),
      requeues: fromZero(FAULTS_OFF.requeues),
      requeueSeconds: whole(FAULTS_OFF.requeueSeconds),
      generateTries: fromZero(FAULTS_OFF.generateTries ?? 0),
      keepMainOutputs: flag(false),
      mergeMainInRun: flag(false),
      requeueUntilRepeat: optional(flag(false)),
      waitForLimit: optional(flag(false)),
      testsAfterMain: optional(flag(false)),
    }),
  ),
  intake: Object.freeze(
    section({
      runnerTakes: flag(DEFAULT_INTAKE.runnerTakes),
      skipIdlePass: flag(DEFAULT_INTAKE.skipIdlePass),
      batch: optional(fromZero(0)),
      setsKinds: optional(flag(false)),
      readsOnce: optional(flag(false)),
      clearsEvents: optional(flag(false)),
    }),
  ),
  prepareAhead: Object.freeze(
    section({
      states: list(DEFAULT_PREPARE_AHEAD.states, statesFrom),
      count: fromZero(DEFAULT_PREPARE_AHEAD.count),
      everySeconds: whole(DEFAULT_PREPARE_AHEAD.everySeconds, { min: AHEAD_EVERY_MIN }),
      maxAgeMinutes: whole(DEFAULT_PREPARE_AHEAD.maxAgeMinutes, { min: AHEAD_AGE_MIN }),
      minFreeGb: whole(DEFAULT_PREPARE_AHEAD.minFreeGb, { min: AHEAD_DISK_MIN }),
    }),
  ),
  readyBuffer: Object.freeze(
    section({
      size: fromZero(DEFAULT_READY_BUFFER.size),
      parallel: whole(DEFAULT_READY_BUFFER.parallel, { min: READY_PARALLEL_MIN }),
      trees: fromZero(DEFAULT_READY_BUFFER.trees),
      everySeconds: whole(DEFAULT_READY_BUFFER.everySeconds, { min: READY_EVERY_MIN }),
      maxAgeMinutes: whole(DEFAULT_READY_BUFFER.maxAgeMinutes, { min: READY_AGE_MIN }),
      keepForRun: optional(flag(false)),
    }),
  ),
  startChecks: Object.freeze(
    section({
      limitSeconds: whole(DEFAULT_START_CHECKS.limitSeconds),
      fetchSeconds: whole(DEFAULT_START_CHECKS.fetchSeconds),
      telemetrySeconds: whole(DEFAULT_START_CHECKS.telemetrySeconds),
      retries: fromZero(DEFAULT_START_CHECKS.retries),
      rateLimitMinutes: fromZero(DEFAULT_START_CHECKS.rateLimitMinutes ?? 0),
    }),
  ),
  start: Object.freeze(
    section({
      claimFirst: flag(DEFAULT_START.claimFirst),
      claimOnReady: flag(DEFAULT_START.claimOnReady),
      boardMaxAgeMinutes: whole(DEFAULT_START.boardMaxAgeMinutes),
      savedLogin: flag(DEFAULT_START.savedLogin),
      renewSupervisor: flag(DEFAULT_START.renewSupervisor),
      healthyMinutes: whole(DEFAULT_START.healthyMinutes),
    }),
  ),
  flow: Object.freeze(
    section({
      maxOpenPrs: fromZero(DEFAULT_FLOW.maxOpenPrs),
      softOpenPrs: fromZero(DEFAULT_FLOW.softOpenPrs),
      planBuffer: fromZero(DEFAULT_FLOW.planBuffer),
      readyPlansPerPriority: fromZero(DEFAULT_READY_PLANS),
      latestFirst: optional(flag(false)),
      startedFirst: optional(flag(false)),
    }),
  ),
  changeFeed: Object.freeze(
    section({
      enabled: flag(DEFAULT_CHANGE_FEED.enabled),
      everySeconds: whole(DEFAULT_CHANGE_FEED.everySeconds, { min: CHANGE_FEED_EVERY_MIN }),
      maxAgeSeconds: fromZero(DEFAULT_CHANGE_FEED.maxAgeSeconds),
    }),
  ),
  gauges: Object.freeze(section({ everySeconds: fromZero(DEFAULT_GAUGES.everySeconds) })),
  sessionChecks: Object.freeze(
    section({
      enabled: flag(DEFAULT_SESSION_CHECKS.enabled),
      width: whole(DEFAULT_SESSION_CHECKS.width),
      command: list(DEFAULT_SESSION_CHECKS.command, wordsFrom),
    }),
  ),
  ghBudget: Object.freeze(
    section({
      createsPerHour,
      cacheEntries: fromZero(DEFAULT_GH_BUDGET.cacheEntries),
      reservePercent: fromZero(DEFAULT_GH_BUDGET.reservePercent),
      shareMs: fromZero(DEFAULT_GH_BUDGET.shareMs),
      heldEveryMs: fromZero(DEFAULT_GH_BUDGET.heldEveryMs),
      etagSaveMs: fromZero(DEFAULT_GH_BUDGET.etagSaveMs),
      writeGapMs: fromZero(DEFAULT_GH_BUDGET.writeGapMs),
      claimPercent: fromZero(DEFAULT_GH_BUDGET.claimPercent),
      firstPercent: fromZero(DEFAULT_GH_BUDGET.firstPercent),
      claimCreates: fromZero(DEFAULT_GH_BUDGET.claimCreates),
      batchMs: fromZero(DEFAULT_GH_BUDGET.batchMs),
      beatGridMs: fromZero(DEFAULT_GH_BUDGET.beatGridMs),
    }),
  ),
}) satisfies {
  readonly [Key in keyof DirectorConfig]?: SectionTable<NonNullable<DirectorConfig[Key]>>;
};

export const STALL = Object.freeze(
  section({
    ownerWaits: omitZero(),
    afterMinutes: fromZero(DEFAULT_STALL.afterMinutes),
    maxRuns: fromZero(DEFAULT_STALL.maxRuns),
    withoutLimit: optional(flag(false)),
    rootsFirst: optional(flag(false)),
  }),
);

export const UNBLOCK = Object.freeze(
  section({
    enabled: flag(DEFAULT_UNBLOCK.enabled),
    perPass: fromZero(DEFAULT_UNBLOCK.perPass),
  }),
);

type SectionKey = keyof typeof ROOT_SECTIONS;

export function readSection<Key extends SectionKey>(
  root: unknown,
  key: Key,
  problems: string[],
): Pick<DirectorConfig, Key>;
export function readSection(
  root: unknown,
  key: SectionKey,
  problems: string[],
): Partial<DirectorConfig> {
  const source = sectionRecordIn(root, key, problems);
  if (source === undefined) return {};
  const count = problems.length;
  const value = ROOT_SECTIONS[key].read(source, key, problems);
  const dropped =
    key === 'cleanup' || key === 'detachedJobs' || key === 'gateJudge' || key === 'jobs';
  return dropped && count !== problems.length ? {} : { [key]: value };
}

export function flowIn(root: unknown, problems: string[]): Pick<DirectorConfig, 'flow'> {
  const found = readSection(root, 'flow', problems);
  const { maxOpenPrs, softOpenPrs } = found.flow ?? DEFAULT_FLOW;
  if (maxOpenPrs > 0 && softOpenPrs > maxOpenPrs) problems.push('flow.softOpenPrs');
  return found;
}

export function stallIn(root: unknown, problems: string[]): Pick<DirectorConfig, 'stall'> {
  const source = sectionRecordIn(root, 'stall', problems);
  if (source === undefined) return {};
  const stall = STALL.read(source, 'stall', problems);
  if (!Object.hasOwn(source, 'unblock')) return { stall };
  const { unblock } = source;
  if (!isRecord(unblock)) problems.push('stall.unblock');
  return { stall: { ...stall, unblock: UNBLOCK.read(unblock, 'stall.unblock', problems) } };
}
