import type { LeftOutRule } from '@better-effect/lint';
import type { ProjectInfo } from '../types.ts';

export type LintTool = 'eslint' | 'oxlint';

export type LintPresetName = 'strict' | 'migrate-from-effect';

export type LintConfigAction = 'created' | 'patched' | 'unchanged' | 'print';

export interface LintConfigInput {
  readonly cwd: string;
  readonly project: ProjectInfo;
  readonly effectRemains: boolean;
}

export interface LintConfigWants {
  readonly presets: readonly LintPresetName[];
  readonly leftOut: readonly LeftOutRule[];
}

export interface LintConfigPlan {
  readonly action: LintConfigAction;
  readonly text: string | undefined;
  readonly lines: readonly string[];
}

export interface LintConfigOutcome {
  readonly tool: LintTool;
  readonly file: string;
  readonly presets: readonly LintPresetName[];
  readonly action: LintConfigAction;
  readonly lines: readonly string[];
}

export interface PlannedLintConfig extends LintConfigOutcome {
  readonly text: string | undefined;
}

export interface LintConfigResult {
  readonly outcomes: readonly LintConfigOutcome[];
  readonly changedFiles: readonly string[];
  readonly notes: readonly string[];
}

export interface LintToolUse {
  readonly tool: LintTool;
  readonly file: string | undefined;
}
