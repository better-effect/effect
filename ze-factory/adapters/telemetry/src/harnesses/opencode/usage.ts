import { join } from 'node:path';
import { op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import type { UnknownRecord } from '@better-effect/kernel/guards';
import { queryRows } from '../../airlocks/harness-files.ts';
import { amount, text } from '../../event-kit.ts';
import { HOME_VARIABLE } from '../../harness-telemetry.ts';
import type { UsageEvent } from '../../model.ts';
import { attributesOf, millisOfNanos } from '../../otlp.ts';
import { listOf } from '../../server.ts';
import type { Env } from '../../setup-context.ts';
import { OPENCODE_SERVICE, serviceOf } from '../../slow.ts';
import type { UsageSource } from '../../usage-source.ts';
import { messagesQuery, opencodeEvents, partsQuery } from './events.ts';

export const OPENCODE_DATABASE_VARIABLE = 'OPENCODE_DATABASE';
export const OPENCODE_TRACE_MARKS: readonly string[] = Object.freeze([
  'gen_ai.usage',
  'opencode.usage',
]);

function spanUsage(span: UnknownRecord): readonly UsageEvent[] {
  const attributes = attributesOf(span['attributes']);
  const sessionID = text(attributes, 'session.id');
  const input = amount(attributes, 'gen_ai.usage.input_tokens');
  const cached = amount(attributes, 'gen_ai.usage.cache_read.input_tokens');
  const output = amount(attributes, 'gen_ai.usage.output_tokens');
  const cost = amount(attributes, 'opencode.usage.cost_usd');
  if (sessionID === '' || input + cached + output + cost === 0) return [];
  return [
    {
      harness: 'opencode',
      sessionID,
      time: millisOfNanos(span['endTimeUnixNano']),
      model: text(attributes, 'gen_ai.request.model'),
      tokensIn: Math.max(0, input - cached),
      tokensCached: cached,
      tokensOut: output,
      cost,
    },
  ];
}

export function opencodeLineUsage(line: unknown): readonly UsageEvent[] {
  if (!isRecord(line)) return [];
  return listOf(line, 'resourceSpans')
    .filter((resourceSpans) => serviceOf(resourceSpans) === OPENCODE_SERVICE)
    .flatMap((resourceSpans) => listOf(resourceSpans, 'scopeSpans'))
    .flatMap((scopeSpans) => listOf(scopeSpans, 'spans'))
    .flatMap((span) => spanUsage(span));
}

export function opencodeSource(file: string): UsageSource {
  return (since) =>
    op('opencodeSource')(async () => {
      const messages = queryRows(file, messagesQuery(since));
      const parts = queryRows(file, partsQuery(since));
      if (messages.kind !== 'ok' || parts.kind !== 'ok') return Promise.resolve([]);
      return Promise.resolve(opencodeEvents(messages.value, parts.value));
    });
}

export function opencodeSources(env: Env): readonly UsageSource[] {
  const home = env[HOME_VARIABLE];
  const database =
    env[OPENCODE_DATABASE_VARIABLE] ??
    (home === undefined ? undefined : join(home, '.local', 'share', 'opencode', 'opencode.db'));
  return database === undefined ? [] : [opencodeSource(database)];
}
