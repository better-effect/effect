import type { SourceCode } from '@oxlint/plugins';
import type { GeneratedModuleId } from '../mapping.ts';

/** Extension style of relative import specifiers. */
export type ImportExtensionStyle = '.ts' | '.js' | '';

/** Relative import specifier from a project-relative file to a generated module, in the given extension style. */
export function relativeModuleSpecifier(
  fromFile: string,
  module: GeneratedModuleId,
  style: ImportExtensionStyle,
): string {
  throw new Error(`not implemented: relativeModuleSpecifier(${fromFile}, ${module}, ${style})`);
}

/** Majority extension style of the file's existing relative imports; `.js` when there are none or on a tie. */
export function importExtensionStyle(sourceCode: SourceCode): ImportExtensionStyle {
  throw new Error(`not implemented: importExtensionStyle(${sourceCode.text.slice(0, 0)})`);
}
