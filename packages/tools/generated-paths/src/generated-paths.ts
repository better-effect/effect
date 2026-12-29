import { notImplemented } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import type { GeneratedPathsSettings } from './settings.ts';

export type { GeneratedPathsSettings } from './settings.ts';
export const IGNORE_KEY = 'ignorePatterns';
export const GENERATOR_FORMS =
  'nx:<target>, script:<path of package.json>:<script>, tool:pnpm, tool:rstest, tool:nx';
export const GATE_FORMS =
  'spec:<path>, ci:<fragment of ci.yml or its setup action>, check:<target>';
export const EXIT_CLEAN = 0;
export const EXIT_FINDINGS = 1;
export const EXIT_INPUT = 2;
export const WRITE_FLAG = '--write';
export const CONFIG_FLAG = '--config';
export const USAGE = 'usage: generated-paths --config <file> [--write]';
export type SettingsRead = OpResult<GeneratedPathsSettings, string>;

export type Inspection =
  | { readonly kind: 'input'; readonly message: string }
  | { readonly kind: 'findings'; readonly findings: readonly string[] };

export const readSettings: (root: string, file: string) => Promise<SettingsRead> = notImplemented;
export const inspectGeneratedPaths: (
  root: string,
  input: GeneratedPathsSettings,
) => Promise<Inspection> = notImplemented;
export const checkGeneratedPaths: (
  root: string,
  input: GeneratedPathsSettings,
) => Promise<readonly string[]> = notImplemented;
export const writeOxfmtBlock: (
  root: string,
  input: GeneratedPathsSettings,
) => Promise<string | undefined> = notImplemented;
export const main: (args: readonly string[], cwd: string) => Promise<number> = notImplemented;
