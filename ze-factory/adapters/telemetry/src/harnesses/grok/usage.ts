import { join } from 'node:path';
import { op } from '@better-effect/kernel';
import { grokSessionFiles } from '../../airlocks/harness-files.ts';
import { readLines } from '../../airlocks/otel-files.ts';
import { HOME_VARIABLE } from '../../harness-telemetry.ts';
import { parseLine } from '../../parse-line.ts';
import type { Env } from '../../setup-context.ts';
import type { UsageSource } from '../../usage-source.ts';
import { grokEvents } from './session-events.ts';

export const GROK_SESSIONS_VARIABLE = 'GROK_SESSIONS';

export function grokSource(root: string): UsageSource {
  return (since) =>
    op('grokSource')(async () => {
      const files = grokSessionFiles(root, since);
      if (files.kind !== 'ok') return Promise.resolve([]);
      return Promise.resolve(
        files.value.flatMap((found) => {
          const lines: unknown[] = [];
          const read = readLines(found.file, (line) => {
            if (line !== '') lines.push(parseLine(line));
          });
          return read.kind === 'ok' ? grokEvents(lines, found.session) : [];
        }),
      );
    });
}

export function grokSources(env: Env): readonly UsageSource[] {
  const home = env[HOME_VARIABLE];
  const sessions =
    env[GROK_SESSIONS_VARIABLE] ??
    (home === undefined ? undefined : join(home, '.grok', 'sessions'));
  return sessions === undefined ? [] : [grokSource(sessions)];
}
