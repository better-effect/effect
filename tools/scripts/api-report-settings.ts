import path from 'node:path';

export const API_REPORT_FOLDER = 'etc';
export const API_REPORT_TEMP_FOLDER = 'out-tsc/api-report';
export const API_REPORT_SUFFIX = '.api.md';
export const CHECK_TARGET = 'api-report';
export const WRITE_TARGET = 'api-report-write';
export const SCRIPT_PATH = 'tools/scripts/api-report.ts';
export const SOURCE_CONDITION = '--conditions=@better-effect/source';
export const WRITE_FLAG = '--write';
export const MANIFEST_FILE = 'package.json';
export const MODULES_FOLDER = 'node_modules';

export type JsonRecord = Readonly<Record<string, unknown>>;

export function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function field(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

export function posix(...segments: readonly string[]): string {
  return segments.join('/');
}

export function unscopedName(packageName: string): string {
  return packageName.replace(/^@[^/]+\//, '');
}

export function reportPathOf(folder: string, packageName: string): string {
  const file = `${unscopedName(packageName)}${API_REPORT_SUFFIX}`;
  return posix('packages', folder, API_REPORT_FOLDER, file);
}

export function projectRootOf(root: string, folder: string): string {
  return path.join(root, 'packages', folder);
}
