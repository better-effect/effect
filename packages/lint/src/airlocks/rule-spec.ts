import { err, NamedError, unwrap } from '@better-effect/kernel';

export class RuleNameError extends NamedError('RuleNameError')<{
  readonly message: string;
}> {}

export const RULE_NAME_MISSING = 'defineYagniRule: a rule needs a name';

export function requireRuleName(name: string): void {
  if (name === '') unwrap(err(new RuleNameError({ message: RULE_NAME_MISSING })));
}
