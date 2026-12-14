import { NamedError, panic } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { ESLint } from 'eslint';
import { isPlugin, isRecord } from './codemod-rules.ts';
import type { CodemodWriteError } from './codemod-rules.ts';
import type { Ports } from './ports.ts';
import type { FormatterName } from './tidy.ts';
import type { IdempotentMark, SiteDraft } from './types.ts';

export { DEFAULT_MAX_PASSES, hintRuleOptions } from './codemod-rules.ts';
export type { CodemodWriteError, FileHintOptions } from './codemod-rules.ts';

export interface CodemodOptions {
  readonly cwd: string;
  readonly files: readonly string[];
  readonly only?: string;
  readonly maxPasses?: number;
  readonly ruleOptions?: Readonly<Record<string, unknown>>;
  readonly plugin?: ESLint.Plugin;
}

export interface CodemodResult {
  readonly passes: number;
  readonly changedFiles: readonly string[];
  readonly residual: readonly SiteDraft[];
  readonly applied?: readonly SiteDraft[];
  readonly idempotentMarks?: readonly IdempotentMark[];
  readonly maxPassesReached: boolean;
  readonly errors: readonly CodemodWriteError[];
  readonly formatter?: FormatterName;
  readonly formatError?: string;
}

class LintPluginMissingError extends NamedError('LintPluginMissingError')<{
  readonly message: string;
}> {}

export async function loadDefaultPlugin(): Promise<ESLint.Plugin> {
  const loaded: unknown = await import('@better-effect/lint');
  if (isRecord(loaded)) {
    for (const candidate of [loaded['default'], loaded]) {
      if (isPlugin(candidate)) return candidate;
    }
  }
  return panic(
    new LintPluginMissingError({
      message: '@better-effect/lint exports no plugin with rules; pass `plugin` explicitly',
    }),
  );
}

export const runCodemod: (options: CodemodOptions, ports: Ports) => Op<CodemodResult> =
  notImplemented;
