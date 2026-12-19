import { map, mapError } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isRecord, isString, propertyOf } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { CHECK_LIMIT_MS, METADATA_SOURCE } from './constants.ts';
import { HERDR_CODES, HerdrError } from './errors.ts';
import type { ExecError } from './errors.ts';
import type { Command } from './model.ts';
import type { Exec, ExecOutput, HerdrPort } from './ports.ts';
import { tried } from './try-op.ts';
import {
  decodeEnvelope,
  toAgent,
  toForeground,
  toIntegration,
  toPlace,
  toWorkspace,
} from './herdr-decode.ts';
import type { Envelope, EnvelopeFailure } from './herdr-decode.ts';

export interface HerdrPortInput {
  readonly command: Command;
  readonly exec: Exec;
  readonly timeout?: number;
}

const EXEC_CODES: Readonly<Record<ExecError['reason'], string>> = Object.freeze({
  'not-installed': HERDR_CODES.notInstalled,
  timeout: HERDR_CODES.noAnswer,
  failed: HERDR_CODES.failed,
});

const PID_TEXT: Readonly<RegExp> = Object.freeze(/pid\D*(\d+)/iu);
const PID_NUMBER: Readonly<RegExp> = Object.freeze(/^\d+$/u);

function failure(message: string, code: string): HerdrError {
  return new HerdrError({ message, code });
}

function errorEnvelopeOf(out: ExecOutput): EnvelopeFailure | undefined {
  for (const text of [out.stdout, out.stderr]) {
    const envelope = decodeEnvelope(text);
    if (typeof envelope === 'object' && 'error' in envelope) return envelope;
  }
  return undefined;
}

function failedOutput(out: ExecOutput): HerdrError {
  const known = errorEnvelopeOf(out);
  if (known !== undefined) return failure(known.error.message, known.error.code);
  const text = out.stderr.trim() === '' ? out.stdout.trim() : out.stderr.trim();
  return failure(text === '' ? `herdr exited with ${String(out.code)}` : text, HERDR_CODES.failed);
}

function raw(
  input: HerdrPortInput,
  args: readonly string[],
  extra: number,
): Op<ExecOutput, HerdrError> {
  const [program = '', ...rest] = input.command;
  const timeout = (input.timeout ?? CHECK_LIMIT_MS) + extra;
  return mapError(input.exec({ command: program, args: [...rest, ...args], timeout }), (error) =>
    failure(error.message, EXEC_CODES[error.reason]),
  );
}

function reply(
  input: HerdrPortInput,
  args: readonly string[],
  extra: number,
): Op<Envelope, HerdrError> {
  return op<{ errors: HerdrError }>('herdr-reply')(async (ctx) => {
    const out = await ctx.use(raw(input, args, extra));
    if (out.code === 0) return decodeEnvelope(out.stdout);
    return errorEnvelopeOf(out) ?? ctx.fail(failedOutput(out));
  });
}

function result(
  input: HerdrPortInput,
  args: readonly string[],
  extra = 0,
): Op<unknown, HerdrError> {
  return op<{ errors: HerdrError }>('herdr-result')(async (ctx) => {
    const envelope = await ctx.use(reply(input, args, extra));
    if (envelope === 'bad-json') {
      return ctx.fail(
        failure(`herdr printed no result for ${args.join(' ')}`, HERDR_CODES.badJson),
      );
    }
    return 'error' in envelope
      ? ctx.fail(failure(envelope.error.message, envelope.error.code))
      : envelope.ok;
  });
}

function done(input: HerdrPortInput, args: readonly string[], extra = 0): Op<void, HerdrError> {
  return op<{ errors: HerdrError }>('herdr-done')(async (ctx) => {
    const envelope = await ctx.use(reply(input, args, extra));
    if (typeof envelope === 'object' && 'error' in envelope) {
      return ctx.fail(failure(envelope.error.message, envelope.error.code));
    }
    return undefined;
  });
}

function decoded<T>(
  source: Op<unknown, HerdrError>,
  convert: (value: unknown) => T | undefined,
  what: string,
): Op<T, HerdrError> {
  return op<{ errors: HerdrError }>('herdr-decoded')(async (ctx) => {
    const value = convert(await ctx.use(source));
    return value === undefined
      ? ctx.fail(failure(`herdr answered with no ${what}`, HERDR_CODES.badJson))
      : value;
  });
}

function listOf<T>(
  value: unknown,
  key: string,
  convert: (item: unknown) => T | undefined,
): readonly T[] {
  const items = isArray(value) ? value : (propertyOf(value, key, isArray) ?? []);
  return items.map(convert).filter((item): item is T => item !== undefined);
}

function recordOf(value: unknown, key: string): unknown {
  return isRecord(value) && isRecord(value[key]) ? value[key] : value;
}

function textOf(value: unknown): string | undefined {
  return isString(value) ? value : propertyOf(value, 'text', isString);
}

function serverPidOf(out: ExecOutput): string | undefined {
  const envelope = decodeEnvelope(out.stdout);
  if (typeof envelope === 'object' && 'ok' in envelope) {
    const server = recordOf(envelope.ok, 'server');
    const pid: unknown = isRecord(server) ? server['pid'] : undefined;
    if (typeof pid === 'number' || typeof pid === 'string') return String(pid);
  }
  return PID_TEXT.exec(out.stdout)?.[1];
}

function serverIDOf(input: HerdrPortInput): Op<string | undefined, HerdrError> {
  return op<{ errors: HerdrError }>('herdr-server-id')(async (ctx) => {
    const out = await ctx.use(raw(input, ['status', 'server'], 0));
    const pid = out.code === 0 ? serverPidOf(out) : undefined;
    if (pid === undefined || !PID_NUMBER.test(pid)) return undefined;
    const started = await ctx.use(
      tried(
        input.exec({
          command: 'ps',
          args: ['-o', 'lstart=', '-p', pid],
          timeout: input.timeout ?? CHECK_LIMIT_MS,
        }),
      ),
    );
    const at =
      started.ok && started.value.code === 0
        ? started.value.stdout.trim().replaceAll(/\s+/gu, '-')
        : '';
    return at === '' ? undefined : `${pid}@${at}`;
  });
}

function versionOf(input: HerdrPortInput): Op<string, HerdrError> {
  return op<{ errors: HerdrError }>('herdr-version')(async (ctx) => {
    const out = await ctx.use(raw(input, ['--version'], 0));
    return out.code === 0
      ? (out.stdout.trim().split(/\s+/u).at(-1) ?? '')
      : ctx.fail(failedOutput(out));
  });
}

function schemaOf(input: HerdrPortInput): Op<unknown, HerdrError> {
  return op<{ errors: HerdrError }>('herdr-schema')(async (ctx) => {
    const out = await ctx.use(raw(input, ['api', 'schema', '--json'], 0));
    if (out.code !== 0) return ctx.fail(failedOutput(out));
    const parsed = parseJson(out.stdout);
    if (parsed.kind !== 'ok') {
      return ctx.fail(failure('herdr api schema printed no JSON', HERDR_CODES.badJson));
    }
    return isRecord(parsed.value) && 'result' in parsed.value
      ? parsed.value['result']
      : parsed.value;
  });
}

function agentOf(input: HerdrPortInput, name: string): Op<ReturnType<typeof toAgent>, HerdrError> {
  return op<{ errors: HerdrError }>('herdr-agent')(async (ctx) => {
    const envelope = await ctx.use(reply(input, ['agent', 'get', name], 0));
    if (envelope === 'bad-json') {
      return ctx.fail(failure('herdr printed no agent', HERDR_CODES.badJson));
    }
    if ('error' in envelope) {
      return envelope.error.code === HERDR_CODES.notFound
        ? undefined
        : ctx.fail(failure(envelope.error.message, envelope.error.code));
    }
    return toAgent(recordOf(envelope.ok, 'agent'));
  });
}

function envFlags(env: Readonly<Record<string, string>>): readonly string[] {
  return Object.entries(env).flatMap(([key, value]) => ['--env', `${key}=${value}`]);
}

export function herdrPort(input: HerdrPortInput): HerdrPort {
  const run = (args: readonly string[], extra = 0): Op<unknown, HerdrError> =>
    result(input, args, extra);
  const act = (args: readonly string[], extra = 0): Op<void, HerdrError> =>
    done(input, args, extra);
  const port: HerdrPort = {
    version: () => versionOf(input),
    serverRuns: () => map(raw(input, ['status', 'server'], 0), (out) => out.code === 0),
    serverID: () => serverIDOf(input),
    schema: () => schemaOf(input),
    integrations: () =>
      map(run(['integration', 'status']), (value) => listOf(value, 'integrations', toIntegration)),
    installIntegration: (kind) => act(['integration', 'install', kind]),
    workspaces: () =>
      map(run(['workspace', 'list']), (value) => listOf(value, 'workspaces', toWorkspace)),
    createWorkspace: (create) =>
      decoded(
        run([
          'workspace',
          'create',
          '--cwd',
          create.cwd,
          '--label',
          create.label,
          '--no-focus',
          ...envFlags(create.env),
        ]),
        toPlace,
        'workspace',
      ),
    closeWorkspace: (workspaceID) => act(['workspace', 'close', workspaceID]),
    renameWorkspace: (workspaceID, label) => act(['workspace', 'rename', workspaceID, label]),
    runInPane: (paneID, command) => act(['pane', 'run', paneID, command]),
    waitOutput: (paneID, text, timeout) =>
      act(['pane', 'wait-output', paneID, '--match', text, '--timeout', String(timeout)], timeout),
    setToken: (paneID, name, value) =>
      act([
        'pane',
        'report-metadata',
        paneID,
        '--source',
        METADATA_SOURCE,
        '--token',
        `${name}=${value}`,
      ]),
    foreground: (paneID) =>
      map(run(['pane', 'process-info', '--pane', paneID]), (value) => toForeground(value)),
    agents: () => map(run(['agent', 'list']), (value) => listOf(value, 'agents', toAgent)),
    agent: (name) => agentOf(input, name),
    startAgent: (start) =>
      decoded(
        run(
          [
            'agent',
            'start',
            start.name,
            '--kind',
            start.kind,
            '--pane',
            start.paneId,
            '--timeout',
            String(start.timeout),
            '--',
            ...start.args,
          ],
          start.timeout,
        ),
        (value) => toAgent(recordOf(value, 'agent')),
        'agent',
      ),
    prompt: (name, text) => act(['agent', 'prompt', name, text]),
    sendKeys: (name, keys) => act(['agent', 'send-keys', name, ...keys]),
    read: (name, source, lines) =>
      decoded(
        run([
          'agent',
          'read',
          name,
          '--source',
          source,
          ...(lines === undefined ? [] : ['--lines', String(lines)]),
        ]),
        textOf,
        'text',
      ),
    notify: (title, body) =>
      act(['notification', 'show', title, '--body', body, '--sound', 'request']),
  };
  return Object.freeze(port);
}
