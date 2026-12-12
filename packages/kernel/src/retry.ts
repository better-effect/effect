import type { NameOf } from './types.ts';

export interface PolicyInfo<E = unknown, A = unknown> {
  readonly attempt: number;
  readonly elapsed: number;
  readonly startedAt: number;
  readonly error?: E;
  readonly value?: A;
  readonly random: () => number;
}

export type Policy<E = unknown, A = unknown> = (info: PolicyInfo<E, A>) => number | undefined;

export type RetryOnError<E> =
  | NameOf<E>
  | readonly NameOf<E>[]
  | ((error: E) => boolean | PromiseLike<boolean>);

export type RetryDelay<E> =
  | { readonly delay?: number; readonly policy?: never }
  | { readonly delay?: never; readonly policy?: Policy<E> };
