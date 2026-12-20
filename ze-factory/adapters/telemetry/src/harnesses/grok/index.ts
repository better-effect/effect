import type { HarnessTelemetry } from '../../harness-telemetry.ts';
import { GROK_SERVICE, grokLogEvent } from './events.ts';
import { grokTarget } from './telemetry.ts';
import { grokSources } from './usage.ts';

export const grokTelemetry: HarnessTelemetry = Object.freeze({
  harness: 'grok',
  target: grokTarget,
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
