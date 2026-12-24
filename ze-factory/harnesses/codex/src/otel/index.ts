import type { HarnessTelemetry } from '@better-effect/zf-harness-contract/otel';
import { CODEX_SERVICES, codexEvent, isCodexService } from './events.ts';
import { codexSessionDirectory } from './session-directory.ts';
import { CODEX_COMPLETED, codexUsage } from './usage.ts';
import { CODEX_BINARY, CODEX_HOME_VARIABLE } from '../binary.ts';

export const codexTelemetry: HarnessTelemetry = Object.freeze({
  harness: 'codex',
  vendor: 'openai',
  modelVendors: Object.freeze([
    Object.freeze({ pattern: Object.freeze(/^(?:gpt|codex|o\d)/u), vendor: 'openai' }),
  ]),
  provider: undefined,
  services: CODEX_SERVICES,
  processNames: Object.freeze([CODEX_BINARY]),
  sessionDirectory: codexSessionDirectory,
  homeVariable: CODEX_HOME_VARIABLE,
  quirks: Object.freeze({
    slotPromptResetsReads: true,
    oneShotIsIdle: true,
    sharedProcess: true,
  }),
  logs: Object.freeze({
    ownsService: isCodexService,
    sessionKey: 'conversation.id',
    marks: Object.freeze([CODEX_COMPLETED]),
    event: codexEvent,
    usage: codexUsage,
  }),
  traces: undefined,
  tokens: 'reported',
  sources: () => [],
});
export { codexTarget } from './telemetry.ts';
