import { NamedError } from '@better-effect/core';

export class LintRuleRowsError extends NamedError('LintRuleRowsError')<{
  readonly message: string;
}> {}
