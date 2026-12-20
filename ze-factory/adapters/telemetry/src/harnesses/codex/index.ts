import type { HarnessTelemetry } from '../../harness-telemetry.ts';
import { CODEX_SERVICE_PREFIX, codexEvent } from './events.ts';
import { codexTarget } from './telemetry.ts';
import { CODEX_COMPLETED, codexUsage } from './usage.ts';

export const codexTelemetry: HarnessTelemetry = Object.freeze({
  harness: 'codex',
  target: codexTarget,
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
