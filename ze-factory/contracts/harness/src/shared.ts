import { map, orElse } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { HarnessID, LoginKind, DeniedVariables } from '@better-effect/zf-model';
import type { Exec, ExecOutput } from '@better-effect/zf-ports';
import { CHECK_LIMIT_MS, NO_DENIED } from '@better-effect/zf-model';
import { NO_BARE } from './contract.ts';
import type {
  DenyPrompt,
  Dialog,
  HarnessBare,
  HarnessPlugin,
  HarnessProfile,
  HarnessStartInput,
  ModelProof,
  PlaceKeyKind,
  SandboxSupport,
} from './contract.ts';
import type { HarnessTelemetry, OtelTarget } from './otel/index.ts';
import type { InputBoxShape } from './input-box.ts';
import { inputBoxPart } from './input-box.ts';
import { loginFixOf, profilePart, startBareOf } from './profile.ts';

export const HARNESS_COMMAND_LIMIT_MS = CHECK_LIMIT_MS - 2000;
export const ESCAPE_CODE = 27;
export const VERSION_PATTERN: Readonly<RegExp> = Object.freeze(/\d+\.\d+\.\d+/u);

export function versionOf(text: string): string | undefined {
  return VERSION_PATTERN.exec(text)?.[0];
}

export function plainText(text: string): string {
  const escape = String.fromCodePoint(ESCAPE_CODE);
  return text.replaceAll(new RegExp(`${escape}\\[[0-9;?]*[A-Za-z]`, 'gu'), '').replaceAll('\r', '');
}

export const OUTPUT_TRIES = 3;
export const OUTPUT_WAIT_MS = 300;

type Once =
  | { readonly kind: 'answer'; readonly output: ExecOutput }
  | { readonly kind: 'lost'; readonly again: boolean };

function onceOf(exec: Exec, command: string, args: readonly string[]): Op<Once> {
  const asked = map(exec({ command, args, timeout: HARNESS_COMMAND_LIMIT_MS }), (output): Once => ({
    kind: 'answer',
    output,
  }));
  return orElse(asked, (error) =>
    op('harness-output-lost')(async (): Promise<Once> =>
      Promise.resolve({ kind: 'lost', again: error.reason === 'failed' }),
    ),
  );
}

export function outputOf(
  exec: Exec,
  command: string,
  args: readonly string[],
): Op<ExecOutput | undefined> {
  return op('harness-output')(async (ctx) => {
    for (let attempt = 1; attempt <= OUTPUT_TRIES; attempt += 1) {
      const once = await ctx.use(onceOf(exec, command, args));
      if (once.kind === 'answer') return once.output;
      if (!once.again) return undefined;
      if (attempt < OUTPUT_TRIES) await ctx.sleep(OUTPUT_WAIT_MS * 2 ** (attempt - 1));
    }
    return undefined;
  });
}

export function installedVersion(exec: Exec, command: string): Op<string | undefined> {
  return op('harness-installed')(async (ctx) => {
    const output = await ctx.use(outputOf(exec, command, ['--version']));
    return output?.code === 0 ? versionOf(plainText(output.stdout)) : undefined;
  });
}

export interface PluginSeed {
  readonly id: HarnessID;
  readonly binary: string;
  readonly displayName: string;
  readonly exec: Exec;
  readonly docs: string;
  readonly loginFix: string;
  readonly keyVariables: readonly string[];
  readonly deniedVariables?: DeniedVariables;
  readonly placeKeyFiles?: (root: string) => readonly string[];
  readonly placeKeyKind?: (text: string) => PlaceKeyKind;
  readonly loginKind: () => Op<LoginKind>;
  readonly modelList: () => Op<readonly string[]>;
  readonly normalize?: (model: string) => string;
  readonly proof?: ModelProof;
  readonly startArgs: (input: HarnessStartInput) => readonly string[];
  readonly startEnv: (model: string, textReply?: boolean) => Readonly<Record<string, string>>;
  readonly dialogs?: readonly Dialog[];
  readonly denyPrompts?: readonly DenyPrompt[];
  readonly exitKeys: readonly (readonly string[])[];
  readonly reportsStatus?: boolean;
  readonly sandbox: SandboxSupport;
  readonly startNotice?: string;
  readonly bare?: HarnessBare;
  readonly profile?: HarnessProfile;
  readonly profileHome?: string | undefined;
  readonly inputBox?: InputBoxShape;
  readonly telemetry: OtelTarget;
  readonly usage: HarnessTelemetry;
}

export const ANY_LINE: Readonly<RegExp> = Object.freeze(/\S/u);

export function anyLineProof(prefixes: readonly string[] = []): ModelProof {
  return Object.freeze({ line: ANY_LINE, prefixes: Object.freeze([...prefixes]) });
}

function identity(model: string): string {
  return model;
}

export function pluginOf(seed: PluginSeed): HarnessPlugin {
  const profile = profilePart(seed);
  const bare = startBareOf(profile, seed.bare ?? NO_BARE);
  return {
    id: seed.id,
    displayName: seed.displayName,
    install: {
      binary: seed.binary,
      docs: seed.docs,
      installed: () => installedVersion(seed.exec, seed.binary),
    },
    auth: {
      loginKind: seed.loginKind,
      loginFix: loginFixOf(profile, seed),
      keyVariables: seed.keyVariables,
      deniedVariables: seed.deniedVariables ?? NO_DENIED,
      placeKeyFiles: seed.placeKeyFiles ?? noFiles,
      placeKeyKind: seed.placeKeyKind ?? cleanKind,
    },
    models: { list: seed.modelList, normalize: seed.normalize ?? identity, proof: seed.proof },
    session: {
      startCommand: (input) => [seed.binary, ...seed.startArgs(input), ...bare.args(input)],
      startEnv: (model, textReply) => ({ ...seed.startEnv(model, textReply), ...bare.env }),
      dialogs: seed.dialogs ?? [],
      denyPrompts: seed.denyPrompts ?? [],
      exitKeys: seed.exitKeys,
      reportsStatus: seed.reportsStatus ?? false,
      sandbox: seed.sandbox,
      startNotice: seed.startNotice ?? bare.kept,
      bare,
      ...profile,
      ...inputBoxPart(seed.inputBox),
    },
    telemetry: seed.telemetry,
    usage: seed.usage,
  };
}

const INTERRUPT: readonly string[] = Object.freeze(['ctrl+c']);
const INTERRUPT_TWICE: readonly string[] = Object.freeze(['ctrl+c', 'ctrl+c']);
export const EXIT_TWICE: readonly (readonly string[])[] = Object.freeze([INTERRUPT_TWICE]);
export const EXIT_ONCE: readonly (readonly string[])[] = Object.freeze([INTERRUPT]);

function noFiles(): readonly string[] {
  return [];
}

function cleanKind(): PlaceKeyKind {
  return 'clean';
}

export function noEnv(): Readonly<Record<string, string>> {
  return {};
}
