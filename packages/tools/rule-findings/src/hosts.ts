import { notImplemented } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { RuleFindingsError } from './errors.ts';
import type { Finding, HostName, HostOutput, RuleRequest } from './model.ts';

export const oxlintConfigText: (
  base: string,
  rules: readonly RuleRequest[],
) => SyncResult<string, RuleFindingsError> = notImplemented;

export const eslintConfigText: (baseFile: string, rules: readonly RuleRequest[]) => string =
  notImplemented;

export const findingsOf: (
  host: HostName,
  output: HostOutput,
  root: string,
) => SyncResult<readonly Finding[], RuleFindingsError> = notImplemented;
