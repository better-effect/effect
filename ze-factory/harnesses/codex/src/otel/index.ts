import type { HarnessTelemetry } from '@better-effect/zf-harness-contract/otel';
import { CODEX_SERVICE_PREFIX, codexEvent } from './events.ts';
import { CODEX_COMPLETED, codexUsage } from './usage.ts';

export const codexTelemetry: HarnessTelemetry = Object.freeze({
  harness: 'codex',
  vendor: 'openai',
  quirks: Object.freeze({ slotPromptResetsReads: true, oneShotIsIdle: true }),
  logs: Object.freeze({
    ownsService: (service: string): boolean => service.startsWith(CODEX_SERVICE_PREFIX),
    sessionKey: 'conversation.id',
    marks: Object.freeze([CODEX_COMPLETED]),
    event: codexEvent,
    usage: codexUsage,
  }),
  traces: undefined,
  sources: () => [],
});
export { codexTarget } from './telemetry.ts';
