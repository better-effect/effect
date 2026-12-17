import { NamedError } from '../../src/named-error.ts';
import type { Result } from '../../src/result.ts';
import type { RunOptions } from '../../src/types.ts';

export class NotFound extends NamedError('NotFound')<{ id: string }> {}

export type Work = Promise<Result<unknown, unknown>>;
export type Sink = (work: Work) => void;
export function recordingSink(): {
  readonly sink: Sink;
  readonly seen: Work[];
} {
  const seen: Work[] = [];
  return {
    sink: (work) => {
      seen.push(work);
    },
    seen,
  };
}

export type Ctx = RunOptions & {
  readonly attempt?: number;
  readonly waitUntil?: Sink;
  readonly shutdown?: AbortSignal;
  readonly detachGrace?: number;
};
