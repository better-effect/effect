import { isArray, isNumber, isRecord, isString, propertyOf } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { HERDR_CODES } from './errors.ts';
import { plainText } from './harness/shared.ts';
import type { AgentStatus, HerdrPlace } from './model.ts';
import type { Agent, Integration, Workspace } from './ports.ts';

export const HERDR_METHODS: readonly string[] = Object.freeze([
  'workspace.create',
  'workspace.list',
  'workspace.close',
  'workspace.rename',
  'agent.start',
  'agent.prompt',
  'agent.get',
  'agent.list',
  'agent.read',
  'agent.send_keys',
  'pane.list',
  'pane.wait_for_output',
  'pane.report_metadata',
  'pane.process_info',
  'notification.show',
  'integration.list',
  'integration.install',
]);

export const HERDR_FIELD_NAMES: readonly string[] = Object.freeze([
  'result',
  'error',
  'code',
  'message',
  'workspace',
  'workspaces',
  'workspace_id',
  'active_tab_id',
  'tab_id',
  'root_pane',
  'panes',
  'pane_id',
  'label',
  'cwd',
  'agents',
  'agent',
  'name',
  'agent_status',
  'agent_session',
  'completion_seq',
  'value',
  'process_info',
  'foreground_processes',
]);

export const NOT_FOUND_SUFFIX = '_not_found';
export const NOT_FOUND_CODE = 'not_found';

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

export function isNotFound(code: string): boolean {
  return code === NOT_FOUND_CODE || code.endsWith(NOT_FOUND_SUFFIX);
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
    kind: propertyOf(value, 'agent', isString) ?? '',
    status: statusOf(isRecord(value) ? value['agent_status'] : undefined),
    sessionRef: propertyOf(propertyOf(value, 'agent_session', isRecord), 'value', isString),
    completionSeq: propertyOf(value, 'completion_seq', isNumber),
  };
}

export function toWorkspace(value: unknown): Workspace | undefined {
  const workspaceID = propertyOf(value, 'workspace_id', isString);
  if (workspaceID === undefined) return undefined;
  return {
    workspaceId: workspaceID,
    label: propertyOf(value, 'label', isString) ?? '',
    rootPaneId: undefined,
    cwd: '',
  };
}

export interface PaneRow {
  readonly paneID: string;
  readonly workspaceID: string;
  readonly tabID: string;
  readonly cwd: string;
}

export function toPane(value: unknown): PaneRow | undefined {
  const paneID = propertyOf(value, 'pane_id', isString);
  const workspaceID = propertyOf(value, 'workspace_id', isString);
  const tabID = propertyOf(value, 'tab_id', isString);
  if (paneID === undefined || workspaceID === undefined || tabID === undefined) return undefined;
  return { paneID, workspaceID, tabID, cwd: propertyOf(value, 'cwd', isString) ?? '' };
}

const INTEGRATION_LINE: Readonly<RegExp> = Object.freeze(
  /^(?<kind>\S+)(?: \(experimental\))?: (?<state>not installed|current|outdated|needs repair)\b/u,
);

export function toIntegrations(text: string): readonly Integration[] {
  return plainText(text)
    .split('\n')
    .flatMap((line) => {
      const groups = INTEGRATION_LINE.exec(line.trim())?.groups;
      const kind = groups?.['kind'];
      const state = groups?.['state'];
      if (kind === undefined || state === undefined) return [];
      return [
        {
          kind,
          installed: state !== 'not installed',
          outdated: state === 'outdated' || state === 'needs repair',
        },
      ];
    });
}

export function toForeground(value: unknown): readonly string[] | undefined {
  const inner = isRecord(value) && isRecord(value['process_info']) ? value['process_info'] : value;
  const list = propertyOf(inner, 'foreground_processes', isArray);
  if (list === undefined) return undefined;
  const names = list.flatMap((item) => propertyOf(item, 'name', isString) ?? []);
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
