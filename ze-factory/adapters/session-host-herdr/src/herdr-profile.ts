import type { HostTexts, HostVariables } from '@better-effect/zf-session-host-contract';

export const HERDR_ID = 'herdr';
export const HERDR_NAME = 'herdr-core';
export const HERDR_TESTED_VERSION = '0.1.23';
export const HERDR_GENERATION = 1;
export const HERDR_COMMAND: readonly string[] = Object.freeze(['hc']);
export const HERDR_LABELS = Object.freeze({ space: 'herdr.space' } as const);
export const HERDR_VARIABLES: HostVariables = Object.freeze({
  command: 'AGENT_DIRECTOR_HC',
  placement: 'AGENT_DIRECTOR_SPACE',
  terminal: 'HC_TERMINAL_ID',
});
export const HERDR_WORKER_RULES: readonly string[] = Object.freeze([
  'Do not run `hc kill`, `hc rm`, `hc server`, `hc keep` or `hc send` to another terminal. Never end or close a session.',
]);
export const HERDR_TEXTS: HostTexts = Object.freeze({
  notInstalled: 'hc is not installed',
  installFix: 'install herdr-core (the hc command)',
  startFix: 'start it with hc server start',
  decodeFix: 'correct core-decode.ts for this version of herdr-core',
  placementLine: (placement: string | undefined): string =>
    placement === undefined
      ? 'Herdr window: the sessions stay hidden. Give --space <id> to show each one as a tab.'
      : `Herdr window: each session shows as a tab in the space ${placement}.`,
});
