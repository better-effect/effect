import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { LoginKind } from '@better-effect/zf-model';
import type { Exec, ExecOutput } from '@better-effect/zf-ports';
import type { HarnessFactory } from '@better-effect/zf-harness-contract';
import {
  anyLineProof,
  EXIT_TWICE,
  noEnv,
  outputOf,
  plainText,
  pluginOf,
  rootWordsOf,
} from '@better-effect/zf-harness-contract';
import { grokTarget, grokTelemetry } from './otel/index.ts';
import { GROK_BINARY } from './binary.ts';
import { grokBare } from './bare.ts';
import { grokProfile } from './profile.ts';
import { grokDenyWords } from './deny-rules.ts';
import { GROK_INPUT_BOX } from './input-box.ts';

export const GROK_DOCS = 'https://grok.com/product/build';
export const GROK_KEY_VARIABLES: readonly string[] = Object.freeze(['XAI_API_KEY', 'GROK_API_KEY']);
export const GROK_SUBSCRIPTION_LINE = 'You are logged in with grok.com.';

const MODELS_HEADING = 'Available models:';
const MODEL_LINE: Readonly<RegExp> = Object.freeze(/^\s+[*-]\s+(\S+)/u);
const KEY_LOGIN: Readonly<RegExp> = Object.freeze(/API key/iu);

export function grokLoginKind(stdout: string): LoginKind {
  const first = plainText(stdout)
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line === GROK_SUBSCRIPTION_LINE || KEY_LOGIN.test(line));
  if (first === undefined) return 'unknown';
  return first === GROK_SUBSCRIPTION_LINE ? 'subscription' : 'api-key';
}

function listed(exec: Exec): Op<ExecOutput | undefined> {
  return outputOf(exec, GROK_BINARY, ['models']);
}

const LOGIN_TRIES = 3;
const LOGIN_WAIT_MS = 2000;

export function grokLoginOf(exec: Exec): Op<LoginKind> {
  return op('grok-login')(async (ctx) => {
    for (let attempt = 1; attempt <= LOGIN_TRIES; attempt += 1) {
      const output = await ctx.use(listed(exec));
      const kind = output === undefined ? 'unknown' : grokLoginKind(output.stdout);
      if (kind !== 'unknown') return kind;
      if (attempt < LOGIN_TRIES) await ctx.sleep(LOGIN_WAIT_MS * attempt);
    }
    return 'unknown';
  });
}

export function grokModels(stdout: string): readonly string[] {
  const lines = plainText(stdout).split('\n');
  const heading = lines.findIndex((line) => line.trim() === MODELS_HEADING);
  if (heading === -1) return [];
  return lines.slice(heading + 1).flatMap((line) => {
    const model = MODEL_LINE.exec(line)?.[1];
    return model === undefined ? [] : [model];
  });
}

export const grokHarness: HarnessFactory = (host) =>
  pluginOf({
    id: 'grok',
    binary: GROK_BINARY,
    displayName: 'Grok',
    exec: host.exec,
    docs: GROK_DOCS,
    loginFix: 'grok login',
    keyVariables: GROK_KEY_VARIABLES,
    loginKind: () => grokLoginOf(host.exec),
    modelList: () =>
      op('grok-models')(async (ctx) => {
        const output = await ctx.use(listed(host.exec));
        return output === undefined ? [] : grokModels(output.stdout);
      }),
    proof: anyLineProof(),
    startArgs: ({ model, place }) => [
      '-m',
      model,
      ...(place.textReply === true
        ? ['--tools', 'Read,Glob,Grep,Write,Edit', '--permission-mode', 'acceptEdits']
        : ['--always-approve']),
      ...grokDenyWords(place),
      ...rootWordsOf(place, '--cwd'),
    ],
    startEnv: noEnv,
    bare: grokBare,
    profile: grokProfile(host),
    profileHome: host.profileHome,
    exitKeys: EXIT_TWICE,
    reportsStatus: true,
    inputBox: GROK_INPUT_BOX,
    sandbox: 'none',
    telemetry: grokTarget,
    usage: grokTelemetry,
  });
