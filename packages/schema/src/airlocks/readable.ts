import { settleSync } from '@better-effect/core';

export function readable<A>(call: () => A): { readonly value: A } | undefined {
  const result = settleSync(call);
  return result.kind === 'ok' ? { value: result.value } : undefined;
}
