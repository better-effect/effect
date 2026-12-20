import type { HarnessTelemetry } from '../../harness-telemetry.ts';
import { opencodeTarget } from './telemetry.ts';
import { OPENCODE_TRACE_MARKS, opencodeLineUsage, opencodeSources } from './usage.ts';

export const opencodeTelemetry: HarnessTelemetry = Object.freeze({
  harness: 'opencode',
  target: opencodeTarget,
  logs: undefined,
  traces: Object.freeze({ marks: OPENCODE_TRACE_MARKS, usage: opencodeLineUsage }),
  sources: opencodeSources,
});
