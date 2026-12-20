import { NO_QUIRKS } from '@better-effect/zf-harness-contract/otel';
import type { HarnessTelemetry } from '@better-effect/zf-harness-contract/otel';
import {
  OPENCODE_SERVICE,
  OPENCODE_TRACE_MARKS,
  opencodeLineUsage,
  opencodeSources,
} from './usage.ts';

export const opencodeTelemetry: HarnessTelemetry = Object.freeze({
  harness: 'opencode',
  vendor: 'opencode',
  services: Object.freeze([OPENCODE_SERVICE]),
  quirks: NO_QUIRKS,
  logs: undefined,
  traces: Object.freeze({
    service: OPENCODE_SERVICE,
    marks: OPENCODE_TRACE_MARKS,
    usage: opencodeLineUsage,
  }),
  sources: opencodeSources,
});
export { opencodeTarget } from './telemetry.ts';
