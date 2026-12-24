import { run } from '@better-effect/core';
import { main, report } from '@better-effect/tools-otel-report';
import type { Report } from '@better-effect/tools-otel-report';
import { OTEL_ENTRIES } from '@better-effect/zf-registry';
import type { Result } from '@better-effect/core';
import { valueOf } from './results.ts';

type Tail<T extends readonly unknown[]> = T extends readonly [unknown, ...infer Rest]
  ? Rest
  : never;

export async function reportOf(
  ...args: Tail<Parameters<typeof report>>
): Promise<Result<Report, Error>> {
  return valueOf(await run(report(OTEL_ENTRIES, ...args)));
}

export async function mainOf(...args: Tail<Parameters<typeof main>>): Promise<number> {
  return valueOf(await run(main(OTEL_ENTRIES, ...args)));
}
