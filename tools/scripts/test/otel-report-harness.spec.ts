import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ok, op, run } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import {
  DEFAULT_LIMITS,
  harnessSources,
  USAGE_FILES,
} from '../../../ze-factory/adapters/telemetry/src/index.ts';
import type {
  EventSource,
  Options,
  SessionEvent,
  SessionTelemetry,
} from '../../../ze-factory/adapters/telemetry/src/index.ts';
import {
  grokEvents,
  timeOfUpdate,
} from '../../../ze-factory/harnesses/grok/src/otel/session-events.ts';
import { grokSource } from '../../../ze-factory/harnesses/grok/src/otel/usage.ts';
import {
  messagesQuery,
  opencodeEvents,
  partsQuery,
} from '../../../ze-factory/harnesses/opencode/src/otel/events.ts';
import { opencodeSource } from '../../../ze-factory/harnesses/opencode/src/otel/usage.ts';
import { OTEL_ENTRIES as ENTRIES } from '../../../ze-factory/apps/registry/src/index.ts';
import { sessionDirectory } from '../../../ze-factory/apps/worker-report/src/airlocks/session-files.ts';
import { reportOf } from './support/otel-report-ops.ts';

const LAYOUT = Object.freeze({ folder: 'ai-sdlc', entry: 'AGENTS.md' });
const NOW = Date.parse('2026-12-14T10:00:00Z');
const MINUTE = 60_000;
const WINDOW = 240 * MINUTE;
const BRIEF = 'First run: git fetch. Then: you are worker worker-8, model glm. Work unattended.';
const GROK_SESSION = '01a273cd-20c8-7092-8712-1828f490fa3d';
const SESSION_KEY = 'sessionId';
const MODEL_KEY = 'modelId';
const CALL_KEY = 'toolCallId';
const GROK_FOLDER = '%2FUsers%2Fowner%2Fwork%2Feffect';

function at(minutesAgo: number): number {
  return NOW - minutesAgo * MINUTE;
}

function userRow(session: string, minutesAgo: number, text: string): unknown {
  return { session, type: 'user', created: at(minutesAgo), text };
}

function assistantRow(
  session: string,
  minutesAgo: number,
  completedAgo: number | undefined,
): unknown {
  return {
    session,
    type: 'assistant',
    created: at(minutesAgo),
    completed: completedAgo === undefined ? null : at(completedAgo),
    first_token: at(minutesAgo) + 900,
    model: 'glm-5.3-flash',
    tokens_in: 100,
    tokens_out: 20,
    cost: 0,
  };
}

function toolRow(
  id: string,
  name: string,
  minutesAgo: number,
  status: string,
  input: object,
): unknown {
  const ended = status !== 'running';
  return {
    session: 'ses_1',
    id,
    created: at(minutesAgo),
    name,
    status,
    input: JSON.stringify(input),
    ran: at(minutesAgo) + 1000,
    completed: ended ? at(minutesAgo) + 41_000 : null,
  };
}

function update(
  minutesAgo: number,
  sessionUpdate: string,
  more: object,
  method = 'session/update',
): unknown {
  return {
    timestamp: Math.floor(at(minutesAgo) / 1000),
    timestamp_us: at(minutesAgo) * 1000,
    method,
    params: { [SESSION_KEY]: GROK_SESSION, update: { sessionUpdate, ...more } },
  };
}

function toolMeta(name: string, kind: string): object {
  return { 'x.ai/tool': { name, kind } };
}

const eventsOp = (events: readonly SessionEvent[]): Op<readonly SessionEvent[]> =>
  op('events')(async () => Promise.resolve(events));

async function eventsFrom(source: Op<readonly SessionEvent[]>): Promise<readonly SessionEvent[]> {
  const result = await run(source);
  return result.kind === 'ok' ? result.value : [];
}

describe('otel-report harness readers', () => {
  let directory = '';

  beforeEach(() => {
    directory = mkdtempSync(path.join(tmpdir(), 'otel-report-harness-'));
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  function options(): Options {
    return {
      layout: LAYOUT,
      directory: path.join(directory, 'otel'),
      window: WINDOW,
      limits: DEFAULT_LIMITS,
      slot: undefined,
      session: undefined,
      all: false,
      json: false,
    };
  }

  async function sessionsOf(events: readonly SessionEvent[]): Promise<readonly SessionTelemetry[]> {
    const source: EventSource = () => eventsOp(events);
    const result = await reportOf(options(), NOW, [source]);
    expect(result.kind).toBe('ok');
    return result.kind === 'ok' ? result.value.sessions : [];
  }

  it('[OTH-01] an OpenCode session gets a row: its slot from the first user message, its model calls and its tokens', async () => {
    const events = opencodeEvents(
      [userRow('ses_1', 30, BRIEF), assistantRow('ses_1', 30, 29), assistantRow('ses_1', 28, 27)],
      [],
    );
    const [session] = await sessionsOf(events);
    expect(session?.key).toEqual({ harness: 'opencode', sessionID: 'ses_1' });
    expect(session?.slot).toBe('worker-8');
    expect(session?.model).toBe('glm-5.3-flash');
    expect(session?.counts).toMatchObject({ modelCalls: 2, tokensIn: 200, tokensOut: 40 });
    expect(session?.slow.model).toBe(2 * MINUTE);
    expect(session?.slow.firstToken).toBe(900);
    expect(session?.state.kind).toBe('idle');
  });

  it('[OTH-02] an OpenCode tool part with the status running is an open tool call, and it is hung past the limit', async () => {
    const events = opencodeEvents(
      [userRow('ses_1', 40, BRIEF), assistantRow('ses_1', 40, undefined)],
      [
        toolRow('m1:0', 'read', 39, 'completed', { path: '/repo/ai-sdlc/tasks/run-the-team.md' }),
        toolRow('m1:1', 'shell', 30, 'running', {
          command: 'cat ai-sdlc/common-knowledge/limits.md',
        }),
      ],
    );
    const [session] = await sessionsOf(events);
    expect(session?.state).toMatchObject({ kind: 'tool', name: 'shell' });
    expect(session?.verdict).toEqual({ kind: 'hung-tool', tool: 'shell', age: 30 * MINUTE });
    expect(session?.counts.toolCalls).toBe(1);
    expect(session?.slow.tools).toBe(40_000);
    expect(session?.reads.map((read) => `${read.how} ${read.path}`)).toEqual([
      'read ai-sdlc/tasks/run-the-team.md',
      'shell ai-sdlc/common-knowledge/limits.md',
    ]);
  });

  it('[OTH-11] an OpenCode assistant message with no end is a model call in flight: the session waits for the model, and it is hung past the limit', async () => {
    const waiting = opencodeEvents(
      [
        userRow('ses_1', 9, BRIEF),
        assistantRow('ses_1', 9, 8),
        assistantRow('ses_1', 5, undefined),
      ],
      [toolRow('m1:0', 'read', 7, 'completed', { path: 'a.md' })],
    );
    const [session] = await sessionsOf(waiting);
    expect(session?.state).toEqual({ kind: 'model', since: at(5) });
    expect(session?.verdict).toEqual({ kind: 'ok' });
    expect(session?.brief).toContain('you are worker worker-8');
    expect(session?.counts.modelCalls).toBe(1);
    const hung = opencodeEvents(
      [userRow('ses_1', 40, BRIEF), assistantRow('ses_1', 30, undefined)],
      [],
    );
    expect((await sessionsOf(hung))[0]?.verdict).toEqual({ kind: 'hung-model', age: 30 * MINUTE });
  });

  it('[OTH-03] an OpenCode tool part with the status error is a finished call; a row with no session or no time gives no event', () => {
    const events = opencodeEvents(
      [userRow('', 5, BRIEF), { session: 'ses_1', type: 'user', created: null, text: BRIEF }, 'x'],
      [toolRow('m1:0', 'read', 5, 'error', { path: 'missing.md' }), { session: 'ses_1' }],
    );
    expect(events.map((event) => [event.kind, event.status])).toEqual([
      ['tool-start', ''],
      ['tool-end', 'false'],
    ]);
    expect(opencodeEvents(undefined, undefined)).toEqual([]);
  });

  it('[OTH-04] the OpenCode queries read only the sessions that changed in the window, with read-only text limits', () => {
    const since = at(120);
    expect(messagesQuery(since + 0.5)).toContain(`time_updated >= ${String(since)}`);
    expect(messagesQuery(since)).toContain("type = 'user' or (type = 'assistant'");
    expect(partsQuery(since)).toContain(`time_created >= ${String(since)}`);
    expect(partsQuery(since)).toContain("type = 'tool'");
    expect(partsQuery(since)).toContain('substr(');
  });

  it('[OTH-05] a Grok session gets a row from its updates: the slot, a tool call with its result, and the end of the turn', async () => {
    const events = grokEvents(
      [
        update(20, 'user_message_chunk', {
          content: { type: 'text', text: BRIEF },
          _meta: { [MODEL_KEY]: 'grok-4.6-build' },
        }),
        update(20, 'user_message_chunk', { content: { type: 'text', text: 'more context' } }),
        update(19, 'agent_thought_chunk', { content: { type: 'text', text: 'thinking' } }),
        update(18, 'tool_call', {
          [CALL_KEY]: 'call-1',
          rawInput: { target_file: 'ai-sdlc/tasks/run-the-team.md' },
          _meta: toolMeta('read_file', 'read'),
        }),
        update(18, 'tool_call_update', { [CALL_KEY]: 'call-1', kind: 'read' }),
        update(17, 'tool_call_update', { [CALL_KEY]: 'call-1', status: 'completed' }),
        update(
          16,
          'turn_completed',
          { usage: { inputTokens: 300, outputTokens: 40, apiDurationMs: 5000, modelCalls: 7 } },
          '_x.ai/session/turn_completed',
        ),
        'not a record',
      ],
      'fallback',
    );
    const [session] = await sessionsOf(events);
    expect(session?.key).toEqual({ harness: 'grok', sessionID: GROK_SESSION });
    expect(session?.slot).toBe('worker-8');
    expect(session?.brief).toContain('you are worker worker-8');
    expect(session?.model).toBe('grok-4.6-build');
    expect(session?.state.kind).toBe('idle');
    expect(session?.counts).toMatchObject({
      modelCalls: 1,
      toolCalls: 1,
      tokensIn: 300,
      tokensOut: 40,
    });
    expect(session?.slow.tools).toBe(MINUTE);
    expect(session?.reads.map((read) => `${read.how} ${read.path}`)).toEqual([
      'read ai-sdlc/tasks/run-the-team.md',
    ]);
  });

  it('[OTH-06] a Grok tool call with no result is an open tool call; a failed one is finished; the time comes from microseconds or seconds', async () => {
    const open = grokEvents(
      [
        update(30, 'user_message_chunk', { content: { text: BRIEF } }),
        update(29, 'tool_call', {
          [CALL_KEY]: 'call-1',
          rawInput: { command: 'pnpm nx test cli' },
          _meta: toolMeta('run_terminal_command', 'execute'),
        }),
      ],
      'fallback',
    );
    const [session] = await sessionsOf(open);
    expect(session?.state).toMatchObject({ kind: 'tool', name: 'run_terminal_command' });
    expect(session?.verdict).toEqual({
      kind: 'hung-tool',
      tool: 'run_terminal_command',
      age: 29 * MINUTE,
    });
    const failed = grokEvents(
      [update(5, 'tool_call_update', { [CALL_KEY]: 'x', status: 'failed' })],
      'f',
    );
    expect(failed.map((event) => [event.kind, event.status])).toEqual([['tool-end', 'false']]);
    expect(timeOfUpdate({ timestamp_us: 2_000_000 })).toBe(2000);
    expect(timeOfUpdate({ timestamp: 3 })).toBe(3000);
    expect(grokEvents([{ params: { update: {} } }], '')).toEqual([]);
    expect(grokEvents([{ timestamp: 3, params: { update: {} } }], 'f')[0]?.key.sessionID).toBe('f');
  });

  it('[OTH-12] a Grok tool call that is still open when its turn ends is closed at the end of the turn, so it is not hung', async () => {
    const events = grokEvents(
      [
        update(50, 'user_message_chunk', { content: { text: BRIEF } }),
        update(49, 'tool_call', {
          [CALL_KEY]: 'call-1',
          rawInput: { command: 'sleep 600' },
          _meta: toolMeta('run_terminal_command', 'execute'),
        }),
        update(48, 'turn_completed', { usage: { inputTokens: 1, outputTokens: 1 } }),
      ],
      'fallback',
    );
    expect(events.map((event) => [event.kind, event.id, event.status])).toEqual([
      ['prompt', '', ''],
      ['tool-start', 'call-1', ''],
      ['tool-end', 'call-1', 'false'],
      ['model-end', '', ''],
      ['response', '', ''],
    ]);
    const [session] = await sessionsOf(events);
    expect(session?.state.kind).toBe('idle');
    expect(session?.verdict).toEqual({ kind: 'ok' });
    expect(session?.slow.tools).toBe(MINUTE);
  });

  it('[OTH-07] the Grok source reads the updates file of each session folder that changed in the window', async () => {
    const root = path.join(directory, 'grok');
    const folder = path.join(root, GROK_FOLDER, GROK_SESSION);
    mkdirSync(folder, { recursive: true });
    mkdirSync(path.join(root, GROK_FOLDER, 'no-updates'), { recursive: true });
    writeFileSync(path.join(root, 'session_search.sqlite'), '');
    writeFileSync(
      path.join(folder, 'updates.jsonl'),
      `${JSON.stringify(update(3, 'user_message_chunk', { content: { text: BRIEF } }))}\nnot json\n\n`,
    );
    const events = await eventsFrom(grokSource(root, USAGE_FILES)(at(240)));
    expect(events.map((event) => event.kind)).toEqual(['prompt']);
    expect(await eventsFrom(grokSource(root, USAGE_FILES)(Date.now() + MINUTE))).toEqual([]);
    expect(await eventsFrom(grokSource(path.join(directory, 'none'), USAGE_FILES)(0))).toEqual([]);
  });

  it('[OTH-08] a missing OpenCode database or Grok folder gives no event and no failure; with no home there is no source', async () => {
    expect(
      await eventsFrom(opencodeSource(path.join(directory, 'none.db'), USAGE_FILES)(0)),
    ).toEqual([]);
    expect(harnessSources(ENTRIES, {})).toEqual([]);
    const sources = harnessSources(ENTRIES, { HOME: directory });
    expect(sources).toHaveLength(2);
    const found = await Promise.all(sources.map(async (source) => eventsFrom(source(0))));
    expect(found.flat()).toEqual([]);
    expect(
      harnessSources(ENTRIES, {
        OPENCODE_DATABASE: path.join(directory, 'o.db'),
        GROK_SESSIONS: directory,
      }),
    ).toHaveLength(2);
  });

  it('[OTH-09] the report merges the sources with the log files, and fails only when it has neither', async () => {
    const none = await reportOf(options(), NOW, [() => eventsOp([])]);
    expect(none.kind).toBe('failure');
    expect((await reportOf(options(), NOW)).kind).toBe('failure');
    const events = opencodeEvents([userRow('ses_1', 3, BRIEF)], []);
    const only = await reportOf(options(), NOW, [() => eventsOp(events)]);
    expect(only.kind === 'ok' ? only.value.files : ['x']).toEqual([]);
    expect(only.kind === 'ok' ? only.value.sessions.map((session) => session.slot) : []).toEqual([
      'worker-8',
    ]);
  });

  it('[OTH-10] worker-report finds the folder of a Grok session from its encoded folder name, and none for an unknown session', () => {
    mkdirSync(path.join(directory, '.grok', 'sessions', GROK_FOLDER, GROK_SESSION), {
      recursive: true,
    });
    expect(sessionDirectory(ENTRIES, directory, 'grok', GROK_SESSION, NOW)).toStrictEqual(
      ok('/Users/owner/work/effect'),
    );
    expect(sessionDirectory(ENTRIES, directory, 'grok', 'unknown', NOW)).toStrictEqual(
      ok(undefined),
    );
    expect(
      sessionDirectory(ENTRIES, path.join(directory, 'none'), 'grok', GROK_SESSION, NOW),
    ).toStrictEqual(ok(undefined));
    expect(sessionDirectory(ENTRIES, directory, 'opencode', 'ses_1', NOW)).toStrictEqual(
      ok(undefined),
    );
    expect(sessionDirectory(ENTRIES, directory, 'opencode', "x' or 1=1", NOW)).toStrictEqual(
      ok(undefined),
    );
  });
});
