import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isRecord, isString, propertyOf } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import type { LoginKind } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';
import type { HarnessFactory } from '@better-effect/zf-harness-contract';
import {
  anyLineProof,
  EXIT_TWICE,
  noEnv,
  outputOf,
  plainText,
  markerClearProof,
  pluginOf,
  addDirsOf,
  rootWordsOf,
} from '@better-effect/zf-harness-contract';
import type { HarnessPlace } from '@better-effect/zf-harness-contract';
import { codexTarget, codexTelemetry } from './otel/index.ts';
import { CODEX_BINARY } from './binary.ts';

export const CODEX_DOCS = 'https://developers.openai.com/codex/cli';
export const CODEX_KEY_VARIABLES: readonly string[] = Object.freeze([
  'OPENAI_API_KEY',
  'CODEX_API_KEY',
  'OPENAI_BASE_URL',
]);
export const CODEX_NOTICE =
  'Codex starts with its apps, plugins, browser and computer use turned off. It still loads the mcp_servers and the developer_instructions of its own config.toml. Check that file before you go.';
export const CODEX_EFFORT = 'model_reasoning_effort=high';
export const CODEX_NO_UPDATE_CHECK = 'check_for_update_on_startup=false';
export const CODEX_DISABLED_FEATURES: readonly string[] = Object.freeze([
  'apps',
  'plugins',
  'remote_plugin',
  'plugin_sharing',
  'browser_use',
  'browser_use_external',
  'browser_use_full_cdp_access',
  'computer_use',
  'in_app_browser',
]);

const CODEX_UNSANDBOXED = '--dangerously-bypass-approvals-and-sandbox';
const CODEX_SANDBOX = 'workspace-write';
const CODEX_APPROVAL = 'never';
const CHATGPT_LOGIN = 'Logged in using ChatGPT';
const KEY_LOGIN: Readonly<RegExp> = Object.freeze(/API key/iu);
const NOT_LOGGED_IN: Readonly<RegExp> = Object.freeze(/Not logged in/iu);
const LISTED = 'list';

export function codexLoginKind(text: string): LoginKind {
  const plain = plainText(text);
  if (plain.includes(CHATGPT_LOGIN)) return 'subscription';
  if (KEY_LOGIN.test(plain)) return 'api-key';
  return NOT_LOGGED_IN.test(plain) ? 'none' : 'unknown';
}

export function codexModels(stdout: string): readonly string[] | undefined {
  const parsed = parseJson(stdout);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const entries = parsed.value['models'];
  if (!isArray(entries)) return undefined;
  return entries.flatMap((item) => {
    const slug = propertyOf(item, 'slug', isString);
    return slug !== undefined && propertyOf(item, 'visibility', isString) === LISTED ? [slug] : [];
  });
}

function login(exec: Exec): Op<LoginKind> {
  return op('codex-login')(async (ctx) => {
    const output = await ctx.use(outputOf(exec, CODEX_BINARY, ['login', 'status']));
    return output === undefined ? 'unknown' : codexLoginKind(`${output.stdout}\n${output.stderr}`);
  });
}

function models(exec: Exec): Op<readonly string[]> {
  return op('codex-models')(async (ctx) => {
    const first = await ctx.use(outputOf(exec, CODEX_BINARY, ['debug', 'models']));
    const listed = first === undefined ? undefined : codexModels(first.stdout);
    if (listed !== undefined) return listed;
    const bundled = await ctx.use(outputOf(exec, CODEX_BINARY, ['debug', 'models', '--bundled']));
    return (bundled === undefined ? undefined : codexModels(bundled.stdout)) ?? [];
  });
}

function sandboxWords(place: HarnessPlace | undefined): readonly string[] {
  if (place === undefined) return [CODEX_UNSANDBOXED];
  return [
    ...rootWordsOf(place, '-C'),
    '--sandbox',
    CODEX_SANDBOX,
    '--ask-for-approval',
    CODEX_APPROVAL,
    ...addDirsOf(place),
  ];
}

export const codexHarness: HarnessFactory = (host) =>
  pluginOf({
    id: 'codex',
    binary: CODEX_BINARY,
    displayName: 'Codex',
    exec: host.exec,
    docs: CODEX_DOCS,
    loginFix: 'codex login',
    keyVariables: CODEX_KEY_VARIABLES,
    loginKind: () => login(host.exec),
    modelList: () => models(host.exec),
    proof: anyLineProof(),
    startArgs: ({ model, place }) => [
      '--no-daemon',
      '-m',
      model,
      '-c',
      CODEX_EFFORT,
      '-c',
      CODEX_NO_UPDATE_CHECK,
      ...CODEX_DISABLED_FEATURES.flatMap((feature) => ['--disable', feature]),
      ...sandboxWords(place),
    ],
    startEnv: noEnv,
    exitKeys: EXIT_TWICE,
    reportsStatus: true,
    sandbox: 'writes-confined',
    startNotice: CODEX_NOTICE,
    clearCommand: '/new',
    clearProof: markerClearProof,
    telemetry: codexTarget,
    usage: codexTelemetry,
  });
