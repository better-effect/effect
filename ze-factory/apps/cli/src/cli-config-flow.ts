import { DEFAULT_FLOW } from '@better-effect/zf-model';
import type { FlowConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';
import { wholeIn } from './cli-config-tuning.ts';

const KEY = 'flow';

export function flowIn(root: unknown, problems: string[]): { readonly flow?: FlowConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const whole = (key: keyof FlowConfig): number => {
    const found = wholeIn(section, key, DEFAULT_FLOW[key], 0);
    if (found === undefined) problems.push(`${KEY}.${key}`);
    return found ?? DEFAULT_FLOW[key];
  };
  const flow = {
    maxOpenPrs: whole('maxOpenPrs'),
    softOpenPrs: whole('softOpenPrs'),
    planBuffer: whole('planBuffer'),
  };
  if (flow.maxOpenPrs > 0 && flow.softOpenPrs > flow.maxOpenPrs) {
    problems.push(`${KEY}.softOpenPrs`);
  }
  return { flow };
}
