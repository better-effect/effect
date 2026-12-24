import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord, propertyOf, isBoolean, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import type { StateError, LoginKind, DeniedVariables } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';
import { tried } from '@better-effect/zf-model';
import type { DenyPrompt, Dialog, HarnessFactory } from '@better-effect/zf-harness-contract';
import {
  anyLineProof,
  EXIT_TWICE,
  noEnv,
  outputOf,
  pluginOf,
  addDirsOf,
} from '@better-effect/zf-harness-contract';
import { claudeTarget, claudeTelemetry } from './otel/index.ts';
import { CLAUDE_BINARY } from './binary.ts';
import { claudeBare } from './bare.ts';
import { claudeSettingsPath } from './settings-path.ts';
import { CLAUDE_INPUT_BOX } from './input-box.ts';

export const CLAUDE_DOCS = 'https://code.claude.com/docs/en/setup';
export const CLAUDE_KEY_VARIABLES: readonly string[] = Object.freeze([
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
]);

export const CLAUDE_MODEL_ID: Readonly<RegExp> = Object.freeze(
  /^(?:claude-[a-z0-9-]+|opus|sonnet|haiku|fable)$/u,
);
export const CLAUDE_DENIED: DeniedVariables = Object.freeze({
  names: Object.freeze([
    'CLAUDECODE',
    'CLAUDE_CODE_ENTRYPOINT',
    'CLAUDE_CODE_MESSAGING_SOCKET',
    'CLAUDE_CODE_MESSAGING_TOKEN',
    'CLAUDE_CODE_SESSION_ID',
    'CLAUDE_CODE_SSE_PORT',
  ]),
  prefixes: Object.freeze(['CLAUDE_CODE_']),
});
export const CLAUDE_START_SCREENS: readonly Dialog[] = Object.freeze([
  Object.freeze({
    name: 'trust-folder',
    patterns: Object.freeze([/Do you trust the files in this folder/u]),
    when: 'start',
    step: 'Claude Code asks to trust this folder. Do the one-time trust step in ai-sdlc/humans-readme/prerequisites.md.',
  } satisfies Dialog),
  Object.freeze({
    name: 'bypass-warning',
    patterns: Object.freeze([/Bypass Permissions mode/u, /Yes, I accept/u]),
    when: 'start',
    step: 'Claude Code asks to accept the bypass mode. Do the one-time bypass step in ai-sdlc/humans-readme/prerequisites.md.',
  } satisfies Dialog),
  Object.freeze({
    name: 'autocompact-notice',
    patterns: Object.freeze([/Autocompact now defaults to/u, /enter to confirm/u]),
    when: 'start',
    step: 'Claude Code shows its one-time notice about autocompact. Do the one-time notice step in ai-sdlc/humans-readme/prerequisites.md.',
  } satisfies Dialog),
]);

export const CLAUDE_DENY_PROMPTS: readonly DenyPrompt[] = Object.freeze([
  Object.freeze({
    name: 'claude-in-chrome',
    patterns: Object.freeze([/Claude in Chrome wants to use the browser/u]),
    allow: Object.freeze(/^Allow$/u),
    deny: Object.freeze(/^Deny$/u),
    footer: Object.freeze(/^enter to confirm · esc to cancel$/u),
    after: Object.freeze(['enter']),
  } satisfies DenyPrompt),
]);

export function claudeLoginKind(stdout: string): LoginKind {
  const parsed = parseJson(stdout);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return 'unknown';
  const status = parsed.value;
  if (propertyOf(status, 'loggedIn', isBoolean) !== true) return 'none';
  return propertyOf(status, 'authMethod', isString) === 'claude.ai' &&
    propertyOf(status, 'apiProvider', isString) === 'firstParty'
    ? 'subscription'
    : 'api-key';
}

export type SettingsKind = 'clean' | 'key' | 'unreadable';

function isSet(value: unknown): boolean {
  return isString(value) && value.trim() !== '';
}

export function claudeSettingsKind(text: string | undefined): SettingsKind {
  if (text === undefined) return 'clean';
  const parsed = parseJson(text);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return 'unreadable';
  const env = parsed.value['env'];
  const named = isRecord(env) && CLAUDE_KEY_VARIABLES.some((name) => isSet(env[name]));
  return named || isSet(parsed.value['apiKeyHelper']) ? 'key' : 'clean';
}

function login(exec: Exec, settings: Op<string | undefined, StateError>): Op<LoginKind> {
  return op('claude-login')(async (ctx) => {
    const output = await ctx.use(outputOf(exec, CLAUDE_BINARY, ['auth', 'status', '--json']));
    const kind = output === undefined ? 'unknown' : claudeLoginKind(output.stdout);
    if (kind !== 'subscription') return kind;
    const read = await ctx.use(tried(settings));
    if (!read.ok) return 'unknown';
    const found = claudeSettingsKind(read.value);
    if (found === 'unreadable') return 'unknown';
    return found === 'key' ? 'api-key' : kind;
  });
}

export interface RemoteStart {
  readonly model: string;
  readonly mcpConfig: string;
  readonly settings: string;
  readonly allowedTools?: readonly string[];
  readonly prompt?: string;
  readonly resume?: string | undefined;
}

export type RemoteMissing = 'model' | 'mcp-config' | 'settings' | 'allowed-tools' | 'resume';

const TOOL_NAME: Readonly<RegExp> = Object.freeze(/^[A-Za-z0-9_-]+$/u);
const SESSION_NAME: Readonly<RegExp> = Object.freeze(/^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/u);

export type RemoteCommand =
  | { readonly kind: 'ok'; readonly command: readonly string[] }
  | { readonly kind: 'failure'; readonly missing: RemoteMissing };

function remoteMissing(input: RemoteStart): RemoteMissing | undefined {
  if (!CLAUDE_MODEL_ID.test(input.model)) return 'model';
  if (input.mcpConfig.trim() === '') return 'mcp-config';
  if (input.settings.trim() === '') return 'settings';
  if (!(input.allowedTools ?? []).every((name) => TOOL_NAME.test(name))) return 'allowed-tools';
  return input.resume !== undefined && !SESSION_NAME.test(input.resume) ? 'resume' : undefined;
}

export function claudeRemoteCommand(input: RemoteStart): RemoteCommand {
  const missing = remoteMissing(input);
  if (missing !== undefined) return { kind: 'failure', missing };
  const allowed = input.allowedTools ?? [];
  const prompt = (input.prompt ?? '').trim();
  return {
    kind: 'ok',
    command: [
      CLAUDE_BINARY,
      '--model',
      input.model,
      '--restricted',
      '--tools',
      '',
      '--strict-mcp-config',
      '--mcp-config',
      input.mcpConfig,
      '--settings',
      input.settings,
      '--permission-mode',
      'dontAsk',
      ...(allowed.length === 0 ? [] : ['--allowedTools', allowed.join(',')]),
      ...(input.resume === undefined ? [] : ['--resume', input.resume]),
      ...(prompt === '' ? [] : ['--', prompt]),
    ],
  };
}

export const claudeHarness: HarnessFactory = (host) =>
  pluginOf({
    id: 'claude',
    binary: CLAUDE_BINARY,
    displayName: 'Claude Code',
    exec: host.exec,
    docs: CLAUDE_DOCS,
    loginFix: 'claude auth login',
    keyVariables: CLAUDE_KEY_VARIABLES,
    deniedVariables: CLAUDE_DENIED,
    loginKind: () => login(host.exec, host.readText(claudeSettingsPath(host))),
    placeKeyFiles: (root) => [
      path.join(root, '.claude', 'settings.json'),
      path.join(root, '.claude', 'settings.local.json'),
    ],
    placeKeyKind: (text) => claudeSettingsKind(text),
    modelList: () =>
      op('claude-models')(async () => Promise.resolve(host.listedModels(CLAUDE_MODEL_ID))),
    proof: anyLineProof(['claude-']),
    startArgs: ({ model, slot, place }) => [
      '--model',
      model,
      ...(place.textReply === true
        ? ['--tools', 'Read,Glob,Grep,Write,Edit', '--permission-mode', 'acceptEdits']
        : ['--permission-mode', 'bypassPermissions']),
      '-n',
      slot,
      ...addDirsOf(place),
    ],
    startEnv: noEnv,
    bare: claudeBare(host),
    dialogs: CLAUDE_START_SCREENS,
    denyPrompts: CLAUDE_DENY_PROMPTS,
    exitKeys: EXIT_TWICE,
    reportsStatus: true,
    inputBox: CLAUDE_INPUT_BOX,
    sandbox: 'none',
    telemetry: claudeTarget,
    usage: claudeTelemetry,
  });
