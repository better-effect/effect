import { isBoolean, isNumber, isRecord, propertyOf } from '@better-effect/kernel/guards';
import {
  AUTO_SIZE,
  DEFAULT_GATE_TIMES,
  DEFAULT_HOT_RELOAD_WAIT_MINUTES,
  DEFAULT_MAX_WAIT_MINUTES,
  DEFAULT_TUNING,
} from '@better-effect/zf-model';
import type {
  BaseFollowConfig,
  BreakerConfig,
  DiskConfig,
  GateTimes,
  GitTimes,
  PoolSize,
  RetentionConfig,
  RunnerTuning,
  SessionTimes,
  SelfUpdateStop,
  TrackerTimes,
} from '@better-effect/zf-model';

export function wholeIn(
  source: unknown,
  key: string,
  fallback: number,
  min = 1,
): number | undefined {
  if (!isRecord(source) || !Object.hasOwn(source, key)) return fallback;
  const found = propertyOf(source, key, isNumber);
  const valid = found !== undefined && Number.isInteger(found) && found >= min;
  return valid ? found : undefined;
}

export function poolSizeIn(source: unknown, key: string, fallback: PoolSize): PoolSize | undefined {
  if (isRecord(source) && source[key] === AUTO_SIZE) return AUTO_SIZE;
  if (!isRecord(source) || !Object.hasOwn(source, key)) return fallback;
  return wholeIn(source, key, 0, 0);
}

export function fractionIn(source: unknown, key: string, fallback: number): number | undefined {
  if (!isRecord(source) || !Object.hasOwn(source, key)) return fallback;
  const found = propertyOf(source, key, isNumber);
  return found !== undefined && found >= 0 && found <= 1 ? found : undefined;
}

const SELF_UPDATE_STOPS: readonly SelfUpdateStop[] = Object.freeze(['resume', 'drain']);

interface Section {
  readonly whole: (key: string, fallback: number, min?: number) => number;
  readonly flag: (key: string, fallback: boolean) => boolean;
  readonly word: <W extends string>(key: string, words: readonly W[], fallback: W) => W;
  readonly part: (key: string) => Section;
}

function sectionOf(source: unknown, path: string, problems: string[]): Section {
  const named = (key: string): string => (path === '' ? key : `${path}.${key}`);
  return {
    whole: (key, fallback, min) => {
      const found = wholeIn(source, key, fallback, min);
      if (found === undefined) problems.push(named(key));
      return found ?? fallback;
    },
    flag: (key, fallback) => {
      if (!isRecord(source) || !Object.hasOwn(source, key)) return fallback;
      const found = propertyOf(source, key, isBoolean);
      if (found === undefined) problems.push(named(key));
      return found ?? fallback;
    },
    word: (key, words, fallback) => {
      if (!isRecord(source) || !Object.hasOwn(source, key)) return fallback;
      const found = words.find((word) => word === source[key]);
      if (found === undefined) problems.push(named(key));
      return found ?? fallback;
    },
    part: (key) => {
      const found = isRecord(source) && Object.hasOwn(source, key) ? source[key] : {};
      if (!isRecord(found)) problems.push(named(key));
      return sectionOf(isRecord(found) ? found : {}, named(key), problems);
    },
  };
}

function breakersOf(at: Section): BreakerConfig {
  const was = DEFAULT_TUNING.breakers;
  const failures = at.part('environmentFailures');
  return {
    environmentFailures: {
      count: failures.whole('count', was.environmentFailures.count, 0),
      windowMinutes: failures.whole('windowMinutes', was.environmentFailures.windowMinutes),
      scaleWithWorkers: failures.flag(
        'scaleWithWorkers',
        was.environmentFailures.scaleWithWorkers ?? false,
      ),
    },
    gateFaultsInRow: at.whole('gateFaultsInRow', was.gateFaultsInRow),
    coreDownSeconds: at.whole('coreDownSeconds', was.coreDownSeconds),
    holdBaseSeconds: at.whole('holdBaseSeconds', was.holdBaseSeconds),
    holdMaxMinutes: at.whole('holdMaxMinutes', was.holdMaxMinutes),
    vendorBaseMinutes: at.whole('vendorBaseMinutes', was.vendorBaseMinutes),
    vendorMaxMinutes: at.whole('vendorMaxMinutes', was.vendorMaxMinutes),
    vendorAgentErrorSlots: at.whole('vendorAgentErrorSlots', was.vendorAgentErrorSlots),
    vendorAgentErrorWindowMinutes: at.whole(
      'vendorAgentErrorWindowMinutes',
      was.vendorAgentErrorWindowMinutes,
    ),
    slotParkBaseMinutes: at.whole('slotParkBaseMinutes', was.slotParkBaseMinutes),
    slotParkMaxHours: at.whole('slotParkMaxHours', was.slotParkMaxHours),
    jobParkBaseMinutes: at.whole('jobParkBaseMinutes', was.jobParkBaseMinutes),
    holdEscalateHours: at.whole('holdEscalateHours', was.holdEscalateHours),
    probeQuietMinutes: at.whole('probeQuietMinutes', was.probeQuietMinutes),
  };
}

function retentionOf(at: Section): RetentionConfig {
  const was = DEFAULT_TUNING.retention;
  return {
    runFolderDays: at.whole('runFolderDays', was.runFolderDays),
    failedRunFolderDays: at.whole('failedRunFolderDays', was.failedRunFolderDays),
    scratchKeepDays: at.whole('scratchKeepDays', was.scratchKeepDays),
    eventsRotateMb: at.whole('eventsRotateMb', was.eventsRotateMb),
    eventsKeep: at.whole('eventsKeep', was.eventsKeep),
  };
}

function gitOf(at: Section): GitTimes {
  const was = DEFAULT_TUNING.git;
  return {
    callSeconds: at.whole('callSeconds', was.callSeconds),
    fetchSeconds: at.whole('fetchSeconds', was.fetchSeconds),
    listSeconds: at.whole('listSeconds', was.listSeconds),
    listTries: at.whole('listTries', was.listTries),
    pushMinutes: at.whole('pushMinutes', was.pushMinutes),
    ...(at.flag('direct', false) ? { direct: true } : {}),
  };
}

function sessionsOf(at: Section): SessionTimes {
  const was = DEFAULT_TUNING.sessions;
  return {
    notReadySeconds: at.whole('notReadySeconds', was.notReadySeconds),
    startSeconds: at.whole('startSeconds', was.startSeconds),
    startTries: at.whole('startTries', was.startTries),
    endRounds: at.whole('endRounds', was.endRounds),
    submitTries: at.whole('submitTries', was.submitTries),
    submitWaitSeconds: at.whole('submitWaitSeconds', was.submitWaitSeconds),
  };
}

function diskOf(at: Section): DiskConfig {
  return { minFreeGb: at.whole('minFreeGb', DEFAULT_TUNING.disk.minFreeGb) };
}

function trackerOf(at: Section): TrackerTimes {
  const callSeconds = at.whole('callSeconds', DEFAULT_TUNING.tracker.callSeconds);
  return {
    callSeconds,
    ...(at.flag('rereadLeftBlockers', false) ? { rereadLeftBlockers: true } : {}),
  };
}

function baseOf(at: Section): BaseFollowConfig {
  const was = DEFAULT_TUNING.base;
  const drain = at.whole('selfUpdateDrainMinutes', 0);
  const quiet = at.whole('selfUpdateQuietMinutes', 0, 0);
  const longest = at.whole('selfUpdateMaxWaitMinutes', DEFAULT_MAX_WAIT_MINUTES);
  const hot = at.flag('hotReload', false);
  const team = at.flag('hotReloadTeam', hot);
  const wait = at.whole('hotReloadWaitMinutes', DEFAULT_HOT_RELOAD_WAIT_MINUTES);
  return {
    follow: at.flag('follow', was.follow),
    maxLagHours: at.whole('maxLagHours', was.maxLagHours),
    installOnMove: at.flag('installOnMove', was.installOnMove),
    selfUpdateStop: at.word('selfUpdateStop', SELF_UPDATE_STOPS, was.selfUpdateStop),
    selfUpdateWaitMinutes: at.whole('selfUpdateWaitMinutes', was.selfUpdateWaitMinutes),
    ...(drain > 0 ? { selfUpdateDrainMinutes: drain } : {}),
    ...(quiet > 0 ? { selfUpdateQuietMinutes: quiet, selfUpdateMaxWaitMinutes: longest } : {}),
    ...(at.flag('hotReloadConfig', false) ? { hotReloadConfig: true } : {}),
    ...(hot ? { hotReload: hot, hotReloadWaitMinutes: wait } : {}),
    ...(team === hot ? {} : { hotReloadTeam: team }),
  };
}

function gateOf(at: Section): GateTimes {
  return {
    limitMinutes: at.whole('limitMinutes', DEFAULT_GATE_TIMES.limitMinutes),
    hangMinutes: at.whole('hangMinutes', DEFAULT_GATE_TIMES.hangMinutes),
  };
}

function gatesOf(source: unknown, at: Section): Readonly<Record<string, GateTimes>> {
  if (!isRecord(source)) return DEFAULT_TUNING.gates;
  return Object.fromEntries(Object.keys(source).map((name) => [name, gateOf(at.part(name))]));
}

export function tuningIn(root: Record<string, unknown>, problems: string[]): RunnerTuning {
  const top = sectionOf(root, '', problems);
  return {
    breakers: breakersOf(top.part('breakers')),
    retention: retentionOf(top.part('retention')),
    disk: diskOf(top.part('disk')),
    git: gitOf(top.part('git')),
    gates: gatesOf(root['gates'], top.part('gates')),
    sessions: sessionsOf(top.part('sessions')),
    tracker: trackerOf(top.part('tracker')),
    measureMinutes: top.whole('measureMinutes', DEFAULT_TUNING.measureMinutes),
    base: baseOf(top.part('base')),
  };
}
