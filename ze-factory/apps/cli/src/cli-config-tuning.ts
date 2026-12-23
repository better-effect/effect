import { isBoolean, isNumber, isRecord, propertyOf } from '@better-effect/kernel/guards';
import { DEFAULT_GATE_TIMES, DEFAULT_TUNING } from '@better-effect/zf-model';
import type {
  BaseFollowConfig,
  BreakerConfig,
  DiskConfig,
  GateTimes,
  GitTimes,
  RetentionConfig,
  RunnerTuning,
  SessionTimes,
  TrackerTimes,
} from '@better-effect/zf-model';

const MINUTES_MAX = 10_080;
const HOURS_MAX = 720;
const SECONDS_MAX = 86_400;
const DAYS_MAX = 3650;
const KEEP_MAX = 50;
const GB_MAX = 10_000;
const MB_MAX = 100_000;
const COUNT_MAX = 1000;
const TRIES_MAX = 100;

export function wholeIn(
  source: unknown,
  key: string,
  fallback: number,
  max: number,
  min = 1,
): number | undefined {
  if (!isRecord(source) || !Object.hasOwn(source, key)) return fallback;
  const found = propertyOf(source, key, isNumber);
  const valid = found !== undefined && Number.isInteger(found) && found >= min && found <= max;
  return valid ? found : undefined;
}

export function fractionIn(source: unknown, key: string, fallback: number): number | undefined {
  if (!isRecord(source) || !Object.hasOwn(source, key)) return fallback;
  const found = propertyOf(source, key, isNumber);
  return found !== undefined && found >= 0 && found <= 1 ? found : undefined;
}

interface Section {
  readonly whole: (key: string, fallback: number, max: number) => number;
  readonly flag: (key: string, fallback: boolean) => boolean;
  readonly part: (key: string) => Section;
}

function sectionOf(source: unknown, path: string, problems: string[]): Section {
  const named = (key: string): string => (path === '' ? key : `${path}.${key}`);
  return {
    whole: (key, fallback, max) => {
      const found = wholeIn(source, key, fallback, max);
      if (found === undefined) problems.push(named(key));
      return found ?? fallback;
    },
    flag: (key, fallback) => {
      if (!isRecord(source) || !Object.hasOwn(source, key)) return fallback;
      const found = propertyOf(source, key, isBoolean);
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
      count: failures.whole('count', was.environmentFailures.count, COUNT_MAX),
      windowMinutes: failures.whole(
        'windowMinutes',
        was.environmentFailures.windowMinutes,
        MINUTES_MAX,
      ),
    },
    gateFaultsInRow: at.whole('gateFaultsInRow', was.gateFaultsInRow, TRIES_MAX),
    coreDownSeconds: at.whole('coreDownSeconds', was.coreDownSeconds, SECONDS_MAX),
    holdBaseSeconds: at.whole('holdBaseSeconds', was.holdBaseSeconds, SECONDS_MAX),
    holdMaxMinutes: at.whole('holdMaxMinutes', was.holdMaxMinutes, MINUTES_MAX),
    vendorBaseMinutes: at.whole('vendorBaseMinutes', was.vendorBaseMinutes, MINUTES_MAX),
    vendorMaxMinutes: at.whole('vendorMaxMinutes', was.vendorMaxMinutes, MINUTES_MAX),
    slotParkBaseMinutes: at.whole('slotParkBaseMinutes', was.slotParkBaseMinutes, MINUTES_MAX),
    slotParkMaxHours: at.whole('slotParkMaxHours', was.slotParkMaxHours, HOURS_MAX),
    jobParkBaseMinutes: at.whole('jobParkBaseMinutes', was.jobParkBaseMinutes, MINUTES_MAX),
    holdEscalateHours: at.whole('holdEscalateHours', was.holdEscalateHours, HOURS_MAX),
    probeQuietMinutes: at.whole('probeQuietMinutes', was.probeQuietMinutes, MINUTES_MAX),
  };
}

function retentionOf(at: Section): RetentionConfig {
  const was = DEFAULT_TUNING.retention;
  return {
    runFolderDays: at.whole('runFolderDays', was.runFolderDays, DAYS_MAX),
    failedRunFolderDays: at.whole('failedRunFolderDays', was.failedRunFolderDays, DAYS_MAX),
    scratchKeepDays: at.whole('scratchKeepDays', was.scratchKeepDays, DAYS_MAX),
    eventsRotateMb: at.whole('eventsRotateMb', was.eventsRotateMb, MB_MAX),
    eventsKeep: at.whole('eventsKeep', was.eventsKeep, KEEP_MAX),
  };
}

function gitOf(at: Section): GitTimes {
  const was = DEFAULT_TUNING.git;
  return {
    callSeconds: at.whole('callSeconds', was.callSeconds, SECONDS_MAX),
    fetchSeconds: at.whole('fetchSeconds', was.fetchSeconds, SECONDS_MAX),
    pushMinutes: at.whole('pushMinutes', was.pushMinutes, MINUTES_MAX),
  };
}

function sessionsOf(at: Section): SessionTimes {
  const was = DEFAULT_TUNING.sessions;
  return {
    notReadySeconds: at.whole('notReadySeconds', was.notReadySeconds, SECONDS_MAX),
    startSeconds: at.whole('startSeconds', was.startSeconds, SECONDS_MAX),
    startTries: at.whole('startTries', was.startTries, TRIES_MAX),
    endRounds: at.whole('endRounds', was.endRounds, TRIES_MAX),
  };
}

function diskOf(at: Section): DiskConfig {
  return { minFreeGb: at.whole('minFreeGb', DEFAULT_TUNING.disk.minFreeGb, GB_MAX) };
}

function trackerOf(at: Section): TrackerTimes {
  return { callSeconds: at.whole('callSeconds', DEFAULT_TUNING.tracker.callSeconds, SECONDS_MAX) };
}

function baseOf(at: Section): BaseFollowConfig {
  const was = DEFAULT_TUNING.base;
  const drain = at.whole('selfUpdateDrainMinutes', 0, Number.MAX_SAFE_INTEGER);
  return {
    follow: at.flag('follow', was.follow),
    maxLagHours: at.whole('maxLagHours', was.maxLagHours, HOURS_MAX),
    installOnMove: at.flag('installOnMove', was.installOnMove),
    ...(drain > 0 ? { selfUpdateDrainMinutes: drain } : {}),
  };
}

function gateOf(at: Section): GateTimes {
  return {
    limitMinutes: at.whole('limitMinutes', DEFAULT_GATE_TIMES.limitMinutes, MINUTES_MAX),
    hangMinutes: at.whole('hangMinutes', DEFAULT_GATE_TIMES.hangMinutes, MINUTES_MAX),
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
    measureMinutes: top.whole('measureMinutes', DEFAULT_TUNING.measureMinutes, MINUTES_MAX),
    base: baseOf(top.part('base')),
  };
}
