import { isBoolean } from '@better-effect/kernel/guards';
import { DEFAULT_FLOW, DEFAULT_READY_PLANS } from '@better-effect/zf-model';
import type { FlowConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';
import { wholeIn } from './cli-config-tuning.ts';

type Switch = 'latestFirst' | 'startedFirst';
type Limit = Exclude<keyof FlowConfig, Switch>;

const KEY = 'flow';
const DEFAULTS: Readonly<Record<Limit, number>> = Object.freeze({
  maxOpenPrs: DEFAULT_FLOW.maxOpenPrs,
  softOpenPrs: DEFAULT_FLOW.softOpenPrs,
  planBuffer: DEFAULT_FLOW.planBuffer,
  readyPlansPerPriority: DEFAULT_READY_PLANS,
});

export function flowIn(root: unknown, problems: string[]): { readonly flow?: FlowConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const whole = (key: Limit): number => {
    const found = wholeIn(section, key, DEFAULTS[key], 0);
    if (found === undefined) problems.push(`${KEY}.${key}`);
    return found ?? DEFAULTS[key];
  };
  const switched = (key: Switch): Partial<FlowConfig> => {
    const found = section[key];
    if (Object.hasOwn(section, key) && !isBoolean(found)) problems.push(`${KEY}.${key}`);
    return isBoolean(found) ? { [key]: found } : {};
  };
  const flow = {
    maxOpenPrs: whole('maxOpenPrs'),
    softOpenPrs: whole('softOpenPrs'),
    planBuffer: whole('planBuffer'),
    readyPlansPerPriority: whole('readyPlansPerPriority'),
    ...switched('latestFirst'),
    ...switched('startedFirst'),
  };
  if (flow.maxOpenPrs > 0 && flow.softOpenPrs > flow.maxOpenPrs) {
    problems.push(`${KEY}.softOpenPrs`);
  }
  return { flow };
}
