import {
  isArray,
  isBoolean,
  isNumber,
  isRecord,
  isString,
  propertyOf,
} from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { CORE_LABELS, CORE_OWNER, HARNESS_KINDS } from './constants.ts';
import { CORE_CODES } from './errors.ts';
import type { AgentStatus, TerminalPlace } from './model.ts';
import type { Agent, TerminalRow } from './ports.ts';

export const CORE_METHODS: readonly string[] = Object.freeze([
  'hello',
  'server.status',
  'rpc.discover',
  'terminal.list',
  'terminal.get',
  'terminal.run',
  'terminal.send',
  'terminal.keys',
  'terminal.read',
  'terminal.label',
]);

export const CORE_FIELDS: readonly string[] = Object.freeze([
  'address',
  'name',
  'labels',
  'state',
  'status',
  'foreground',
  'argv',
  'turn',
  'text',
  'complete',
  'why',
  'core',
  'id',
  'version',
  'methods',
  'generation',
  'kind',
]);

export interface ReplyValue {
  readonly ok: unknown;
}

export interface ReplyFailure {
  readonly error: { readonly code: string; readonly message: string };
}

export type Reply = ReplyValue | ReplyFailure | 'bad-json';

export interface TerminalRead {
  readonly text: string;
  readonly complete: boolean;
}

const JSONRPC_VERSION = '2.0';
const LIVE = 'live';
const STATUSES: readonly AgentStatus[] = Object.freeze([
  'idle',
  'working',
  'blocked',
  'done',
  'error',
]);
const SHELLS: readonly string[] = Object.freeze([
  'sh',
  'bash',
  'zsh',
  'fish',
  'dash',
  'ksh',
  'tcsh',
  'csh',
  'nu',
  'pwsh',
  'elvish',
]);

function failureOf(error: Readonly<Record<string, unknown>>): ReplyFailure {
  const data = propertyOf(error, 'data', isRecord);
  return {
    error: {
      code:
        propertyOf(data, 'kind', isString) ??
        propertyOf(error, 'kind', isString) ??
        CORE_CODES.failed,
      message: propertyOf(error, 'message', isString) ?? '',
    },
  };
}

export function decodeReply(text: string): Reply {
  const parsed = parseJson(text.trim());
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return 'bad-json';
  const body = parsed.value;
  if (body['jsonrpc'] !== JSONRPC_VERSION) return 'bad-json';
  const error = body['error'];
  if (isRecord(error)) return failureOf(error);
  return 'result' in body ? { ok: body['result'] } : 'bad-json';
}

export function decodeFailure(text: string): ReplyFailure | undefined {
  const parsed = parseJson(text.trim());
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const error = parsed.value['error'];
  return isRecord(error) ? failureOf(error) : undefined;
}

export function isNotFound(code: string): boolean {
  return code === CORE_CODES.notFound || code === CORE_CODES.finished;
}

export function statusOf(status: unknown): AgentStatus {
  const word = propertyOf(status, 'state', isString);
  return STATUSES.find((known) => known === word) ?? 'unknown';
}

export function isShellName(program: string): boolean {
  const name = program.replace(/^-/u, '').split('/').pop() ?? '';
  return SHELLS.includes(name);
}

function foregroundOf(terminal: unknown): Readonly<Record<string, unknown>> | undefined {
  return propertyOf(terminal, 'foreground', isRecord);
}

export function labelsOf(terminal: unknown): Readonly<Record<string, string>> {
  const raw = propertyOf(terminal, 'labels', isRecord) ?? {};
  return Object.fromEntries(
    Object.entries(raw).flatMap(([key, value]) => (isString(value) ? [[key, value]] : [])),
  );
}

function kindOf(terminal: unknown, foreground: Readonly<Record<string, unknown>>): string {
  const argv = propertyOf(foreground, 'argv', isArray) ?? [];
  const first = argv.find(isString) ?? '';
  const program = first.split('/').pop() ?? '';
  const known = HARNESS_KINDS.find((kind) => kind === program);
  return known ?? labelsOf(terminal)[CORE_LABELS.harness] ?? '';
}

export function toAgent(terminal: unknown): Agent | undefined {
  const name = propertyOf(terminal, 'name', isString);
  const address = propertyOf(terminal, 'address', isString);
  if (name === undefined || address === undefined) return undefined;
  if (propertyOf(terminal, 'state', isString) !== LIVE) return undefined;
  const foreground = foregroundOf(terminal);
  if (foreground === undefined) return undefined;
  const program = propertyOf(foreground, 'name', isString);
  if (program === undefined || isShellName(program)) return undefined;
  return {
    name,
    address,
    kind: kindOf(terminal, foreground),
    status: statusOf(isRecord(terminal) ? terminal['status'] : undefined),
    turn: propertyOf(terminal, 'turn', isNumber) ?? 0,
  };
}

export function endedOf(terminal: unknown): string | undefined {
  const state = propertyOf(terminal, 'state', isString);
  if (state === undefined || state === LIVE) return undefined;
  const reason = propertyOf(terminal, 'reason', isString) ?? '';
  return reason === '' ? state : reason;
}

export function toTerminalRow(terminal: unknown): TerminalRow | undefined {
  const name = propertyOf(terminal, 'name', isString);
  const address = propertyOf(terminal, 'address', isString);
  if (name === undefined || address === undefined) return undefined;
  const labels = labelsOf(terminal);
  const ended = endedOf(terminal);
  return {
    ...(ended === undefined ? {} : { ended }),
    name,
    address,
    ours: labels[CORE_LABELS.owner] === CORE_OWNER,
    slot: labels[CORE_LABELS.slot],
    space: labels[CORE_LABELS.space],
    agent: toAgent(terminal),
  };
}

export function toForeground(terminal: unknown): readonly string[] | undefined {
  const name = propertyOf(foregroundOf(terminal), 'name', isString);
  return name === undefined ? undefined : [name];
}

export function toPlace(result: unknown): TerminalPlace | undefined {
  const name = propertyOf(result, 'name', isString);
  const address = propertyOf(result, 'address', isString);
  return name === undefined || address === undefined ? undefined : { name, address };
}

export function toRead(result: unknown): TerminalRead | undefined {
  const text = propertyOf(result, 'text', isString);
  if (text === undefined) return undefined;
  return { text, complete: propertyOf(result, 'complete', isBoolean) ?? true };
}
