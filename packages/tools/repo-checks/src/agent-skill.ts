import { notImplemented } from '@better-effect/kernel';
import type { Answer } from './catalogue-tables-render.ts';

const renderAgentSkill: (guide: string, file: string) => Answer<string> = notImplemented;

const syncAgentSkill: (
  guideFile: string,
  skillFile: string,
  mode: 'check' | 'write',
) => Answer<void> = notImplemented;

export { renderAgentSkill, syncAgentSkill };
