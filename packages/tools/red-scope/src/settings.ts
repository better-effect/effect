import { settleSync } from '@better-effect/kernel';
import { isRecord, isString } from '@better-effect/kernel/guards';
import { readJsonFile } from '@better-effect/tools-io';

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

type Fields = Readonly<Record<string, unknown>>;

type Patterns = Pick<
  RedScopeSettings,
  'frozenPatterns' | 'neverFrozen' | 'sourceFiles' | 'toolScripts'
>;

type Texts = Pick<RedScopeSettings, 'runnerConfig' | 'ownerPassLine' | 'stubGuide' | 'hint'>;

function patternOf(source: unknown, flags: string): Readonly<RegExp> | undefined {
  if (!isString(source)) return undefined;
  const built = settleSync(() => new RegExp(source, flags));
  return built.kind === 'ok' ? Object.freeze(built.value) : undefined;
}

function patternListOf(value: unknown): readonly Readonly<RegExp>[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const patterns = value.map((item: unknown) => patternOf(item, ''));
  return patterns.every((pattern): pattern is Readonly<RegExp> => pattern !== undefined)
    ? Object.freeze(patterns)
    : undefined;
}

function patternsOf(fields: Fields): Patterns | undefined {
  const frozenPatterns = patternListOf(fields['frozenPatterns']);
  const neverFrozen = patternOf(fields['neverFrozen'], 'u');
  const sourceFiles = patternOf(fields['sourceFiles'], 'u');
  const toolScripts = patternOf(fields['toolScripts'], 'u');
  if (frozenPatterns === undefined || neverFrozen === undefined) return undefined;
  if (sourceFiles === undefined || toolScripts === undefined) return undefined;
  return { frozenPatterns, neverFrozen, sourceFiles, toolScripts };
}

function textsOf(fields: Fields): Texts | undefined {
  const { runnerConfig, ownerPassLine, stubGuide, hint } = fields;
  if (!isString(runnerConfig) || !isString(ownerPassLine)) return undefined;
  if (!isString(stubGuide) || !isString(hint)) return undefined;
  return { runnerConfig, ownerPassLine, stubGuide, hint };
}

export function redScopeSettingsOf(file: string): RedScopeSettings | undefined {
  const read = readJsonFile(file);
  if (read.kind !== 'ok' || !isRecord(read.value)) return undefined;
  const patterns = patternsOf(read.value);
  const texts = textsOf(read.value);
  return patterns === undefined || texts === undefined ? undefined : { ...patterns, ...texts };
}
