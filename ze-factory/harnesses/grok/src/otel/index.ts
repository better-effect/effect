import { NO_QUIRKS } from '@better-effect/zf-harness-contract/otel';
import type { HarnessTelemetry } from '@better-effect/zf-harness-contract/otel';
import { GROK_SERVICE, grokLogEvent } from './events.ts';
import { grokSources } from './usage.ts';

export const grokTelemetry: HarnessTelemetry = Object.freeze({
  harness: 'grok',
  vendor: 'xai',
  services: Object.freeze([GROK_SERVICE]),
  quirks: NO_QUIRKS,
  logs: Object.freeze({
    ownsService: (service: string): boolean => service === GROK_SERVICE,
    sessionKey: 'session.id',
    marks: Object.freeze([]),
    event: grokLogEvent,
    usage: () => undefined,
  }),
  traces: undefined,
  sources: grokSources,
});
export { grokTarget } from './telemetry.ts';
