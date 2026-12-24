import { join } from 'node:path';
import { harnessHomeOf, SESSION_NAME } from '@better-effect/zf-harness-contract/otel';
import type { SessionDirectory } from '@better-effect/zf-harness-contract/otel';
import { GROK_FOLDER } from '../home.ts';

export const grokSessionDirectory: SessionDirectory = (files, home, session, _now, profileHome) => {
  if (!SESSION_NAME.test(session)) return undefined;
  const grokHome = harnessHomeOf({ named: profileHome, userHome: home, folder: GROK_FOLDER });
  const root = join(grokHome, 'sessions');
  if (!files.exists(root)) return undefined;
  const folder = files.list(root).find((name) => files.exists(join(root, name, session)));
  return folder === undefined ? undefined : decodeURIComponent(folder);
};
