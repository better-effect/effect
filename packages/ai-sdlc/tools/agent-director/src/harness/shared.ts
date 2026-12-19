import { orElse } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { HarnessKind, LoginKind } from '../model.ts';
import type { Exec, ExecOutput, HarnessPort } from '../ports.ts';

export const HARNESS_COMMAND_LIMIT_MS = 25_000;
export const ESCAPE_CODE = 27;
export const VERSION_PATTERN: Readonly<RegExp> = Object.freeze(/\d+\.\d+\.\d+/u);

export function versionOf(text: string): string | undefined {
  return VERSION_PATTERN.exec(text)?.[0];
}

export function plainText(text: string): string {
  const escape = String.fromCodePoint(ESCAPE_CODE);
  return text.replaceAll(new RegExp(`${escape}\\[[0-9;?]*[A-Za-z]`, 'gu'), '').replaceAll('\r', '');
}

export function outputOf(
  exec: Exec,
  command: string,
  args: readonly string[],
): Op<ExecOutput | undefined> {
  return orElse(exec({ command, args, timeout: HARNESS_COMMAND_LIMIT_MS }), () =>
    op('harness-output-lost')(async () => Promise.resolve(undefined)),
  );
}

export function installedVersion(exec: Exec, command: string): Op<string | undefined> {
  return op('harness-installed')(async (ctx) => {
    const output = await ctx.use(outputOf(exec, command, ['--version']));
    return output?.code === 0 ? versionOf(plainText(output.stdout)) : undefined;
  });
}

export interface HarnessSeed {
  readonly kind: HarnessKind;
  readonly exec: Exec;
  readonly docs: string;
  readonly keyVariables: readonly string[];
  readonly clearCommand: string;
  readonly exitKeys: readonly (readonly string[])[];
  readonly loginKind: () => Op<LoginKind>;
  readonly models: () => Op<readonly string[]>;
  readonly startArgs: (model: string, slot: string) => readonly string[];
  readonly startEnv: (model: string) => Readonly<Record<string, string>>;
  readonly verifiedWithHerdr?: boolean;
  readonly herdrIntegration?: boolean;
  readonly modelProof?: Readonly<RegExp>;
}

export const ANY_LINE: Readonly<RegExp> = Object.freeze(/\S/u);

export function portOf(seed: HarnessSeed): HarnessPort {
  return {
    kind: seed.kind,
    command: seed.kind,
    docs: seed.docs,
    keyVariables: seed.keyVariables,
    clearCommand: seed.clearCommand,
    exitKeys: seed.exitKeys,
    verifiedWithHerdr: seed.verifiedWithHerdr ?? false,
    herdrIntegration: seed.herdrIntegration ?? true,
    modelProof: seed.modelProof,
    installed: () => installedVersion(seed.exec, seed.kind),
    loginKind: seed.loginKind,
    models: seed.models,
    startArgs: seed.startArgs,
    startEnv: seed.startEnv,
  };
}

const INTERRUPT: readonly string[] = Object.freeze(['ctrl+c']);
export const EXIT_TWICE: readonly (readonly string[])[] = Object.freeze([INTERRUPT, INTERRUPT]);
export const EXIT_ONCE: readonly (readonly string[])[] = Object.freeze([INTERRUPT]);

export function noEnv(): Readonly<Record<string, string>> {
  return {};
}
