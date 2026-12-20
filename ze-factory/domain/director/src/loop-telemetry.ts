import { TELEMETRY_STALE_MS } from '@better-effect/zf-model/internal/constants.ts';
import type {
  TelemetryCache,
  TelemetryCell,
} from '@better-effect/zf-ports/internal/telemetry-types.ts';

export function rowFor(
  cache: TelemetryCache | undefined,
  agentID: string,
  now: number,
): TelemetryCell {
  if (cache === undefined || now - cache.at > TELEMETRY_STALE_MS) return 'no-data';
  return cache.rows.get(agentID) ?? 'no-data';
}
