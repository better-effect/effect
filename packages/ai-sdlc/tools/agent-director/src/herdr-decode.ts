import {
  isArray,
  isBoolean,
  isNumber,
  isRecord,
  isString,
  propertyOf,
} from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { HERDR_CODES } from './errors.ts';
import type { AgentStatus, HerdrPlace } from './model.ts';
import type { Agent, Integration, Workspace } from './ports.ts';

export const HERDR_METHODS: readonly string[] = Object.freeze([
  'workspace.create',
  'agent.start',
  'agent.prompt',
  'agent.get',
  'agent.read',
  'agent.send_keys',
  'pane.run',
  'pane.wait_output',
  'pane.report_metadata',
  'pane.process_info',
  'notification.show',
]);

export const HERDR_FIELD_NAMES: readonly string[] = Object.freeze([
  'result',
  'error',
  'code',
  'message',
  'workspace',
  'workspace_id',
  'root_pane',
  'pane_id',
  'workspaces',
  'label',
  'cwd',
  'agents',
  'agent',
  'name',
  'kind',
  'status',
  'agent_session',
  'completion_seq',
  'integrations',
  'installed',
  'outdated',
  'version',
  'server',
  'pid',
  'text',
]);

export interface EnvelopeValue {
  readonly ok: unknown;
}

export interface EnvelopeFailure {
  readonly error: { readonly code: string; readonly message: string };
}

export type Envelope = EnvelopeValue | EnvelopeFailure | 'bad-json';

const STATUSES: readonly AgentStatus[] = Object.freeze(['idle', 'working', 'blocked', 'done']);

export function decodeEnvelope(text: string): Envelope {
  const parsed = parseJson(text);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return 'bad-json';
  const body = parsed.value;
  const failure = body['error'];
  if (isRecord(failure)) {
    return {
      error: {
        code: propertyOf(failure, 'code', isString) ?? HERDR_CODES.failed,
        message: propertyOf(failure, 'message', isString) ?? '',
      },
    };
  }
  return 'result' in body ? { ok: body['result'] } : 'bad-json';
}

export function statusOf(status: unknown): AgentStatus {
  return STATUSES.find((known) => known === status) ?? 'unknown';
}

function paneIDOf(pane: unknown): string | undefined {
  return isString(pane) ? pane : propertyOf(pane, 'pane_id', isString);
}

export function toAgent(value: unknown): Agent | undefined {
  const name = propertyOf(value, 'name', isString);
  const paneID = propertyOf(value, 'pane_id', isString);
  if (name === undefined || paneID === undefined) return undefined;
  return {
    name,
    paneId: paneID,
    kind: propertyOf(value, 'kind', isString) ?? '',
    status: statusOf(isRecord(value) ? value['status'] : undefined),
    sessionRef: propertyOf(value, 'agent_session', isString),
    completionSeq: propertyOf(value, 'completion_seq', isNumber),
  };
}

export function toWorkspace(value: unknown): Workspace | undefined {
  const workspaceID = propertyOf(value, 'workspace_id', isString);
  if (workspaceID === undefined) return undefined;
  return {
    workspaceId: workspaceID,
    label: propertyOf(value, 'label', isString) ?? '',
    rootPaneId: paneIDOf(isRecord(value) ? value['root_pane'] : undefined),
    cwd: propertyOf(value, 'cwd', isString) ?? '',
  };
}

export function toIntegration(value: unknown): Integration | undefined {
  const kind = propertyOf(value, 'kind', isString);
  if (kind === undefined) return undefined;
  return {
    kind,
    installed: propertyOf(value, 'installed', isBoolean) ?? false,
    outdated: propertyOf(value, 'outdated', isBoolean) ?? false,
  };
}

const FOREGROUND_KEYS: readonly string[] = Object.freeze([
  'foreground_processes',
  'processes',
  'foreground',
]);

function programOf(item: unknown): string | undefined {
  const named = propertyOf(item, 'name', isString);
  if (named !== undefined) return named;
  const command = isRecord(item) ? (item['cmdline'] ?? item['argv']) : undefined;
  return isArray(command) ? command.find(isString) : propertyOf(item, 'cmdline', isString);
}

export function toForeground(value: unknown): readonly string[] | undefined {
  const inner = isRecord(value) ? (value['process_info'] ?? value) : value;
  const list = FOREGROUND_KEYS.map((key) => propertyOf(inner, key, isArray)).find(
    (found) => found !== undefined,
  );
  if (list === undefined) return undefined;
  const names = list.flatMap((item) => programOf(item) ?? []);
  return names.length === list.length ? names : undefined;
}

export function toPlace(result: unknown): HerdrPlace | undefined {
  if (!isRecord(result)) return undefined;
  const workspace = result['workspace'];
  const workspaceID = propertyOf(workspace, 'workspace_id', isString);
  const nested = isRecord(workspace) ? workspace['root_pane'] : undefined;
  const paneID = paneIDOf(result['root_pane'] ?? nested);
  return workspaceID === undefined || paneID === undefined
    ? undefined
    : { workspaceId: workspaceID, paneId: paneID };
}
