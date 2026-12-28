import type { SessionHostPlugin } from '@better-effect/zf-session-host-contract';
import { corePort } from './core.ts';
import {
  HERDR_COMMAND,
  HERDR_ID,
  HERDR_NAME,
  HERDR_TESTED_VERSION,
  HERDR_TEXTS,
  HERDR_VARIABLES,
} from './herdr-profile.ts';

export const herdrHost: SessionHostPlugin = Object.freeze<SessionHostPlugin>({
  id: HERDR_ID,
  displayName: HERDR_NAME,
  testedVersion: HERDR_TESTED_VERSION,
  defaultCommand: HERDR_COMMAND,
  variables: HERDR_VARIABLES,
  texts: HERDR_TEXTS,
  connect: (input) => corePort(input),
});
