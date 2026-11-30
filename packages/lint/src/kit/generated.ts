import { posix } from 'node:path';
import type { SourceCode } from '@oxlint/plugins';
import type { GeneratedModuleId } from '../mapping.ts';

/** Extension style of relative import specifiers. */
export type ImportExtensionStyle = '.ts' | '.js' | '';

/** Style used when a file gives no majority. */
export const DEFAULT_IMPORT_EXTENSION_STYLE: ImportExtensionStyle = '.js';

const RELATIVE_SPECIFIER = /^\.\.?\//;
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
