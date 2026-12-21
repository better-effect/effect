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
import type { HarnessTelemetry, OtelTarget } from './otel/index.ts';

export type DialogWhen = 'start' | 'run' | 'any';
export type DialogPhase = 'start' | 'run';
export interface Dialog {
  readonly name: string;
  readonly patterns: readonly RegExp[];
  readonly keys: readonly string[];
  readonly when: DialogWhen;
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
}
export interface HarnessPlace {
  readonly root: string;
  readonly writable: readonly string[];
}
export type SandboxSupport = 'writes-confined' | 'none';
export interface HarnessStartInput {
  readonly model: string;
  readonly slot: string;
  readonly place?: HarnessPlace | undefined;
}
export type ClearVerdict = 'cleared' | 'not-cleared' | 'unknown';
export interface ClearScreen {
  readonly screen: string;
  readonly marker: string;
}
export type ClearProof = (input: ClearScreen) => ClearVerdict;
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
  };
  readonly models: {
    readonly list: () => Op<readonly string[]>;
    readonly normalize: (model: string) => string;
    readonly proof: ModelProof | undefined;
  };
  readonly session: {
    readonly startCommand: (input: HarnessStartInput) => Command;
    readonly startEnv: (model: string) => Readonly<Record<string, string>>;
    readonly dialogs: readonly Dialog[];
    readonly exitKeys: readonly (readonly string[])[];
    readonly reportsStatus: boolean;
    readonly sandbox: SandboxSupport;
    readonly startNotice: string | undefined;
  };
  readonly clear: {
    readonly command: string;
    readonly proof: ClearProof;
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

export const FORBIDDEN_WORDS: readonly RegExp[] = Object.freeze([
  /\ballow\b/iu,
  /\bapprove\b/iu,
  /run this command/iu,
]);

export function freshOf(pattern: RegExp): RegExp {
  return new RegExp(pattern.source, pattern.flags.replaceAll(/[gy]/gu, ''));
}

export function isSafeDialog(dialog: Dialog): boolean {
  const sources = [dialog.name, ...dialog.patterns.map((pattern) => pattern.source)];
  return !sources.some((text) => FORBIDDEN_WORDS.some((word) => freshOf(word).test(text)));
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
