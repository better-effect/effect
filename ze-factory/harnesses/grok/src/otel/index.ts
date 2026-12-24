import { NO_QUIRKS } from '@better-effect/zf-harness-contract/otel';
import type { HarnessTelemetry } from '@better-effect/zf-harness-contract/otel';
import { GROK_SERVICE, grokLogEvent } from './events.ts';
import { grokSessionDirectory } from './session-directory.ts';
import { GROK_ENV } from './setup-grok.ts';
import { grokSources } from './usage.ts';
import { GROK_BINARY } from '../binary.ts';
import { GROK_HOME_VARIABLE } from '../home.ts';

export const grokTelemetry: HarnessTelemetry = Object.freeze({
  harness: 'grok',
  vendor: 'xai',
  modelVendors: Object.freeze([Object.freeze({ pattern: Object.freeze(/^grok/u), vendor: 'xai' })]),
  provider: Object.freeze({ driver: 'grok', env: GROK_ENV }),
  services: Object.freeze([GROK_SERVICE]),
  processNames: Object.freeze([GROK_BINARY]),
  sessionDirectory: grokSessionDirectory,
  homeVariable: GROK_HOME_VARIABLE,
  quirks: NO_QUIRKS,
  logs: Object.freeze({
    ownsService: (service: string): boolean => service === GROK_SERVICE,
    sessionKey: 'session.id',
    marks: Object.freeze([]),
    event: grokLogEvent,
    usage: () => undefined,
  }),
  traces: undefined,
  tokens: 'reported',
  sources: grokSources,
});
export { grokTarget } from './telemetry.ts';
export { grokEvents, timeOfUpdate } from './session-events.ts';
export { grokSource } from './usage.ts';
