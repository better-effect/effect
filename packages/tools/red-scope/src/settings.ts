import { notImplemented } from '@better-effect/kernel';

export interface RedScopeSettings {
  readonly frozenPatterns: readonly Readonly<RegExp>[];
  readonly neverFrozen: Readonly<RegExp>;
  readonly sourceFiles: Readonly<RegExp>;
  readonly toolScripts: Readonly<RegExp>;
  readonly runnerConfig: string;
  readonly ownerPassLine: string;
  readonly stubGuide: string;
  readonly hint: string;
}

export const redScopeSettingsOf: (file: string) => RedScopeSettings | undefined = notImplemented;
