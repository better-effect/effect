import { map, mapError } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isBoolean, isRecord, isString, propertyOf } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { CHECK_LIMIT_MS, METADATA_SOURCE } from './constants.ts';
import { HERDR_CODES, HerdrError } from './errors.ts';
import type { ExecError } from './errors.ts';
import type { Command } from './model.ts';
import type { Exec, ExecOutput, HerdrPort, Workspace } from './ports.ts';
import { tried } from './try-op.ts';
import {
  decodeEnvelope,
  isNotFound,
  toAgent,
  toForeground,
  toIntegration,
  toPane,
  toPlace,
  toWorkspace,
} from './herdr-decode.ts';
import type { PaneRow } from './herdr-decode.ts';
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

const STATUS_SERVER: readonly string[] = Object.freeze(['status', 'server', '--json']);
const SOCKET_IDENTITY: readonly (readonly string[])[] = Object.freeze([
  Object.freeze(['-c', '%i-%y']),
  Object.freeze(['-f', '%i-%Fm']),
]);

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
  if (isString(value)) return value;
  return (
    propertyOf(propertyOf(value, 'read', isRecord), 'text', isString) ??
    propertyOf(value, 'text', isString)
  );
}

function runningSocketOf(out: ExecOutput): string | undefined {
  const parsed = out.code === 0 ? parseJson(out.stdout) : undefined;
  if (parsed?.kind !== 'ok' || propertyOf(parsed.value, 'running', isBoolean) !== true) {
    return undefined;
  }
  return propertyOf(parsed.value, 'socket', isString);
}

function identityOf(input: HerdrPortInput, socket: string): Op<string | undefined, HerdrError> {
  return op<{ errors: HerdrError }>('herdr-socket-identity')(async (ctx) => {
    for (const flags of SOCKET_IDENTITY) {
      const stated = await ctx.use(
        tried(
          input.exec({
            command: 'stat',
            args: [...flags, socket],
            timeout: input.timeout ?? CHECK_LIMIT_MS,
          }),
        ),
      );
      const text = stated.ok && stated.value.code === 0 ? stated.value.stdout.trim() : '';
      if (text !== '') return text.replaceAll(/\s+/gu, '-');
    }
    return undefined;
  });
}

function serverIDOf(input: HerdrPortInput): Op<string | undefined, HerdrError> {
  return op<{ errors: HerdrError }>('herdr-server-id')(async (ctx) => {
    const socket = runningSocketOf(await ctx.use(raw(input, STATUS_SERVER, 0)));
    return socket === undefined ? undefined : ctx.use(identityOf(input, socket));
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
    return parsed.value;
  });
}

function agentOf(input: HerdrPortInput, name: string): Op<ReturnType<typeof toAgent>, HerdrError> {
  return op<{ errors: HerdrError }>('herdr-agent')(async (ctx) => {
    const envelope = await ctx.use(reply(input, ['agent', 'get', name], 0));
    if (envelope === 'bad-json') {
      return ctx.fail(failure('herdr printed no agent', HERDR_CODES.badJson));
    }
    if ('error' in envelope) {
      return isNotFound(envelope.error.code)
        ? undefined
        : ctx.fail(failure(envelope.error.message, envelope.error.code));
    }
    return toAgent(recordOf(envelope.ok, 'agent'));
  });
}

function rootOf(
  space: { readonly workspaceId: string; readonly label: string },
  active: string | undefined,
  panes: readonly PaneRow[],
): PaneRow | undefined {
  const own = panes.filter((pane) => pane.workspaceID === space.workspaceId);
  return own.find((pane) => pane.tabID === active) ?? own[0];
}

function workspacesOf(
  run: (args: readonly string[]) => Op<unknown, HerdrError>,
): Op<readonly Workspace[], HerdrError> {
  return op<{ errors: HerdrError }>('herdr-workspaces')(async (ctx) => {
    const listed = await ctx.use(run(['workspace', 'list']));
    const panes = listOf(await ctx.use(run(['pane', 'list'])), 'panes', toPane);
    const actives = new Map(
      (propertyOf(listed, 'workspaces', isArray) ?? []).map((item) => [
        propertyOf(item, 'workspace_id', isString),
        propertyOf(item, 'active_tab_id', isString),
      ]),
    );
    return listOf(listed, 'workspaces', toWorkspace).map((space) => {
      const root = rootOf(space, actives.get(space.workspaceId), panes);
      return { ...space, rootPaneId: root?.paneID, cwd: root?.cwd ?? '' };
    });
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
    serverRuns: () =>
      map(raw(input, STATUS_SERVER, 0), (out) => runningSocketOf(out) !== undefined),
    serverID: () => serverIDOf(input),
    schema: () => schemaOf(input),
    integrations: () =>
      map(run(['integration', 'status']), (value) => listOf(value, 'integrations', toIntegration)),
    installIntegration: (kind) => act(['integration', 'install', kind]),
    workspaces: () => workspacesOf(run),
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
