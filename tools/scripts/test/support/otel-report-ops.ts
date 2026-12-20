import { run } from '@better-effect/core';
import { main, report } from '../../../../ze-factory/adapters/telemetry/src/index.ts';
import type { Report } from '../../../../ze-factory/adapters/telemetry/src/index.ts';
import type { Result } from '@better-effect/core';
import { valueOf } from '@better-effect/tools-test-support/api-map-results';

export async function reportOf(...args: Parameters<typeof report>): Promise<Result<Report, Error>> {
  return valueOf(await run(report(...args)));
}

export async function mainOf(...args: Parameters<typeof main>): Promise<number> {
  return valueOf(await run(main(...args)));
}
