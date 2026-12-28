import { join } from 'node:path';
import { SESSION_NAME, sessionRootsOf } from '@better-effect/zf-harness-contract/otel';
import type { Env, SessionDirectory } from '@better-effect/zf-harness-contract/otel';
import { GROK_FOLDER, GROK_HOME_VARIABLE } from '../home.ts';

export const GROK_SESSIONS_VARIABLE = 'GROK_SESSIONS';

export function grokSessionRoots(env: Env, userHome: string): readonly string[] {
  const named = env[GROK_SESSIONS_VARIABLE];
  const harness = { id: 'grok', variable: GROK_HOME_VARIABLE, folder: GROK_FOLDER };
  return named === undefined ? sessionRootsOf(harness, env, userHome) : [named];
}

export const grokSessionDirectory: SessionDirectory = (
  files,
  home,
  session,
  _now,
  root = join(home, GROK_FOLDER, 'sessions'),
) => {
  if (!SESSION_NAME.test(session) || !files.exists(root)) return undefined;
  const folder = files.list(root).find((name) => files.exists(join(root, name, session)));
  return folder === undefined ? undefined : decodeURIComponent(folder);
};
