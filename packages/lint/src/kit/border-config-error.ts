import { NamedError } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';

export class BorderConfigError extends NamedError('BorderConfigError')<{
  readonly message: string;
  readonly file: string;
}> {}

export function configError(file: string, problem: string, thrown: unknown): BorderConfigError {
  const detail = errorMessage(thrown);
  return new BorderConfigError({ file, message: `${problem} (${detail})` });
}
