import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { LoginKind } from '@better-effect/zf-model';
import type { Exec, ExecOutput } from '@better-effect/zf-ports';
import type { HarnessFactory } from '@better-effect/zf-harness-contract';
import {
  anyLineProof,
  EXIT_TWICE,
  extraDirsOf,
  noEnv,
  outputOf,
  plainText,
  pluginOf,
  rootWordsOf,
} from '@better-effect/zf-harness-contract';
import { grokTarget, grokTelemetry } from './otel/index.ts';
import { GROK_BINARY } from './binary.ts';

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
    .find((line) => line !== '');
  if (first === GROK_SUBSCRIPTION_LINE) return 'subscription';
  return first !== undefined && KEY_LOGIN.test(first) ? 'api-key' : 'unknown';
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

function listed(exec: Exec): Op<ExecOutput | undefined> {
  return outputOf(exec, GROK_BINARY, ['models']);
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
    loginKind: () =>
      op('grok-login')(async (ctx) => {
        const output = await ctx.use(listed(host.exec));
        return output === undefined ? 'unknown' : grokLoginKind(output.stdout);
      }),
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
      ...rootWordsOf(place, '--cwd'),
      ...(place.textReply === true ? extraDirsOf(place) : []),
    ],
    startEnv: noEnv,
    exitKeys: EXIT_TWICE,
    reportsStatus: true,
    sandbox: 'none',
    telemetry: grokTarget,
    usage: grokTelemetry,
  });
