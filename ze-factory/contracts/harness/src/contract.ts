import type { Op } from '@better-effect/kernel';
import type {
  StateError,
  DeniedVariables,
  Command,
  Environment,
  HarnessID,
  LoginKind,
} from '@better-effect/zf-model';
import { NO_DENIED } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';
import type { HarnessTelemetry, OtelSetup, OtelTarget, SetupError } from './otel/index.ts';
import type { InputBoxShape } from './input-box.ts';

export type PlaceKeyKind = 'clean' | 'key' | 'unreadable';
export type DialogWhen = 'start' | 'run' | 'any';
export type DialogPhase = 'start' | 'run';
export interface Dialog {
  readonly name: string;
  readonly patterns: readonly RegExp[];
  readonly when: DialogWhen;
  readonly step: string;
}
export interface DenyPrompt {
  readonly name: string;
  readonly patterns: readonly RegExp[];
  readonly allow: Readonly<RegExp>;
  readonly deny: Readonly<RegExp>;
  readonly footer: Readonly<RegExp>;
  readonly after: readonly string[];
}
export interface ModelProof {
  readonly line: Readonly<RegExp>;
  readonly prefixes: readonly string[];
}
export interface HarnessHost {
  readonly exec: Exec;
  readonly env: Environment;
  readonly userHome: string;
  readonly readText: (path: string) => Op<string | undefined, StateError>;
  readonly listedModels: (pattern: Readonly<RegExp>) => readonly string[];
  readonly profileHome?: string;
}
export interface HarnessPlace {
  readonly textReply?: boolean;
  readonly root: string;
  readonly writable: readonly string[];
  readonly readOnly?: readonly string[];
  readonly confine: boolean;
}
export type SandboxSupport = 'writes-confined' | 'none';
export interface HarnessStartInput {
  readonly model: string;
  readonly slot: string;
  readonly place: HarnessPlace;
}
export interface BareFound {
  readonly words: readonly string[];
  readonly counts: Readonly<Record<string, number>>;
  readonly failed: string | undefined;
}
export interface HarnessBare {
  readonly args: (input: HarnessStartInput) => readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly kept: string | undefined;
  readonly discover?: (input: HarnessStartInput) => Op<BareFound>;
}
export const NO_BARE: HarnessBare = Object.freeze({
  args: (): readonly string[] => [],
  env: Object.freeze({}),
  kept: undefined,
});
export type LoginPointer =
  | { readonly kind: 'variable'; readonly variable: string; readonly file: string }
  | { readonly kind: 'link'; readonly name: string; readonly file: string };
export interface ProfilePrepareInput {
  readonly setup: OtelSetup;
  readonly cwd: string;
}
export interface HarnessProfile {
  readonly variable: string;
  readonly pointer: LoginPointer;
  readonly bare: HarnessBare;
  readonly login: Command;
  readonly telemetryKept: (configText: string) => boolean;
  readonly prepare: (input: ProfilePrepareInput) => Op<string | undefined, SetupError>;
}
export interface HarnessPlugin {
  readonly id: HarnessID;
  readonly displayName: string;
  readonly install: {
    readonly binary: string;
    readonly docs: string;
    readonly installed: () => Op<string | undefined>;
  };
  readonly auth: {
    readonly loginKind: () => Op<LoginKind>;
    readonly loginFix: string;
    readonly keyVariables: readonly string[];
    readonly deniedVariables: DeniedVariables;
    readonly placeKeyFiles: (root: string) => readonly string[];
    readonly placeKeyKind: (text: string) => PlaceKeyKind;
  };
  readonly models: {
    readonly list: () => Op<readonly string[]>;
    readonly normalize: (model: string) => string;
    readonly proof: ModelProof | undefined;
  };
  readonly session: {
    readonly startCommand: (input: HarnessStartInput) => Command;
    readonly startEnv: (model: string, textReply?: boolean) => Readonly<Record<string, string>>;
    readonly dialogs: readonly Dialog[];
    readonly exitKeys: readonly (readonly string[])[];
    readonly denyPrompts: readonly DenyPrompt[];
    readonly reportsStatus: boolean;
    readonly sandbox: SandboxSupport;
    readonly startNotice: string | undefined;
    readonly bare: HarnessBare;
    readonly profile?: HarnessProfile;
    readonly profileHome?: string;
    readonly inputBox?: InputBoxShape;
  };
  readonly telemetry: OtelTarget;
  readonly usage: HarnessTelemetry;
}
export { NO_DENIED };
export type { DeniedVariables };
export type HarnessFactory = (host: HarnessHost) => HarnessPlugin;
export interface KeyVariableHit {
  readonly name: string;
  readonly harnesses: readonly HarnessID[];
}

export function freshOf(pattern: RegExp): RegExp {
  return new RegExp(pattern.source, pattern.flags.replaceAll(/[gy]/gu, ''));
}

export type UnusableReason = 'no-model-proof' | 'no-status-report' | 'no-token-report';

export function unusableReasons(plugin: HarnessPlugin): readonly UnusableReason[] {
  return [
    ...(plugin.models.proof === undefined ? (['no-model-proof'] as const) : []),
    ...(plugin.session.reportsStatus ? [] : (['no-status-report'] as const)),
    ...(plugin.usage.tokens === 'none' ? (['no-token-report'] as const) : []),
  ];
}

export function keyVariablesSet(
  plugins: readonly HarnessPlugin[],
  env: Environment,
): readonly KeyVariableHit[] {
  const hits = new Map<string, HarnessID[]>();
  for (const plugin of plugins) {
    for (const name of plugin.auth.keyVariables) {
      if ((env[name]?.trim() ?? '') !== '') {
        hits.set(name, [...(hits.get(name) ?? []), plugin.id]);
      }
    }
  }
  return [...hits.entries()]
    .toSorted(([left], [right]) => left.localeCompare(right))
    .map(([name, ids]) => ({ name, harnesses: ids }));
}

export function deniedOf(lists: readonly DeniedVariables[]): DeniedVariables {
  const names = [...new Set(lists.flatMap((list) => list.names))];
  const prefixes = [...new Set(lists.flatMap((list) => list.prefixes))];
  return names.length === 0 && prefixes.length === 0 ? NO_DENIED : { names, prefixes };
}
