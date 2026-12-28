import { op } from '@better-effect/kernel';
import {
  HOME_VARIABLE,
  parseLine,
  uniqueByRealPath,
} from '@better-effect/zf-harness-contract/otel';
import type { Env, UsageFiles, UsageSource } from '@better-effect/zf-harness-contract/otel';
import { GROK_SESSIONS_VARIABLE, grokSessionRoots } from './session-directory.ts';
import { grokEvents } from './session-events.ts';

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
  if (home === undefined && env[GROK_SESSIONS_VARIABLE] === undefined) return [];
  const roots = uniqueByRealPath(grokSessionRoots(env, home ?? ''), files.realPath);
  return roots.map((root) => grokSource(root, files));
}
