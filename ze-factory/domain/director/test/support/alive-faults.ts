export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

export type FaultKind =
  | 'tracker'
  | 'provider'
  | 'gate'
  | 'behind'
  | 'disk'
  | 'core'
  | 'burst'
  | 'screen'
  | 'selfUpdate';

export interface FaultWindow {
  readonly kind: FaultKind;
  readonly fromMs: number;
  readonly toMs: number;
}

export interface SleepAt {
  readonly atMs: number;
  readonly lastsMs: number;
}

export interface Schedule {
  readonly windows: readonly FaultWindow[];
  readonly sleeps: readonly SleepAt[];
}

export function windowOf(
  kind: FaultKind,
  day: number,
  startHour: number,
  hours: number,
): FaultWindow {
  const fromMs = day * DAY_MS + startHour * HOUR_MS;
  return { kind, fromMs, toMs: fromMs + hours * HOUR_MS };
}

export const NINETY_DAYS: Schedule = Object.freeze({
  windows: Object.freeze([
    windowOf('tracker', 3, 9, 2),
    windowOf('selfUpdate', 3, 9.5, 0.25),
    windowOf('provider', 10, 6, 5),
    windowOf('core', 25, 14, 0.5),
    windowOf('gate', 30, 2, 24),
    windowOf('behind', 30, 2, 24),
    windowOf('screen', 35, 8, 3),
    windowOf('disk', 40, 11, 3),
    windowOf('burst', 50, 5, 3),
    windowOf('selfUpdate', 60, 12, 0.25),
    windowOf('tracker', 70, 3, 2),
    windowOf('provider', 80, 1, 5),
  ]),
  sleeps: Object.freeze([{ atMs: 20 * DAY_MS + 22 * HOUR_MS, lastsMs: 8 * HOUR_MS }]),
});

export function activeAt(schedule: Schedule, kind: FaultKind, atMs: number): boolean {
  return schedule.windows.some(
    (each) => each.kind === kind && atMs >= each.fromMs && atMs < each.toMs,
  );
}

export function anyActiveAt(schedule: Schedule, atMs: number): boolean {
  return schedule.windows.some((each) => atMs >= each.fromMs && atMs < each.toMs);
}

export function quietSince(schedule: Schedule, atMs: number): number {
  const ends = schedule.windows.filter((each) => each.toMs <= atMs).map((each) => each.toMs);
  const slept = schedule.sleeps.filter((each) => each.atMs <= atMs).map((each) => each.atMs);
  return Math.max(0, ...ends, ...slept);
}
