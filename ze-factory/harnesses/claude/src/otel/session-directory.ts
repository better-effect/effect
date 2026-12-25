import { join } from 'node:path';
import { headDirectory, SESSION_NAME } from '@better-effect/zf-harness-contract/otel';
import type { SessionDirectory } from '@better-effect/zf-harness-contract/otel';

export const claudeSessionDirectory: SessionDirectory = (files, home, session) => {
  if (!SESSION_NAME.test(session)) return undefined;
  const projects = join(home, '.claude', 'projects');
  if (!files.exists(projects)) return undefined;
  return headDirectory(
    files,
    files
      .list(projects)
      .map((folder) => join(projects, folder, `${session}.jsonl`))
      .find((file) => files.exists(file)),
  );
};
