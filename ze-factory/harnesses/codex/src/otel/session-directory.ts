import { join } from 'node:path';
import { headDirectory, SESSION_NAME } from '@better-effect/zf-harness-contract/otel';
import type { SessionDirectory } from '@better-effect/zf-harness-contract/otel';

export const CODEX_DAYS = 4;

const MILLIS_IN_DAY = 86_400_000;

export function dayFolders(home: string, now: number): readonly string[] {
  return Array.from({ length: CODEX_DAYS }, (_, back) => {
    const [year = '', month = '', day = ''] = new Date(now - back * MILLIS_IN_DAY)
      .toISOString()
      .slice(0, 10)
      .split('-');
    return join(home, '.codex', 'sessions', year, month, day);
  });
}

export const codexSessionDirectory: SessionDirectory = (files, home, session, now) => {
  if (!SESSION_NAME.test(session)) return undefined;
  return headDirectory(
    files,
    dayFolders(home, now)
      .filter((folder) => files.exists(folder))
      .flatMap((folder) => files.list(folder).map((name) => join(folder, name)))
      .find((file) => file.endsWith(`${session}.jsonl`)),
  );
};
