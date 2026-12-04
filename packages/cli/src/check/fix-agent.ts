import type { check } from '../check.ts';
import type { HarnessName, PolishHarness } from '../polish.ts';
import type { DetectEnv } from '../polish/launchers.ts';
import type { CheckFixHooks } from './fix.ts';

export const FIX_AGENTS: Readonly<Record<'claude' | 'codex', HarnessName>> = Object.freeze({
  claude: 'claude-code',
  codex: 'codex',
});

export interface CheckAgentHooks extends CheckFixHooks {
  readonly env?: DetectEnv;
  readonly harness?: PolishHarness;
  readonly check?: typeof check;
}
