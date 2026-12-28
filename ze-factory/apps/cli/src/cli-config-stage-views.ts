import { DEFAULT_STAGE_VIEWS } from '@better-effect/zf-model';
import type { StageViewsConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';
import { wholeIn } from './cli-config-tuning.ts';

const KEY = 'stageViews';

export function stageViewsIn(
  root: unknown,
  problems: string[],
): { readonly stageViews?: StageViewsConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const perPass = wholeIn(section, 'perPass', DEFAULT_STAGE_VIEWS.perPass, 0);
  if (perPass === undefined) problems.push(`${KEY}.perPass`);
  return { stageViews: { perPass: perPass ?? DEFAULT_STAGE_VIEWS.perPass } };
}
