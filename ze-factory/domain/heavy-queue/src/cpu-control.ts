import { settleSync } from '@better-effect/kernel';
import type { CpuTargetConfig, CpuTimes, JSONValue } from '@better-effect/zf-model';

const SECOND_MS = 1000;
const FULL_PERCENT = 100;
const STREAK = 2;
const STALE_SAMPLES = 4;
const MOST_AT_ONCE = 4;
const CORES_PER_JOB = 2;

export type CpuBy = 'start' | 'hold' | 'under' | 'over' | 'memory' | 'unread';

export interface CpuRule extends CpuTargetConfig {
  readonly cores: number;
  readonly startLanes: number;
}

export interface CpuReads {
  readonly times: () => CpuTimes;
  readonly freeMemory: () => number;
}

export interface CpuView {
  readonly running: number;
  readonly waiting: number;
}

export interface CpuLanes {
  readonly lanes: number;
  readonly by: CpuBy;
  readonly detail?: Record<string, JSONValue>;
}

export interface CpuControl {
  readonly most: number;
  readonly lanesAt: (now: number, view: CpuView) => CpuLanes;
}

interface Sample {
  readonly busy: number;
  readonly freeMemory: number;
}

function rounded(value: number): number {
  return Math.round(value * FULL_PERCENT) / FULL_PERCENT;
}

export function mostLanesOf(rule: Pick<CpuRule, 'cores' | 'maxLanes'>): number {
  return Math.max(1, rule.maxLanes ?? rule.cores);
}

function raisedBy(rule: CpuRule, busy: number): number {
  const jobs = Math.floor(((rule.busyShare - busy) * rule.cores) / CORES_PER_JOB);
  return Math.min(MOST_AT_ONCE, Math.max(1, jobs));
}

function wishOf(rule: CpuRule, sample: Sample, lanes: number, view: CpuView): CpuBy {
  if (sample.freeMemory * FULL_PERCENT < rule.minFreeMemoryPercent) return 'memory';
  if (Number.isNaN(sample.busy)) return 'unread';
  if (sample.busy > rule.busyShare + rule.band) return 'over';
  const wanted = view.waiting > 0 && view.running >= lanes;
  return wanted && sample.busy < rule.busyShare - rule.band ? 'under' : 'hold';
}

export function cpuControl(rule: CpuRule, reads: CpuReads): CpuControl {
  const most = mostLanesOf(rule);
  const every = rule.everySeconds * SECOND_MS;
  let lanes = Math.min(most, Math.max(1, rule.startLanes));
  let by: CpuBy = 'start';
  let last: (CpuTimes & { readonly at: number }) | undefined;
  let wish: CpuBy = 'hold';
  let streak = 0;
  let toldAt: number | undefined;
  const seen: { busy: number; lanes: number }[] = [];

  const decide = (sample: Sample, view: CpuView): void => {
    const next = wishOf(rule, sample, lanes, view);
    streak = next === wish ? streak + 1 : 1;
    wish = next;
    if (next === 'memory') lanes = Math.max(1, Math.floor(Math.min(lanes, view.running) / 2));
    else if (streak < STREAK) return;
    else if (next === 'over') lanes = Math.max(1, Math.min(lanes, view.running) - 1);
    else if (next === 'under') lanes = Math.min(most, lanes + raisedBy(rule, sample.busy));
    by = next;
    streak = 0;
  };

  const noted = (
    now: number,
    sample: Sample,
    view: CpuView,
  ): Record<string, JSONValue> | undefined => {
    if (!Number.isNaN(sample.busy)) seen.push({ busy: rounded(sample.busy), lanes });
    if (toldAt !== undefined && now - toldAt < rule.eventEverySeconds * SECOND_MS) return undefined;
    toldAt = now;
    const samples = seen.splice(0);
    return {
      lanes,
      by,
      target: rule.busyShare,
      ...view,
      freeMemoryPercent: Math.round(sample.freeMemory * FULL_PERCENT),
      busy: samples.map((each) => each.busy),
      widths: samples.map((each) => each.lanes),
    };
  };

  const sampled = (now: number, view: CpuView): Record<string, JSONValue> | undefined => {
    const read = settleSync(() => ({ ...reads.times(), freeMemory: reads.freeMemory() }));
    if (read.kind !== 'ok') {
      last = undefined;
      by = 'unread';
      return undefined;
    }
    const { busy, total, freeMemory } = read.value;
    const before = last;
    last = { busy, total, at: now };
    if (before === undefined || now - before.at > every * STALE_SAMPLES) return undefined;
    const spent = total - before.total;
    const sample = { busy: spent > 0 ? (busy - before.busy) / spent : Number.NaN, freeMemory };
    decide(sample, view);
    return noted(now, sample, view);
  };

  return {
    most,
    lanesAt: (now, view) => {
      const due = last === undefined || now - last.at >= every;
      const detail = due ? sampled(now, view) : undefined;
      return { lanes, by, ...(detail === undefined ? {} : { detail }) };
    },
  };
}
