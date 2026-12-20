import { map, recover } from '@better-effect/core';
import type { Op } from '@better-effect/kernel';
import type { ExecError } from '@better-effect/zf-model/internal/errors.ts';
import type { ExecOutput } from './exec.ts';

export type Ran =
  | { readonly kind: 'ran'; readonly output: ExecOutput }
  | { readonly kind: 'error'; readonly text: string };

export function ranOf(source: Op<ExecOutput, ExecError>): Op<Ran> {
  return recover(
    map(source, (output): Ran => ({ kind: 'ran', output })),
    { ExecError: (error: ExecError): Ran => ({ kind: 'error', text: error.message }) },
  );
}
