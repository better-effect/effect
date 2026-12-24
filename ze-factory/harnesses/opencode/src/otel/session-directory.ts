import { join } from 'node:path';
import { SESSION_NAME } from '@better-effect/zf-harness-contract/otel';
import type { SessionDirectory } from '@better-effect/zf-harness-contract/otel';

export const opencodeSessionDirectory: SessionDirectory = (files, home, session) => {
  const database = join(home, '.local', 'share', 'opencode', 'opencode.db');
  if (!files.exists(database) || !SESSION_NAME.test(session)) return undefined;
  return files.queryDirectory(database, `select directory from session_v2 where id = '${session}'`);
};
