import { NO_QUIRKS } from '@better-effect/zf-harness-contract/otel';
import type { HarnessTelemetry } from '@better-effect/zf-harness-contract/otel';
import { opencodeSessionDirectory } from './session-directory.ts';
import { OPENCODE_ENV } from './setup-opencode.ts';
import {
  OPENCODE_SERVICE,
  OPENCODE_TRACE_MARKS,
  opencodeLineUsage,
  opencodeSources,
} from './usage.ts';
import { OPENCODE_BINARY } from '../binary.ts';

export const opencodeTelemetry: HarnessTelemetry = Object.freeze({
  harness: 'opencode',
  vendor: 'opencode',
  modelVendors: Object.freeze([
    Object.freeze({ pattern: Object.freeze(/^glm/u), vendor: 'zhipu' }),
    Object.freeze({ pattern: Object.freeze(/^gemini/u), vendor: 'google' }),
  ]),
  provider: Object.freeze({ driver: 'opencode', env: OPENCODE_ENV }),
  services: Object.freeze([OPENCODE_SERVICE]),
  processNames: Object.freeze([OPENCODE_BINARY]),
  sessionDirectory: opencodeSessionDirectory,
  quirks: Object.freeze({ ...NO_QUIRKS, sharedProcess: true }),
  logs: undefined,
  traces: Object.freeze({
    service: OPENCODE_SERVICE,
    marks: OPENCODE_TRACE_MARKS,
    usage: opencodeLineUsage,
  }),
  tokens: 'none',
  sources: opencodeSources,
});
export { opencodeTarget } from './telemetry.ts';
export { messagesQuery, opencodeEvents, partsQuery } from './events.ts';
export { opencodeSource } from './usage.ts';
