import { causeOf, run } from '@better-effect/kit/core';

declare const main: unknown;
declare const report: (error: unknown) => void;

export async function cli() {
  const r = await run(main, {});
  if (r.kind !== 'ok') {
    const e = causeOf(r);
    report(e);
  }
}
