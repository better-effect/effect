// The signature sites of the public declarations: where a signature is written and which of its parameters
// is an AbortSignal. The signal rules of the API check share it.
import type { PublicApi } from './lint-api.ts';

/** `callable` is something users call; `callback` is something we call. */
export type SiteShape = 'callable' | 'callback';

/** One parameter of a site whose type is the platform's AbortSignal. */
export interface SignalParameter {
  readonly name: string;
  /** 0-based position among the parameters of the signature, a `this` parameter not counted. */
  readonly index: number;
  readonly optional: boolean;
  /** True when it is the last parameter. */
  readonly last: boolean;
}

/** One written signature and the public binding that exposes it. */
export interface SignatureSite {
  readonly packageName: string;
  readonly subpath: string;
  readonly exportName: string;
  readonly name: string;
  readonly shape: SiteShape;
  /** Path of the declaring file, relative to the root, with `/` separators. */
  readonly file: string;
  /** 1-based line of the signature. */
  readonly line: number;
  readonly signals: readonly SignalParameter[];
}

/** The signature sites of every public binding, sorted by file, line and name. */
export const publicSignatureSites: (api: PublicApi) => readonly SignatureSite[] = () => {
  throw new Error('not implemented');
};
