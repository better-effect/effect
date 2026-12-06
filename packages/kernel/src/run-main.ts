/* eslint-disable @typescript-eslint/no-empty-object-type -- `{}` is the intended "no deps" type, as in types.ts: `{} extends R` detects optional deps */
import { notImplemented } from './not-implemented.ts';
import type { Result } from './result.ts';
import type { Op } from './types.ts';

export type MainSignal = 'SIGINT' | 'SIGTERM' | 'SIGHUP' | 'SIGQUIT' | 'SIGBREAK';

export interface MainOptions<A, E, R> {
  readonly deps?: R;
  readonly exitCode?: (failure: E) => number;
  readonly report?: false | ((result: Result<A, E>) => void);
  readonly onShutdown?: () => void | PromiseLike<void>;
  readonly exitTimeout?: number;
  readonly signals?: readonly MainSignal[];
}

export type MainArgs<A, E, R> = {} extends R
  ? [options?: MainOptions<A, E, R>]
  : [options: MainOptions<A, E, R> & { readonly deps: R }];

export function runMain<A, E, R>(_main: Op<A, E, R>, ..._args: MainArgs<A, E, R>): void {
  return notImplemented();
}
