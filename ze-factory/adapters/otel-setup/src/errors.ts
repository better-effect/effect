import { errorMessage } from '@better-effect/kernel/guards';
import { SetupError } from '@better-effect/zf-harness-contract/otel';

export function setupErrorOf(thrown: unknown): SetupError {
  return new SetupError({ message: errorMessage(thrown), code: 1 });
}

export { SetupError };
