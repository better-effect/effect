import { NamedError } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';

export class ContributeExit extends NamedError('ContributeExit')<{
  readonly code: number;
  readonly line: string;
}> {}

export function reportOf(
  warn: (line: string) => void,
): (result: Result<number, ContributeExit>) => void {
  return (result) => {
    if (result.kind === 'failure' && result.error.line !== '') {
      warn(result.error.line);
    } else if (result.kind === 'defect') {
      warn(`contribute: fault: ${String(result.defect)}`);
    }
  };
}
