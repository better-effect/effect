import { run } from '@better-effect/core';
import { main, report } from '../../../../ze-factory/adapters/telemetry/src/index.ts';
import type { Report } from '../../../../ze-factory/adapters/telemetry/src/index.ts';
import { OTEL_ENTRIES } from '../../../../ze-factory/apps/registry/src/index.ts';
import type { Result } from '@better-effect/core';
import { valueOf } from '@better-effect/tools-test-support/api-map-results';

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
