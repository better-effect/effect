import { posix } from 'node:path';
import type { SourceCode } from '@oxlint/plugins';
import type { GeneratedModuleID } from '../mapping/entry-types.ts';

export type ImportExtensionStyle = '.ts' | '.js' | '';

export const DEFAULT_IMPORT_EXTENSION_STYLE: ImportExtensionStyle = '.js';

const RELATIVE_SPECIFIER: RegExp = Object.freeze(/^\.\.?\//);
const RELATIVE_SPECIFIER_IN_SOURCE: RegExp = Object.freeze(
  /(?:from\s*|import\s*\(?\s*|import\s+)(['"])\.\.?\//,
);

export function relativeModuleSpecifier(
  fromFile: string,
  module: GeneratedModuleID,
  style: ImportExtensionStyle,
): string {
  const fromDirectory = posix.dirname(fromFile.replaceAll('\\', '/'));
  const relative = posix.relative(fromDirectory, module);
  const withDot = RELATIVE_SPECIFIER.test(relative) ? relative : `./${relative}`;
  return `${withDot.slice(0, withDot.length - posix.extname(withDot).length)}${style}`;
}

function styleOfSpecifier(specifier: string): ImportExtensionStyle {
  const extension = posix.extname(specifier);
  if (extension === '.ts' || extension === '.js') return extension;
  return '';
}

export function importExtensionStyle(sourceCode: SourceCode): ImportExtensionStyle {
  const specifiers = /(?:from\s*|import\s*\(?\s*|import\s+)(['"])(\.\.?\/[^'"]*)\1/g;
  const counts: Record<ImportExtensionStyle, number> = { '.ts': 0, '.js': 0, '': 0 };
  for (const match of sourceCode.text.matchAll(specifiers)) {
    const specifier = match[2];
    if (specifier !== undefined) counts[styleOfSpecifier(specifier)] += 1;
  }
  const total = counts['.ts'] + counts['.js'] + counts[''];
  for (const style of ['.ts', '.js', ''] as const) {
    if (counts[style] * 2 > total) return style;
  }
  return DEFAULT_IMPORT_EXTENSION_STYLE;
}

export const GENERATED_IMPORT_FALLBACK_STYLE: ImportExtensionStyle = '.ts';

export function generatedImportStyle(sourceCode: SourceCode): ImportExtensionStyle {
  return RELATIVE_SPECIFIER_IN_SOURCE.test(sourceCode.text)
    ? importExtensionStyle(sourceCode)
    : GENERATED_IMPORT_FALLBACK_STYLE;
}

const DRIVE_PATH: RegExp = Object.freeze(/^[A-Za-z]:\//);
const DRIVE_PREFIX_LENGTH = 2;

function collapsed(file: string): string {
  return DRIVE_PATH.test(file)
    ? file.slice(0, DRIVE_PREFIX_LENGTH) + posix.normalize(file.slice(DRIVE_PREFIX_LENGTH))
    : file;
}

function withDriveSpellingOf(root: string, file: string): string {
  if (!DRIVE_PATH.test(root) || !DRIVE_PATH.test(file)) return file;
  const rootDrive = root.slice(0, DRIVE_PREFIX_LENGTH);
  const fileDrive = file.slice(0, DRIVE_PREFIX_LENGTH);
  return rootDrive.toLowerCase() === fileDrive.toLowerCase()
    ? `${rootDrive}${file.slice(DRIVE_PREFIX_LENGTH)}`
    : file;
}

export function projectRelativePath(filename: string, cwd: string): string {
  const file = filename.replaceAll('\\', '/');
  const absoluteRoot = collapsed(cwd.replaceAll('\\', '/'));
  const root = absoluteRoot.replace(/\/$/, '');
  const inside = collapsed(file);
  const rooted = posix.isAbsolute(file) || DRIVE_PATH.test(file);
  const compared = withDriveSpellingOf(absoluteRoot, inside);
  return rooted && root !== '' && compared.startsWith(`${root}/`)
    ? inside.slice(root.length + 1)
    : file;
}

export const SOURCE_ROOT = 'src';

export function sourceRelativePath(filename: string, cwd: string): string {
  const path = projectRelativePath(filename, cwd);
  return path.includes('/') ? path : `${SOURCE_ROOT}/${path}`;
}
