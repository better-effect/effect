import { NO_QUIRKS } from '@better-effect/zf-harness-contract/otel';
import type { HarnessTelemetry } from '@better-effect/zf-harness-contract/otel';
import { CLAUDE_SERVICE, claudeEvent } from './events.ts';
import { claudeSessionDirectory } from './session-directory.ts';
import { CLAUDE_REQUEST, claudeUsage } from './usage.ts';
import { CLAUDE_BINARY } from '../binary.ts';

export const claudeTelemetry: HarnessTelemetry = Object.freeze({
  harness: 'claude',
  vendor: 'anthropic',
  modelVendors: Object.freeze([
    Object.freeze({
      pattern: Object.freeze(/^(?:claude|opus$|sonnet$|haiku$|fable$)/u),
      vendor: 'anthropic',
    }),
  ]),
  provider: undefined,
  services: Object.freeze([CLAUDE_SERVICE]),
  processNames: Object.freeze([CLAUDE_BINARY]),
  sessionDirectory: claudeSessionDirectory,
  quirks: NO_QUIRKS,
  logs: Object.freeze({
    ownsService: (service: string): boolean => service === CLAUDE_SERVICE,
    sessionKey: 'session.id',
    marks: Object.freeze([CLAUDE_REQUEST]),
    event: claudeEvent,
    usage: claudeUsage,
  }),
  traces: undefined,
  tokens: 'reported',
  sources: () => [],
});
export { claudeTarget } from './telemetry.ts';
