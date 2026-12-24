import { join } from 'node:path';
import { op } from '@better-effect/kernel';
import { HOME_VARIABLE, parseLine } from '@better-effect/zf-harness-contract/otel';
import type { Env, UsageFiles, UsageSource } from '@better-effect/zf-harness-contract/otel';
import { homeOf, profileFolderOf } from '@better-effect/zf-model';
import { grokHomeOf } from '../home.ts';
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

function sessionRoots(env: Env): readonly string[] {
  const named = env[GROK_SESSIONS_VARIABLE];
  if (named !== undefined) return [named];
  const home = env[HOME_VARIABLE];
  if (home === undefined) return [];
  const homes = [grokHomeOf(env, home), profileFolderOf(homeOf(env, home), 'grok')];
  return [...new Set(homes)].map((folder) => join(folder, 'sessions'));
}

export function grokSources(env: Env, files: UsageFiles): readonly UsageSource[] {
  return sessionRoots(env).map((root) => grokSource(root, files));
}
