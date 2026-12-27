import {
  isArray,
  isBoolean,
  isNumber,
  isRecord,
  isString,
  propertyOf,
} from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { CORE_LABELS, CORE_CODES } from '@better-effect/zf-model';
import { isShellName, ownedBy } from '@better-effect/zf-session-host-contract';
import type { ProgramLookup, Agent, HostTerminal } from '@better-effect/zf-session-host-contract';
import { HERDR_LABELS } from './herdr-profile.ts';
import type { AgentStatus, TerminalPlace } from '@better-effect/zf-model';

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

export function statusOf(status: unknown): AgentStatus {
  const word = propertyOf(status, 'state', isString);
  return STATUSES.find((known) => known === word) ?? 'unknown';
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

function kindOf(
  terminal: unknown,
  foreground: Readonly<Record<string, unknown>>,
  harnessOf: ProgramLookup,
): string {
  const argv = propertyOf(foreground, 'argv', isArray) ?? [];
  const first = argv.find(isString) ?? '';
  const program = first.split('/').pop() ?? '';
  return harnessOf(program) ?? labelsOf(terminal)[CORE_LABELS.harness] ?? '';
}

function agentOf(
  terminal: unknown,
  place: { readonly name: string; readonly address: string },
  kind: string,
  status: AgentStatus,
): Agent {
  return { ...place, kind, status, turn: propertyOf(terminal, 'turn', isNumber) ?? 0 };
}

export function toAgent(terminal: unknown, harnessOf: ProgramLookup): Agent | undefined {
  const name = propertyOf(terminal, 'name', isString);
  const address = propertyOf(terminal, 'address', isString);
  if (name === undefined || address === undefined) return undefined;
  if (propertyOf(terminal, 'state', isString) !== LIVE) return undefined;
  const place = { name, address };
  const foreground = foregroundOf(terminal);
  if (foreground === undefined) {
    const labeled = labelsOf(terminal)[CORE_LABELS.harness] ?? '';
    return labeled === '' ? undefined : agentOf(terminal, place, labeled, 'unknown');
  }
  const program = propertyOf(foreground, 'name', isString);
  if (program === undefined || isShellName(program)) return undefined;
  const status = statusOf(isRecord(terminal) ? terminal['status'] : undefined);
  return agentOf(terminal, place, kindOf(terminal, foreground, harnessOf), status);
}

export function endedOf(terminal: unknown): string | undefined {
  const state = propertyOf(terminal, 'state', isString);
  if (state === undefined || state === LIVE) return undefined;
  const reason = propertyOf(terminal, 'reason', isString) ?? '';
  return reason === '' ? state : reason;
}

export function toTerminalRow(
  terminal: unknown,
  harnessOf: ProgramLookup,
): HostTerminal | undefined {
  const name = propertyOf(terminal, 'name', isString);
  const address = propertyOf(terminal, 'address', isString);
  if (name === undefined || address === undefined) return undefined;
  const labels = labelsOf(terminal);
  const ended = endedOf(terminal);
  const foreground = ended === undefined ? toForeground(terminal) : undefined;
  return {
    ...(ended === undefined ? {} : { ended }),
    ...(foreground === undefined ? {} : { foreground }),
    name,
    address,
    ours: ownedBy(labels),
    slot: labels[CORE_LABELS.slot],
    placement: labels[HERDR_LABELS.space],
    labels,
    agent: toAgent(terminal, harnessOf),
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
