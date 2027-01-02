import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { op } from '@better-effect/kernel';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import {
  DEFAULT_LIMITS,
  EXIT_FAILURE,
  EXIT_PASS,
  EXIT_USAGE,
  logRecordsOf,
  parseOptions,
  processFilesIn,
  sessionEventOf,
  slotOf,
  tableOf,
  textOf,
} from '@better-effect/tools-otel-report';
import type { Options, SessionTelemetry } from '@better-effect/tools-otel-report';
import { parsePrices } from '@better-effect/zf-pricing';
import type { PriceTable } from '@better-effect/zf-pricing';
import { grokEvents } from '@better-effect/zf-harness-grok/otel';
import { mainOf, reportOf } from './support/otel-report-ops.ts';
import { OTEL_ENTRIES as ENTRIES } from '@better-effect/zf-registry';

const LAYOUT = Object.freeze({ folder: 'ai-sdlc', entry: 'AGENTS.md' });
const LAYOUT_ARGS: readonly string[] = [
  '--process-folder',
  LAYOUT.folder,
  '--process-entry',
  LAYOUT.entry,
];
const NOW = Date.parse('2026-12-14T10:00:00Z');
const MINUTE = 60_000;
const NANOS = 1_000_000n;
const WINDOW = 240 * MINUTE;
const CLAUDE = 'claude-code';
const CODEX = 'codex-app-server';
const PRICES: PriceTable = parsePrices({
  checked: '2026-12-21',
  models: {
    'claude-sonnet-5-5': { input: 2, cachedInput: 0.1, output: 10 },
    'claude-opus-5-5': { input: 4, cacheWrite: 5, cachedInput: 0.2, output: 20 },
    'grok-4.7': { input: 2, cachedInput: 0.5, output: 6 },
    'gpt-6-luna': {
      input: 0.1,
      cachedInput: 0.01,
      output: 0.5,
      longContext: { above: 272_000, input: 0.2, cachedInput: 0.02, output: 0.75 },
    },
  },
}) ?? { checked: '', models: {} };
const LONG_GROK: PriceTable = parsePrices({
  checked: '2026-12-21',
  models: {
    'grok-4.7': {
      input: 2,
      cachedInput: 0.5,
      output: 6,
      longContext: { above: 199_999, input: 4, cachedInput: 1, output: 12 },
    },
  },
}) ?? { checked: '', models: {} };
const BRIEF = 'First run: git fetch. Then: you are worker worker-13, model m. Work unattended.';

type Value = string | number | boolean;

function attributesOf(values: Readonly<Record<string, Value>>): readonly unknown[] {
  return Object.entries(values).map(([key, value]) => {
    if (typeof value === 'number') return { key, value: { intValue: String(value) } };
    if (typeof value === 'boolean') return { key, value: { boolValue: value } };
    return { key, value: { stringValue: value } };
  });
}

function record(minutesAgo: number, values: Readonly<Record<string, Value>>): unknown {
  return {
    timeUnixNano: String(BigInt(NOW - minutesAgo * MINUTE) * NANOS),
    body: { stringValue: 'event' },
    attributes: attributesOf(values),
  };
}

function line(service: string, records: readonly unknown[]): string {
  return JSON.stringify({
    resourceLogs: [
      {
        resource: { attributes: attributesOf({ 'service.name': service }) },
        scopeLogs: [{ logRecords: records }],
      },
    ],
  });
}

function claude(session: string, minutesAgo: number, name: string, more = {}): unknown {
  return record(minutesAgo, { 'session.id': session, 'event.name': name, ...more });
}

function codex(conversation: string, minutesAgo: number, name: string, more = {}): unknown {
  return record(minutesAgo, { 'conversation.id': conversation, 'event.name': name, ...more });
}

function toolStart(
  session: string,
  minutesAgo: number,
  tool: string,
  id: string,
  input = {},
): unknown {
  return claude(session, minutesAgo, 'tool_decision', {
    decision: 'accept',
    tool_name: tool,
    tool_use_id: id,
    tool_parameters: JSON.stringify(input),
  });
}

function toolEnd(
  session: string,
  minutesAgo: number,
  tool: string,
  id: string,
  input = {},
): unknown {
  return claude(session, minutesAgo, 'tool_result', {
    tool_name: tool,
    tool_use_id: id,
    success: 'true',
    duration_ms: '40000',
    tool_input: JSON.stringify(input),
  });
}

describe('otel-report', () => {
  let directory = '';

  beforeEach(() => {
    directory = mkdtempSync(path.join(tmpdir(), 'otel-report-'));
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  function options(more: Partial<Options> = {}): Options {
    return {
      layout: LAYOUT,
      directory,
      window: WINDOW,
      limits: DEFAULT_LIMITS,
      slot: undefined,
      session: undefined,
      all: false,
      json: false,
      ...more,
    };
  }

  function write(lines: readonly string[], name = 'logs.jsonl'): void {
    writeFileSync(path.join(directory, name), `${lines.join('\n')}\n`);
  }

  async function sessionsOf(lines: readonly string[]): Promise<readonly SessionTelemetry[]> {
    write(lines);
    const result = await reportOf(options(), NOW);
    expect(result.kind).toBe('ok');
    return result.kind === 'ok' ? result.value.sessions : [];
  }

  async function countsOf(
    lines: readonly string[],
    prices: PriceTable | 'none' = PRICES,
  ): Promise<SessionTelemetry['counts'] | undefined> {
    write(lines);
    const result = await reportOf(options(prices === 'none' ? {} : { prices }), NOW);
    expect(result.kind).toBe('ok');
    return result.kind === 'ok' ? result.value.sessions[0]?.counts : undefined;
  }

  it('[OTR-01] reads the records of one OTLP line with their service, time and attributes', () => {
    const parsed: unknown = JSON.parse(
      line(CLAUDE, [
        claude('s1', 5, 'user_prompt', { prompt: BRIEF, prompt_length: 80, ok: true }),
      ]),
    );
    const records = logRecordsOf(parsed);
    expect(records).toHaveLength(1);
    expect(records[0]?.service).toBe(CLAUDE);
    expect(records[0]?.time).toBe(NOW - 5 * MINUTE);
    expect(records[0]?.attributes['prompt_length']).toBe(80);
    expect(records[0]?.attributes['ok']).toBe(true);
    expect(logRecordsOf('not an object')).toEqual([]);
  });

  it('[OTR-02] names the slot of a session from its brief', () => {
    expect(slotOf(BRIEF)).toBe('worker-13');
    expect(slotOf('Read AGENTS.md again from the disk. Run a sweep.')).toBeUndefined();
    expect(slotOf('Read AGENTS.md again from the disk. Watch the team.')).toBeUndefined();
    expect(slotOf('Polish the process from the traces.')).toBe('polish');
    expect(slotOf('Heal the process.')).toBe('heal');
    expect(slotOf('Job order a@20261218T100000Z, triage the backlog: read the file.')).toBe(
      'triage',
    );
    expect(slotOf('Triage the backlog of the issues.')).toBe('triage');
    expect(slotOf('Triage')).toBeUndefined();
    expect(slotOf('Reply with the word ok.')).toBeUndefined();
  });

  it('[OTR-25] names the slot of any job session from the start of its job order line, and a line that only holds such words later gives none (valid, invalid)', () => {
    const order =
      'model claude-opus-5-5. Job order octo/mbp/mbp-pr-care@20261218T100000Z, care: read it';
    expect(slotOf(`You are pr-care octo/mbp/mbp-pr-care, ${order}`)).toBe('pr-care');
    expect(slotOf(`Hello. You are pr-care octo/mbp/mbp-pr-care, ${order}`)).toBeUndefined();
  });

  it('[OTR-03] a tool decision with no result for 20 minutes gives HUNG-TOOL with the tool name', async () => {
    const sessions = await sessionsOf([
      line(CLAUDE, [
        claude('s1', 30, 'user_prompt', { prompt: BRIEF }),
        claude('s1', 29, 'api_request', {
          model: 'm',
          input_tokens: 10,
          output_tokens: 20,
          cost_usd: 0.5,
          duration_ms: 3000,
          ttft_ms: 900,
        }),
        toolStart('s1', 25, 'Bash', 't1', { bash_command: 'pnpm nx test cli' }),
      ]),
    ]);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.slot).toBe('worker-13');
    expect(sessions[0]?.state).toMatchObject({ kind: 'tool', name: 'Bash' });
    expect(sessions[0]?.verdict).toEqual({ kind: 'hung-tool', tool: 'Bash', age: 25 * MINUTE });
    expect(sessions[0]?.counts).toMatchObject({
      modelCalls: 1,
      tokensIn: 10,
      tokensCached: 0,
      tokensOut: 20,
      cost: 0,
      unpriced: [{ model: 'm', tokens: 30 }],
    });
  });

  it('[OTR-04] a tool that got its result is not hung, and the session waits for the model', async () => {
    const sessions = await sessionsOf([
      line(CLAUDE, [
        claude('s1', 9, 'user_prompt', { prompt: BRIEF }),
        toolStart('s1', 8, 'Bash', 't1'),
        toolEnd('s1', 7, 'Bash', 't1'),
      ]),
    ]);
    expect(sessions[0]?.state).toEqual({ kind: 'model', since: NOW - 7 * MINUTE });
    expect(sessions[0]?.verdict).toEqual({ kind: 'ok' });
    expect(sessions[0]?.counts.toolCalls).toBe(1);
    expect(sessions[0]?.slow.tools).toBe(40_000);
  });

  it('[OTR-05] no event after a tool result for longer than the limit gives HUNG-MODEL', async () => {
    const sessions = await sessionsOf([
      line(CLAUDE, [
        claude('s1', 40, 'user_prompt', { prompt: BRIEF }),
        toolStart('s1', 39, 'Read', 't1'),
        toolEnd('s1', 38, 'Read', 't1'),
      ]),
    ]);
    expect(sessions[0]?.verdict).toEqual({ kind: 'hung-model', age: 38 * MINUTE });
  });

  it('[OTR-06] three API errors in a row give PROVIDER-ERRORS with the status code', async () => {
    const sessions = await sessionsOf([
      line(CLAUDE, [
        claude('s1', 6, 'user_prompt', { prompt: BRIEF }),
        claude('s1', 5, 'api_error', { status_code: '529' }),
        claude('s1', 4, 'api_error', { status_code: '529' }),
        claude('s1', 3, 'api_error', { status_code: '529' }),
      ]),
    ]);
    expect(sessions[0]?.verdict).toEqual({ kind: 'provider-errors', status: '529', count: 3 });
    expect(sessions[0]?.counts.apiErrors).toBe(3);
  });

  it('[OTR-07] a session that ended its turn with a response is idle and OK', async () => {
    const sessions = await sessionsOf([
      line(CLAUDE, [
        claude('s1', 50, 'user_prompt', { prompt: BRIEF }),
        claude('s1', 49, 'api_request', { model: 'm' }),
        claude('s1', 49, 'assistant_response', {}),
      ]),
    ]);
    expect(sessions[0]?.state.kind).toBe('idle');
    expect(sessions[0]?.verdict).toEqual({ kind: 'ok' });
  });

  it('[OTR-08] lists the process files that a Claude session read, in order, with read and shell apart', async () => {
    const sessions = await sessionsOf([
      line(CLAUDE, [
        claude('s1', 9, 'user_prompt', { prompt: `${BRIEF} Read AGENTS.md again.` }),
        toolStart('s1', 8, 'Read', 't1'),
        toolEnd('s1', 8, 'Read', 't1', { file_path: '/repo/AGENTS.md' }),
        toolStart('s1', 7, 'Read', 't2'),
        toolEnd('s1', 7, 'Read', 't2', { file_path: '/repo/ai-sdlc/tasks/run-the-team.md' }),
        toolStart('s1', 6, 'Bash', 't3', {
          bash_command: 'cat ai-sdlc/common-knowledge/limits.md ai-sdlc/routes/in-green.md',
        }),
        toolEnd('s1', 5, 'Bash', 't3', {
          command: 'cat ai-sdlc/common-knowledge/limits.md ai-sdlc/routes/in-green.md',
        }),
      ]),
    ]);
    expect(sessions[0]?.reads.map((read) => `${read.how} ${read.path}`)).toEqual([
      'read AGENTS.md',
      'read ai-sdlc/tasks/run-the-team.md',
      'shell ai-sdlc/common-knowledge/limits.md',
      'shell ai-sdlc/routes/in-green.md',
    ]);
  });

  it('[OTR-09] reads a Codex session by its conversation id, and cuts the read list at a new brief', async () => {
    const sessions = await sessionsOf([
      line(CODEX, [
        codex('c1', 30, 'codex.user_prompt', {
          prompt: 'You are worker worker-7, model x. Continue your work.',
        }),
        codex('c1', 29, 'codex.tool_result', {
          tool_name: 'shell',
          call_id: 'k1',
          success: 'true',
          duration_ms: '10',
          arguments: '{"command":["cat","ai-sdlc/tasks/old.md"]}',
        }),
        codex('c1', 10, 'codex.user_prompt', {
          prompt: 'You are worker worker-7, model x. Continue your work.',
        }),
        codex('c1', 9, 'codex.tool_result', {
          tool_name: 'shell',
          call_id: 'k2',
          success: 'true',
          duration_ms: '10',
          arguments: '{"command":["cat","ai-sdlc/tasks/new.md"]}',
        }),
        codex('c1', 8, 'codex.sse_event', {
          'event.kind': 'response.completed',
          input_token_count: '7',
          output_token_count: '3',
        }),
        codex('c1', 8, 'codex.api_request', { 'http.response.status_code': 503 }),
      ]),
    ]);
    expect(sessions[0]?.key).toEqual({ harness: 'codex', sessionID: 'c1' });
    expect(sessions[0]?.slot).toBe('worker-7');
    expect(sessions[0]?.reads.map((read) => read.path)).toEqual(['ai-sdlc/tasks/new.md']);
    expect(sessions[0]?.counts).toMatchObject({
      modelCalls: 1,
      tokensIn: 7,
      tokensOut: 3,
      apiErrors: 1,
    });
  });

  it('[OTR-10] skips a record of an unknown service or with no session id', () => {
    const [unknown] = logRecordsOf(JSON.parse(line('t3code-server', [claude('s1', 1, 'x')])));
    const [noSession] = logRecordsOf(JSON.parse(line(CLAUDE, [record(1, { 'event.name': 'x' })])));
    expect(unknown === undefined ? undefined : sessionEventOf(ENTRIES, unknown)).toBeUndefined();
    expect(
      noSession === undefined ? undefined : sessionEventOf(ENTRIES, noSession),
    ).toBeUndefined();
  });

  it('[OTR-11] reads only the files that changed in the window, and drops records before it', async () => {
    write([
      line(CLAUDE, [
        claude('old', 500, 'user_prompt', { prompt: BRIEF }),
        claude('new', 5, 'user_prompt', { prompt: BRIEF }),
      ]),
    ]);
    write(['not json', ''], 'logs-2026-12-14T09-00-00.000.jsonl');
    writeFileSync(path.join(directory, 'traces.jsonl'), 'x\n');
    const result = await reportOf(options(), NOW);
    expect(
      result.kind === 'ok' ? result.value.sessions.map((session) => session.key.sessionID) : [],
    ).toEqual(['new']);
    expect(result.kind === 'ok' ? result.value.files.length : 0).toBe(2);
  });

  it('[OTR-12] fails with a typed error when no log file can be read', async () => {
    const empty = await reportOf(options(), NOW);
    expect(empty.kind).toBe('failure');
    const missing = await reportOf(options({ directory: path.join(directory, 'none') }), NOW);
    expect(missing.kind).toBe('failure');
    expect(await mainOf([...LAYOUT_ARGS, '--dir', path.join(directory, 'none')], {}, NOW)).toBe(
      EXIT_FAILURE,
    );
  });

  it('[OTR-13] parses the options and refuses an unknown flag or a bad number', async () => {
    const parsed = parseOptions(
      [...LAYOUT_ARGS, '--window', '30', '--hung-tool', '5', '--slot', 'worker-13', '--json'],
      { BE_OTEL_HOME: '/otel' },
    );
    expect(parsed).toMatchObject({
      directory: '/otel',
      window: 30 * MINUTE,
      slot: 'worker-13',
      json: true,
    });
    expect(parsed?.limits.hungTool).toBe(5 * MINUTE);
    expect(parseOptions([...LAYOUT_ARGS, '--window', 'x'], {})).toBeUndefined();
    expect(parseOptions(['--window', '30'], {})).toBeUndefined();
    expect(parseOptions(['--process-folder', LAYOUT.folder], {})).toBeUndefined();
    expect(await mainOf(['--window', '30'], {}, NOW)).toBe(EXIT_USAGE);
    expect(parseOptions(['--nope'], {})).toBeUndefined();
    expect(await mainOf([...LAYOUT_ARGS, '--nope'], {}, NOW)).toBe(EXIT_USAGE);
  });

  it('[OTR-14] prints a table, the detail of one slot, and the same data as JSON', async () => {
    write([
      line(CLAUDE, [
        claude('s1aaaaaaaaaa', 30, 'user_prompt', { prompt: BRIEF }),
        toolStart('s1aaaaaaaaaa', 25, 'Bash', 't1', { bash_command: 'cat ai-sdlc/setup/build.md' }),
      ]),
    ]);
    const all = await reportOf(options(), NOW);
    expect(all.kind).toBe('ok');
    if (all.kind !== 'ok') return;
    const table = tableOf(all.value.sessions, NOW);
    expect(table.split('\n')[1]).toMatch(
      /^worker-13 +claude +s1aaaaaa +25m +tool Bash 25m +HUNG-TOOL Bash 25m/u,
    );
    const detail = textOf(ENTRIES, all.value, options({ slot: 'worker-13' }));
    expect(detail).toContain('process files read: 1');
    expect(detail).toContain('shell  ai-sdlc/setup/build.md');
    const json: unknown = JSON.parse(textOf(ENTRIES, all.value, options({ json: true })));
    expect(json).toMatchObject({ now: NOW, sessions: [{ slot: 'worker-13' }] });
    expect(await mainOf([...LAYOUT_ARGS, '--dir', directory, '--window', '240'], {}, NOW)).toBe(
      EXIT_PASS,
    );
  });

  it('[OTR-16] a Codex session with one model call and no tool is a one-shot call, not a hung run', async () => {
    const sessions = await sessionsOf([
      line(CODEX, [
        codex('c1', 40, 'codex.sse_event', {
          'event.kind': 'response.completed',
          input_token_count: '2',
          output_token_count: '0',
        }),
        codex('c1', 40, 'codex.user_prompt', { prompt: 'Write a title.' }),
      ]),
    ]);
    expect(sessions[0]?.state.kind).toBe('idle');
    expect(sessions[0]?.verdict).toEqual({ kind: 'ok' });
  });

  it('[OTR-17] the table shows the newest session of each slot and each session that is not idle or not OK; --all shows every session', async () => {
    write([
      line(CLAUDE, [
        claude('older', 50, 'user_prompt', { prompt: BRIEF }),
        claude('older', 49, 'assistant_response', {}),
        claude('newer', 20, 'user_prompt', { prompt: BRIEF }),
        claude('newer', 19, 'assistant_response', {}),
        claude('probe', 18, 'mcp_server_connection', {}),
        claude('busy', 2, 'user_prompt', { prompt: 'no brief' }),
      ]),
    ]);
    const all = await reportOf(options(), NOW);
    expect(all.kind).toBe('ok');
    if (all.kind !== 'ok') return;
    const shown = textOf(ENTRIES, all.value, options());
    expect(shown).toContain('newer');
    expect(shown).toContain('busy');
    expect(shown).not.toContain('older');
    expect(shown).not.toContain('probe');
    expect(shown).toContain('2 more idle sessions (--all)');
    const every = textOf(ENTRIES, all.value, options({ all: true }));
    expect(every).toContain('older');
    expect(every).toContain('probe');
  });

  it('[OTR-15] finds each process file once in a text', () => {
    expect(processFilesIn('cat ai-sdlc/a/b.md AGENTS.md ai-sdlc/a/b.md README.md', LAYOUT)).toEqual(
      ['ai-sdlc/a/b.md', 'AGENTS.md'],
    );
  });

  it('[OTR-18] a markdown file under packages/ai-sdlc is not a process file', () => {
    expect(processFilesIn('cat packages/ai-sdlc/tools/README.md ai-sdlc/a/b.md', LAYOUT)).toEqual([
      'ai-sdlc/a/b.md',
    ]);
  });

  it('[OTR-19] two Codex requests, one over the long-context threshold, give the three counts and the exact list price of their sum (valid)', async () => {
    const completed = (minutes: number, input: number, cached: number, output: number): unknown =>
      codex('c1', minutes, 'codex.sse_event', {
        'event.kind': 'response.completed',
        model: 'gpt-6-luna',
        input_token_count: input,
        cached_token_count: cached,
        output_token_count: output,
      });
    const counts = await countsOf([
      line(CODEX, [
        codex('c1', 12, 'codex.user_prompt', { prompt: BRIEF }),
        completed(10, 200_000, 180_000, 10_000),
        completed(8, 300_000, 250_000, 2000),
      ]),
    ]);
    expect(counts).toMatchObject({
      modelCalls: 2,
      tokensIn: 70_000,
      tokensCached: 430_000,
      tokensOut: 12_000,
      unpriced: [],
    });
    expect(counts?.cost).toBeCloseTo(0.0088 + 0.0165, 9);
  });

  it('[OTR-20] a Claude request that reports a cost of 9 is priced from the table, not from the report (valid)', async () => {
    const counts = await countsOf([
      line(CLAUDE, [
        claude('s1', 12, 'user_prompt', { prompt: BRIEF }),
        claude('s1', 10, 'api_request', {
          model: 'claude-sonnet-5-5',
          input_tokens: 1000,
          output_tokens: 100,
          cache_read_tokens: 0,
          cache_creation_tokens: 0,
          cost_usd: 9,
        }),
      ]),
    ]);
    expect(counts?.cost).toBeCloseTo(0.003, 9);
    expect(counts?.unpriced).toStrictEqual([]);
  });

  it('[OTR-21] a request of a model with no row names the model and adds no cost, and a missing table leaves every model unpriced (invalid)', async () => {
    const lines = [
      line(CLAUDE, [
        claude('s1', 12, 'user_prompt', { prompt: BRIEF }),
        claude('s1', 10, 'api_request', { model: 'x-model', input_tokens: 10, output_tokens: 1 }),
        claude('s1', 9, 'api_request', {
          model: 'claude-sonnet-5-5',
          input_tokens: 1000,
          output_tokens: 100,
        }),
      ]),
    ];
    const withTable = await countsOf(lines);
    expect(withTable?.unpriced).toStrictEqual([{ model: 'x-model', tokens: 11 }]);
    expect(withTable?.cost).toBeCloseTo(0.003, 9);
    const withoutTable = await countsOf(lines, 'none');
    expect(withoutTable).toMatchObject({
      cost: 0,
      unpriced: [
        { model: 'claude-sonnet-5-5', tokens: 1100 },
        { model: 'x-model', tokens: 11 },
      ],
    });
  });

  it('[OTR-23] a Claude request prices its cache writes at the cache-write rate of a row that has one, and as fresh input for a row that has none (valid)', async () => {
    const request = (model: string): unknown =>
      claude('s1', 10, 'api_request', {
        model,
        input_tokens: 1000,
        output_tokens: 100,
        cache_read_tokens: 0,
        cache_creation_tokens: 400,
      });
    const lines = (model: string): readonly string[] => [
      line(CLAUDE, [claude('s1', 12, 'user_prompt', { prompt: BRIEF }), request(model)]),
    ];
    const withRate = await countsOf(lines('claude-opus-5-5'));
    expect(withRate).toMatchObject({ tokensIn: 1400, tokensCached: 0, tokensOut: 100 });
    expect(withRate?.cost).toBeCloseTo((1000 * 4 + 400 * 5 + 100 * 20) / 1_000_000, 12);
    const without = await countsOf(lines('claude-sonnet-5-5'));
    expect(without?.cost).toBeCloseTo((1400 * 2 + 100 * 10) / 1_000_000, 12);
  });

  it('[OTR-22] a Grok turn takes the model of its prompt and is priced with it (valid, exceptional)', async () => {
    const grok = grokEvents(
      [
        {
          timestamp_us: (NOW - 12 * MINUTE) * 1000,
          params: {
            sessionId: 'g1',
            update: {
              sessionUpdate: 'user_message_chunk',
              _meta: { modelId: 'grok-4.7' },
              content: { text: BRIEF },
            },
          },
        },
        {
          timestamp_us: (NOW - 10 * MINUTE) * 1000,
          params: {
            sessionId: 'g1',
            update: {
              sessionUpdate: 'turn_completed',
              usage: {
                inputTokens: 1_000_000,
                outputTokens: 100_000,
                cachedReadTokens: 400_000,
              },
            },
          },
        },
      ],
      '',
    );
    write([line(CLAUDE, [claude('s0', 40, 'user_prompt', { prompt: 'x' })])]);
    const result = await reportOf(options({ prices: PRICES }), NOW, [
      () => op('grok')(async () => Promise.resolve(grok)),
    ]);
    expect(result.kind).toBe('ok');
    const found =
      result.kind === 'ok'
        ? result.value.sessions.find((session) => session.key.harness === 'grok')
        : undefined;
    expect(found?.counts).toMatchObject({
      tokensIn: 600_000,
      tokensCached: 400_000,
      tokensOut: 100_000,
      unpriced: [],
    });
    expect(found?.counts.cost).toBeCloseTo(1.2 + 0.2 + 0.6, 9);
  });

  it('[OTR-24] a Grok turn that sums 40 requests is priced at the base rates by its average prompt, and the same turn with no count at the long rates (valid, exceptional)', async () => {
    const turn = (modelCalls: number | undefined): ReturnType<typeof grokEvents> =>
      grokEvents(
        [
          {
            timestamp_us: (NOW - 12 * MINUTE) * 1000,
            params: {
              sessionId: 'g1',
              update: {
                sessionUpdate: 'user_message_chunk',
                _meta: { modelId: 'grok-4.7' },
                content: { text: BRIEF },
              },
            },
          },
          {
            timestamp_us: (NOW - 10 * MINUTE) * 1000,
            params: {
              sessionId: 'g1',
              update: {
                sessionUpdate: 'turn_completed',
                usage: {
                  inputTokens: 3_348_217,
                  outputTokens: 43_007,
                  cachedReadTokens: 3_201_408,
                  ...(modelCalls === undefined ? {} : { modelCalls }),
                },
              },
            },
          },
        ],
        '',
      );
    write([line(CLAUDE, [claude('s0', 40, 'user_prompt', { prompt: 'x' })])]);
    const costOf = async (modelCalls: number | undefined): Promise<number | undefined> => {
      const events = turn(modelCalls);
      const result = await reportOf(options({ prices: LONG_GROK }), NOW, [
        () => op('grok')(async () => Promise.resolve(events)),
      ]);
      expect(result.kind).toBe('ok');
      return result.kind === 'ok'
        ? result.value.sessions.find((session) => session.key.harness === 'grok')?.counts.cost
        : undefined;
    };
    expect(await costOf(40)).toBeCloseTo(2.152364, 9);
    expect(await costOf(undefined)).toBeCloseTo(4.304728, 9);
    expect(await costOf(0)).toBeCloseTo(4.304728, 9);
  });
});
