import { join } from 'node:path';
import { op } from '@better-effect/kernel';
import { HOME_VARIABLE, parseLine } from '@better-effect/zf-harness-contract/otel';
import type { Env, UsageFiles, UsageSource } from '@better-effect/zf-harness-contract/otel';
import { grokEvents } from './session-events.ts';

export const GROK_SESSIONS_VARIABLE = 'GROK_SESSIONS';
export const GROK_UPDATES = 'updates.jsonl';

export function grokSource(root: string, files: UsageFiles): UsageSource {
  return (since) =>
    op('grokSource')(async () => {
      const found = files.nestedFiles(root, GROK_UPDATES, since);
      if (found.kind !== 'ok') return Promise.resolve([]);
      return Promise.resolve(
        found.value.flatMap((entry) => {
          const lines: unknown[] = [];
          const read = files.readLines(entry.file, (line) => {
            if (line !== '') lines.push(parseLine(line));
          });
          return read.kind === 'ok' ? grokEvents(lines, entry.session) : [];
        }),
      );
    });
}

export function grokSources(env: Env, files: UsageFiles): readonly UsageSource[] {
  const home = env[HOME_VARIABLE];
  const sessions =
    env[GROK_SESSIONS_VARIABLE] ??
    (home === undefined ? undefined : join(home, '.grok', 'sessions'));
  return sessions === undefined ? [] : [grokSource(sessions, files)];
}
