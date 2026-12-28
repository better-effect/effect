import { isBoolean } from '@better-effect/kernel/guards';
import { DEFAULT_FLOW } from '@better-effect/zf-model';
import type { FlowConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';
import { wholeIn } from './cli-config-tuning.ts';

type Switch = 'latestFirst' | 'startedFirst';

const KEY = 'flow';

export function flowIn(root: unknown, problems: string[]): { readonly flow?: FlowConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const whole = (key: Exclude<keyof FlowConfig, Switch>): number => {
    const found = wholeIn(section, key, DEFAULT_FLOW[key], 0);
    if (found === undefined) problems.push(`${KEY}.${key}`);
    return found ?? DEFAULT_FLOW[key];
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
    ...switched('latestFirst'),
    ...switched('startedFirst'),
  };
  if (flow.maxOpenPrs > 0 && flow.softOpenPrs > flow.maxOpenPrs) {
    problems.push(`${KEY}.softOpenPrs`);
  }
  return { flow };
}
