import { DEFAULT_PLAN_BASE } from '@better-effect/zf-model';
import { SAMPLE_MAIN_CLONE } from '@better-effect/zf-testkit';
import type { ExecRule } from '@better-effect/zf-testkit';

const PLAN_BASE_WORDS: readonly string[] = Object.freeze(
  DEFAULT_PLAN_BASE.map((word) => word.replaceAll('{mainClone}', SAMPLE_MAIN_CLONE)),
);
export const PLAN_BASE_TOOL = PLAN_BASE_WORDS[2] ?? '';
export const PLAN_BASE_GUIDE = PLAN_BASE_WORDS[4] ?? '';
export const PLAN_BASE_PASS =
  'plan-base-check: no listed file changed on main since the plan base 1.';
export const PLAN_BASE_RULE: ExecRule = Object.freeze({
  match: Object.freeze(['node', '--conditions=@better-effect/source', PLAN_BASE_TOOL]),
  output: Object.freeze({ code: 0, stdout: PLAN_BASE_PASS }),
});
export const SELF_RULE: ExecRule = Object.freeze({
  match: Object.freeze(['node', '--conditions=@better-effect/source']),
  output: Object.freeze({ code: 0, stdout: 'worker-report: clean' }),
});
