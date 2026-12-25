import type { JSONValue } from '@better-effect/zf-model';
import type { HeavyJob } from './queue-state.ts';

const LOAD_DIGITS = 100;
export const NO_START = Number.NEGATIVE_INFINITY;

export interface GuardRule {
  readonly loadLimit: number;
  readonly staggerMs: number;
  readonly load: (() => number) | undefined;
}
export interface GuardView {
  readonly running: number;
  readonly lastStart: number;
  readonly now: number;
}
export interface Hold {
  readonly why: 'load' | 'stagger';
  readonly load: number;
}

function loadOf(rule: GuardRule): number {
  return rule.load === undefined ? 0 : rule.load();
}

function tooSoon(rule: GuardRule, view: GuardView): boolean {
  return view.now - view.lastStart < rule.staggerMs;
}

function isOff(rule: GuardRule): boolean {
  return rule.loadLimit <= 0 && rule.staggerMs <= 0;
}

export function holdOf(job: HeavyJob, rule: GuardRule, view: GuardView): Hold | undefined {
  if (isOff(rule) || job.group !== 'long' || job.follows === true || view.running === 0)
    return undefined;
  const load = loadOf(rule);
  if (tooSoon(rule, view)) return { why: 'stagger', load };
  if (rule.loadLimit > 0 && load >= rule.loadLimit) return { why: 'load', load };
  return undefined;
}

export function heldDetail(job: HeavyJob, hold: Hold): Record<string, JSONValue> {
  return {
    job: job.ref,
    label: job.label,
    why: hold.why,
    load: Math.round(hold.load * LOAD_DIGITS) / LOAD_DIGITS,
  };
}
