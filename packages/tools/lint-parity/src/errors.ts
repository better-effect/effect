import { NamedError } from '@better-effect/kernel';

export class LintParityError extends NamedError('LintParityError')<{
  readonly message: string;
}> {}
