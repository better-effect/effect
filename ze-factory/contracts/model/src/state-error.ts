import { errorMessage } from '@better-effect/kernel/guards';
import { StateError } from './errors.ts';

export function stateErrorOf(file: string, thrown: unknown): StateError {
  if (thrown instanceof StateError) return thrown;
  const message = errorMessage(thrown);
  return new StateError({ message: `${file}: ${message}`, file, problems: [message] });
}
