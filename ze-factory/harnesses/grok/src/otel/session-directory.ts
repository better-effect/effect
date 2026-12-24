import { join } from 'node:path';
import { SESSION_NAME } from '@better-effect/zf-harness-contract/otel';
import type { SessionDirectory } from '@better-effect/zf-harness-contract/otel';

export const grokSessionDirectory: SessionDirectory = (files, home, session) => {
  if (!SESSION_NAME.test(session)) return undefined;
  const root = join(home, '.grok', 'sessions');
  if (!files.exists(root)) return undefined;
  const folder = files.list(root).find((name) => files.exists(join(root, name, session)));
  return folder === undefined ? undefined : decodeURIComponent(folder);
};
