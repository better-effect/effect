import { run } from '@better-effect/core';

declare const main: unknown;
declare const report: (error: unknown) => void;

export async function cli() {
  const r = await run(main, {});
  if (r.kind !== 'ok') {
    const e = r.kind === 'aborted' ? r.reason : r.kind === 'defect' ? r.defect : r.error;
    report(e);
  }
}
