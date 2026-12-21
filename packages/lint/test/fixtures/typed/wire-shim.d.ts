declare module '@better-effect/wire' {
  import type { Op } from '@better-effect/core';

  export interface Wiring<F> extends Op<F>, AsyncDisposable {
    readonly built: boolean;
  }

  export function wire<F>(factories: F): Wiring<F>;
}

declare module 'wiring-fixture' {
  import type { Wiring } from '@better-effect/wire';

  export const shared: Wiring<string>;
}
