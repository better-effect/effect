import { join } from 'node:path';
import { grokSessionFiles, queryRows } from './airlocks/harness-files.ts';
import { readLines } from './airlocks/otel-files.ts';
import { parseLine } from './parse-line.ts';
import { grokEvents } from './grok.ts';
import type { SessionEvent } from './model.ts';
import { messagesQuery, opencodeEvents, partsQuery } from './opencode.ts';

export const OPENCODE_DATABASE_VARIABLE = 'OPENCODE_DATABASE';
export const GROK_SESSIONS_VARIABLE = 'GROK_SESSIONS';

export type EventSource = (since: number) => readonly SessionEvent[];

export function opencodeSource(file: string): EventSource {
  return (since) => {
    const messages = queryRows(file, messagesQuery(since));
    const parts = queryRows(file, partsQuery(since));
    if (messages.kind !== 'ok' || parts.kind !== 'ok') return [];
    return opencodeEvents(messages.value, parts.value);
  };
}

export function grokSource(root: string): EventSource {
  return (since) => {
    const files = grokSessionFiles(root, since);
    if (files.kind !== 'ok') return [];
    return files.value.flatMap((found) => {
      const lines: unknown[] = [];
      const read = readLines(found.file, (line) => {
        if (line !== '') lines.push(parseLine(line));
      });
      return read.kind === 'ok' ? grokEvents(lines, found.session) : [];
    });
  };
}

export const HOME_VARIABLE = 'HOME';

export function harnessSources(
  env: Readonly<Record<string, string | undefined>>,
): readonly EventSource[] {
  const home = env[HOME_VARIABLE];
  const database =
    env[OPENCODE_DATABASE_VARIABLE] ??
    (home === undefined ? undefined : join(home, '.local', 'share', 'opencode', 'opencode.db'));
  const sessions =
    env[GROK_SESSIONS_VARIABLE] ??
    (home === undefined ? undefined : join(home, '.grok', 'sessions'));
  return [
    ...(database === undefined ? [] : [opencodeSource(database)]),
    ...(sessions === undefined ? [] : [grokSource(sessions)]),
  ];
}
