import { settleSync } from '@better-effect/kernel';
import { isArray, isNonNegativeSafeInteger, isRecord } from '@better-effect/kernel/guards';

export interface ToolConfig {
  readonly file: string;
  readonly key: string;
}

export interface GeneratedPathsSettings {
  readonly attributesFile: string;
  readonly formatterConfig: string;
  readonly toolConfigs: readonly ToolConfig[];
  readonly manifest: string;
  readonly workspaceConfig: string;
  readonly projects: readonly string[];
  readonly projectFolders: readonly string[];
  readonly ciFiles: readonly string[];
  readonly writeCommand: string;
}

const LARGEST_LENGTH = 0xffff_ffff;

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' && !value.includes('\0')
    ? value
    : undefined;
}

function readList<A>(
  value: unknown,
  read: (item: unknown) => A | undefined,
): readonly A[] | undefined {
  if (!isArray(value)) return undefined;
  const length: unknown = value.length;
  if (!isNonNegativeSafeInteger(length) || length > LARGEST_LENGTH) return undefined;
  const items: A[] = [];
  for (let index = 0; index < length; index += 1) {
    const item = Object.hasOwn(value, index) ? read(value[index]) : undefined;
    if (item === undefined) return undefined;
    items.push(item);
  }
  return items;
}

function tool(value: unknown): ToolConfig | undefined {
  if (!isRecord(value)) return undefined;
  const file = text(value['file']);
  const key = text(value['key']);
  return file !== undefined && key !== undefined ? { file, key } : undefined;
}

function capture(value: Readonly<Record<string, unknown>>): GeneratedPathsSettings | undefined {
  const attributesFile = text(value['attributesFile']);
  const formatterConfig = text(value['formatterConfig']);
  const manifest = text(value['manifest']);
  const workspaceConfig = text(value['workspaceConfig']);
  const writeCommand = text(value['writeCommand']);
  const projects = readList(value['projects'], text);
  const projectFolders = readList(value['projectFolders'], text);
  const ciFiles = readList(value['ciFiles'], text);
  const toolConfigs = readList(value['toolConfigs'], tool);
  if (
    attributesFile === undefined ||
    formatterConfig === undefined ||
    manifest === undefined ||
    workspaceConfig === undefined ||
    writeCommand === undefined ||
    projects === undefined ||
    projectFolders === undefined ||
    ciFiles === undefined ||
    toolConfigs === undefined
  ) {
    return undefined;
  }
  return {
    attributesFile,
    formatterConfig,
    manifest,
    workspaceConfig,
    writeCommand,
    projects,
    projectFolders,
    ciFiles,
    toolConfigs,
  };
}

export function settingsOf(value: unknown): GeneratedPathsSettings | undefined {
  const result = settleSync(() => (isRecord(value) ? capture(value) : undefined));
  return result.kind === 'ok' ? result.value : undefined;
}

export function argumentsOf(value: unknown): readonly string[] | undefined {
  const result = settleSync(() => readList(value, text));
  return result.kind === 'ok' ? result.value : undefined;
}
