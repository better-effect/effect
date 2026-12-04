import { posix } from 'node:path';
import type { SourceCode } from '@oxlint/plugins';
import type { GeneratedModuleId } from '../mapping.ts';

/** Extension style of relative import specifiers. */
export type ImportExtensionStyle = '.ts' | '.js' | '';

/** Style used when a file gives no majority. */
export const DEFAULT_IMPORT_EXTENSION_STYLE: ImportExtensionStyle = '.js';

const RELATIVE_SPECIFIER = /^\.\.?\//;
const RELATIVE_SPECIFIER_IN_SOURCE = /(?:from\s*|import\s*\(?\s*|import\s+)(['"])\.\.?\//;
const SPECIFIER_IN_SOURCE = /(?:from\s*|import\s*\(?\s*|import\s+)(['"])(\.\.?\/[^'"]*)\1/g;

/** Relative import specifier from a project-relative file to a generated module, in the given extension style. */
export function relativeModuleSpecifier(
  fromFile: string,
  module: GeneratedModuleId,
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

/** Majority extension style of the file's existing relative imports; `.js` when there are none or on a tie. */
export function importExtensionStyle(sourceCode: SourceCode): ImportExtensionStyle {
  const counts: Record<ImportExtensionStyle, number> = { '.ts': 0, '.js': 0, '': 0 };
  for (const match of sourceCode.text.matchAll(SPECIFIER_IN_SOURCE)) {
    const specifier = match[2];
    if (specifier !== undefined) counts[styleOfSpecifier(specifier)] += 1;
  }
  const total = counts['.ts'] + counts['.js'] + counts[''];
  for (const style of ['.ts', '.js', ''] as const) {
    if (counts[style] * 2 > total) return style;
  }
  return DEFAULT_IMPORT_EXTENSION_STYLE;
}

/** Extension style of generated-module imports when a file's own relative imports give no evidence. */
export const GENERATED_IMPORT_FALLBACK_STYLE: ImportExtensionStyle = '.ts';

/**
 * Style for an import of a generated module: the file's majority style when it has relative imports,
 * otherwise `GENERATED_IMPORT_FALLBACK_STYLE` (the repository convention of explicit `.ts` specifiers).
 */
export function generatedImportStyle(sourceCode: SourceCode): ImportExtensionStyle {
  return RELATIVE_SPECIFIER_IN_SOURCE.test(sourceCode.text)
    ? importExtensionStyle(sourceCode)
    : GENERATED_IMPORT_FALLBACK_STYLE;
}

const DRIVE_PATH = /^[A-Za-z]:\//;
const DRIVE_PREFIX_LENGTH = 2;

function collapsed(file: string): string {
  return DRIVE_PATH.test(file)
    ? file.slice(0, DRIVE_PREFIX_LENGTH) + posix.normalize(file.slice(DRIVE_PREFIX_LENGTH))
    : file;
}

/** Path of `filename` relative to `cwd` (posix separators) when it lies below it, otherwise unchanged. */
export function projectRelativePath(filename: string, cwd: string): string {
  const file = filename.replaceAll('\\', '/');
  const root = collapsed(cwd.replaceAll('\\', '/')).replace(/\/$/, '');
  const inside = collapsed(file);
  const rooted = posix.isAbsolute(file) || DRIVE_PATH.test(file);
  return rooted && root !== '' && inside.startsWith(`${root}/`)
    ? inside.slice(root.length + 1)
    : file;
}

/** Directory that holds the source files and the generated `src/migrated/*` helpers. */
export const SOURCE_ROOT = 'src';

/**
 * Project-relative path of a file for importing a `src/migrated/*` helper. A bare file name (no directory: stdin,
 * `<input>`, or a name without a known location) is taken to live in `src/`, the layout the migration targets.
 */
export function sourceRelativePath(filename: string, cwd: string): string {
  const path = projectRelativePath(filename, cwd);
  return path.includes('/') ? path : `${SOURCE_ROOT}/${path}`;
}
