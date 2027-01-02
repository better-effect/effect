import { isNumber, isRecord, isString } from '@better-effect/kernel/guards';
import {
  DEFAULT_CLONE_CARE,
  DEFAULT_CPU_TARGET,
  DEFAULT_FLOW,
  DEFAULT_HEAVY_QUEUE,
  DEFAULT_ORDER_SPEED,
  DEFAULT_ROOM_POOL,
  DEFAULT_WARM_START,
  POOL_AGE_MIN,
  POOL_DISK_MIN,
  POOL_EVERY_MIN,
} from '@better-effect/zf-model';
import type { CpuTargetConfig, DirectorConfig, UpkeepLane } from '@better-effect/zf-model';
import { FINISH } from './cli-config-finish.ts';
import { LINT_PARTS } from './cli-config-lint-parts.ts';
import { prepareStepsOf, requestStepsOf } from './cli-config-prepare-steps.ts';
import {
  omitZero,
  SECTION_GROUPS,
  STALL,
  UNBLOCK,
  wordsFrom,
} from './cli-config-section-groups.ts';
import {
  flag,
  harnesses,
  list,
  optional,
  poolSize,
  ratio,
  section,
  sectionRecordIn,
  whole,
} from './cli-config-section.ts';
import type { Section, SectionTable } from './cli-config-section.ts';

export { STALL, UNBLOCK };

const FULL_PERCENT = 100;
const MOST_LANES = 256;
const MOST_BAND = 0.5;
const BRANCH_PATTERN: Readonly<RegExp> = Object.freeze(/^[\w./]+[\w./-]*\*?$/u);
const UPKEEP_LANES = Object.freeze(['short', 'prepare'] as const);

function branchesFrom(found: readonly unknown[]): readonly string[] | undefined {
  const names = found.filter(isString).filter((name) => BRANCH_PATTERN.test(name));
  return names.length === found.length ? names : undefined;
}

function nested<Value>(
  table: SectionTable<Value>,
): (at: Section, key: string) => Value | undefined {
  return (at, key) =>
    at.read(key, (found, path, problems) => {
      if (!isRecord(found)) {
        if (found !== undefined) problems.push(path);
        return undefined;
      }
      return table.read(found, path, problems);
    });
}

export const SHORT_BY_CORES = Object.freeze(
  section({
    loadPerCore: ratio(0, { min: 0, max: Infinity, excludeMin: true, required: true }),
    minFreeMemoryPercent: ratio(0, {
      min: 0,
      max: FULL_PERCENT,
      excludeMax: true,
      required: true,
    }),
    ownJobLanes: optional(whole(1)),
    widthEverySeconds: optional(whole(1)),
  }),
);

function maxLanes(at: Section, key: string): number | undefined {
  if (!at.has(key)) return undefined;
  return at.read(key, (found, path, problems) => {
    const fits = isNumber(found) && Number.isInteger(found) && found >= 1 && found <= MOST_LANES;
    if (fits) return found;
    problems.push(path);
    return undefined;
  });
}

export const CPU_TARGET = Object.freeze(
  section({
    maxLanes,
    busyShare: ratio(DEFAULT_CPU_TARGET.busyShare, { min: 0, max: 1, excludeMin: true }),
    band: ratio(DEFAULT_CPU_TARGET.band, { min: 0, max: MOST_BAND }),
    everySeconds: whole(DEFAULT_CPU_TARGET.everySeconds),
    minFreeMemoryPercent: ratio(DEFAULT_CPU_TARGET.minFreeMemoryPercent, {
      min: 0,
      max: FULL_PERCENT - 1,
    }),
    eventEverySeconds: whole(DEFAULT_CPU_TARGET.eventEverySeconds),
  }),
);

function cpuTarget(value: CpuTargetConfig): CpuTargetConfig {
  if (value.maxLanes === undefined) return value;
  const { maxLanes: lanes, ...rest } = value;
  return { ...rest, maxLanes: lanes };
}

function readTarget(at: Section, key: string): CpuTargetConfig | undefined {
  return at.read(key, (found, path, problems) => {
    if (!isRecord(found)) {
      if (found !== undefined) problems.push(path);
      return undefined;
    }
    return cpuTarget(CPU_TARGET.read(found, path, problems));
  });
}

function upkeepLane(at: Section, key: string): UpkeepLane | undefined {
  if (!at.has(key)) return undefined;
  return at.word(key, UPKEEP_LANES, 'short');
}

function prepareSteps(at: Section, key: string) {
  if (!at.has(key)) return undefined;
  return at.read(key, (found, path, problems) => prepareStepsOf(found, path, problems));
}

const HEAVY_QUEUE = Object.freeze(
  section({
    width: whole(DEFAULT_HEAVY_QUEUE.width),
    shortWidth: whole(DEFAULT_HEAVY_QUEUE.shortWidth),
    longGates: list(DEFAULT_HEAVY_QUEUE.longGates, wordsFrom),
    slowWaitMinutes: whole(DEFAULT_HEAVY_QUEUE.slowWaitMinutes),
    loadLimit: ratio(DEFAULT_HEAVY_QUEUE.loadLimit, { min: 0, max: 1 }),
    staggerSeconds: whole(DEFAULT_HEAVY_QUEUE.staggerSeconds, { min: 0 }),
    followWindowSeconds: omitZero(),
    prepareWidth: omitZero(),
    shortByCores: optional(nested(SHORT_BY_CORES)),
    machineLoadPerCore: optional(ratio(0, { min: 0, max: Infinity })),
    cpuTarget: readTarget,
    backgroundAgeSeconds: optional(whole(0), 0),
    sharedLook: optional(flag(false)),
    upkeepLane,
    prepareStepsApart: optional(flag(false)),
    keepPlacesMinutes: optional(whole(1)),
  }),
);

const ROOM_POOL = Object.freeze(
  section({
    size: poolSize(DEFAULT_ROOM_POOL.size),
    everySeconds: whole(DEFAULT_ROOM_POOL.everySeconds, { min: POOL_EVERY_MIN }),
    maxAgeMinutes: whole(DEFAULT_ROOM_POOL.maxAgeMinutes, { min: POOL_AGE_MIN }),
    minFreeGb: whole(DEFAULT_ROOM_POOL.minFreeGb, { min: POOL_DISK_MIN }),
    parallel: optional(whole(1)),
    maxSize: optional(whole(0, { min: 0 })),
    loadPerCore: optional(ratio(0, { min: 0, max: Infinity })),
    minFreeMemoryPercent: optional(ratio(0, { min: 0, max: FULL_PERCENT })),
    mendFirst: optional(flag(false)),
    clone: optional(flag(false)),
    cloneOnAsk: optional(flag(false)),
  }),
);

const WARM_START = Object.freeze(
  section({
    enabled: flag(DEFAULT_WARM_START.enabled),
    harnesses: harnesses(DEFAULT_WARM_START.harnesses),
    reviewTrees: optional(flag(false), false),
  }),
);

const PROFILES = Object.freeze(section({ harnesses: harnesses([]) }));

const ORDER_SPEED = Object.freeze(
  section({
    nextQuestionCacheMs: whole(DEFAULT_ORDER_SPEED.nextQuestionCacheMs, { min: 0 }),
    upfrontScratch: flag(DEFAULT_ORDER_SPEED.upfrontScratch),
    nextQuestionWaitMs: optional(whole(0, { min: 0 })),
    lazyRoomHarnesses: optional(harnesses([])),
    prepareSteps,
    parallelRuns: optional(flag(false)),
    requestSteps: optional(list([], requestStepsOf)),
    keepUntouchedBuild: optional(flag(false)),
  }),
);

const CLONE_CARE = Object.freeze(
  section({
    everyHours: whole(DEFAULT_CLONE_CARE.everyHours, { min: 0 }),
    mergedBranches: list(DEFAULT_CLONE_CARE.mergedBranches, branchesFrom),
    mergedBranchDays: whole(DEFAULT_CLONE_CARE.mergedBranchDays),
  }),
);

export const STARTS = Object.freeze(
  section({
    leanPnpm: optional(flag(false)),
    dropEmptyHooks: optional(flag(false)),
    skipMatchedInstall: optional(flag(false)),
  }),
);

export const ROOT_SECTIONS = Object.freeze({
  heavyQueue: HEAVY_QUEUE,
  ...SECTION_GROUPS,
  roomPool: ROOM_POOL,
  finish: FINISH,
  warmStart: WARM_START,
  profiles: PROFILES,
  orderSpeed: ORDER_SPEED,
  cloneCare: CLONE_CARE,
  lintParts: LINT_PARTS,
}) satisfies {
  readonly [Key in keyof DirectorConfig]?: SectionTable<NonNullable<DirectorConfig[Key]>>;
};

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
  if (source === undefined) {
    if (key === 'heavyQueue') return { heavyQueue: DEFAULT_HEAVY_QUEUE };
    if (key === 'warmStart') return { warmStart: DEFAULT_WARM_START };
    return {};
  }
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
