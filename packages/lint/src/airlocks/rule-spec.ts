import { NamedError, notImplemented } from '@better-effect/kernel';

export class RuleNameError extends NamedError('RuleNameError')<{
  readonly message: string;
}> {}

export const requireRuleName: (name: string) => void = notImplemented;
