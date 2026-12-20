import type { HarnessTelemetry } from '../../harness-telemetry.ts';
import { CLAUDE_SERVICE, claudeEvent } from './events.ts';
import { CLAUDE_REQUEST, claudeUsage } from './usage.ts';
import { claudeTarget } from './telemetry.ts';

export const claudeTelemetry: HarnessTelemetry = Object.freeze({
  harness: 'claude',
  target: claudeTarget,
  logs: Object.freeze({
    ownsService: (service: string): boolean => service === CLAUDE_SERVICE,
    sessionKey: 'session.id',
    marks: Object.freeze([CLAUDE_REQUEST]),
    event: claudeEvent,
    usage: claudeUsage,
  }),
  traces: undefined,
  sources: () => [],
});
