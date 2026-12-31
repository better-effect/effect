import { isRecord } from '@better-effect/kernel/guards';
import type { UnknownRecord } from '@better-effect/kernel/guards';
import { baseEvent } from '@better-effect/zf-harness-contract/otel';
import type { SessionEvent } from '@better-effect/zf-harness-contract/otel';

export const TEXT_LIMIT = 2000;
export const ENDED_STATUSES: readonly string[] = Object.freeze(['completed', 'error']);

const SESSIONS = 'select id from session_v2 where time_updated >= ';

export function messagesQuery(since: number): string {
  const from = String(Math.floor(since));
  return `select session_id as session, type, time_created as created, substr(json_extract(data,'$.text'),1,${String(TEXT_LIMIT)}) as text, json_extract(data,'$.time.completed') as completed, json_extract(data,'$.time.firstToken') as first_token, json_extract(data,'$.model.id') as model, json_extract(data,'$.tokens.input') as tokens_in, json_extract(data,'$.tokens.cache.read') as tokens_cached, json_extract(data,'$.tokens.output') as tokens_out, json_extract(data,'$.cost') as cost from session_message where session_id in (${SESSIONS}${from}) and (type = 'user' or (type = 'assistant' and time_created >= ${from})) order by time_created`;
}

export function partsQuery(since: number): string {
  const from = String(Math.floor(since));
  return `select session_id as session, message_id || ':' || ordinal as id, time_created as created, json_extract(data,'$.name') as name, json_extract(data,'$.state.status') as status, substr(json_extract(data,'$.state.input'),1,${String(TEXT_LIMIT)}) as input, json_extract(data,'$.time.ran') as ran, json_extract(data,'$.time.completed') as completed from session_part where type = 'tool' and session_id in (${SESSIONS}${from}) and time_created >= ${from} order by time_created`;
}

function text(row: UnknownRecord, key: string): string {
  const value = row[key];
  return typeof value === 'string' ? value : '';
}

function amount(row: UnknownRecord, key: string): number {
  const value = row[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function messageEvents(row: UnknownRecord): readonly SessionEvent[] {
  const session = text(row, 'session');
  const created = amount(row, 'created');
  if (session === '' || created === 0) return [];
  if (text(row, 'type') === 'user') {
    return [
      { ...baseEvent('opencode', session, created), kind: 'prompt', text: text(row, 'text') },
    ];
  }
  const completed = amount(row, 'completed');
  if (completed === 0) return [{ ...baseEvent('opencode', session, created), kind: 'prompt' }];
  const firstToken = amount(row, 'first_token');
  return [
    {
      ...baseEvent('opencode', session, completed),
      kind: 'model-end',
      model: text(row, 'model'),
      duration: Math.max(0, completed - created),
      firstToken: firstToken === 0 ? 0 : Math.max(0, firstToken - created),
      tokensIn: amount(row, 'tokens_in'),
      tokensCached: amount(row, 'tokens_cached'),
      tokensOut: amount(row, 'tokens_out'),
      cost: amount(row, 'cost'),
    },
  ];
}

function partEvents(row: UnknownRecord): readonly SessionEvent[] {
  const session = text(row, 'session');
  const created = amount(row, 'created');
  if (session === '' || created === 0) return [];
  const call = {
    ...baseEvent('opencode', session, created),
    name: text(row, 'name'),
    id: text(row, 'id'),
    text: text(row, 'input'),
  };
  const start: SessionEvent = { ...call, kind: 'tool-start' };
  const status = text(row, 'status');
  const completed = amount(row, 'completed');
  if (!ENDED_STATUSES.includes(status) || completed === 0) return [start];
  const ran = amount(row, 'ran');
  const end: SessionEvent = {
    ...call,
    kind: 'tool-end',
    time: completed,
    status: status === 'completed' ? 'true' : 'false',
    duration: Math.max(0, completed - (ran === 0 ? created : ran)),
  };
  return [start, end];
}

function rowsOf(rows: unknown): readonly UnknownRecord[] {
  return Array.isArray(rows) ? rows.filter((row) => isRecord(row)) : [];
}

export function opencodeEvents(messages: unknown, parts: unknown): readonly SessionEvent[] {
  return [
    ...rowsOf(messages).flatMap((row) => messageEvents(row)),
    ...rowsOf(parts).flatMap((row) => partEvents(row)),
  ];
}
