import { isImportDeclaration, isStringLiteral } from 'typescript';
import type { SourceFile } from 'typescript';
import type { ImportStyle } from './types.ts';

const PACKAGE_PREFIX = '@better-effect/';
const KIT_PREFIX = '@better-effect/kit/';

const STYLED_PACKAGES: ReadonlySet<string> = new Set(
  ['core', 'schedule', 'cache', 'wire', 'test', 'schema'].map((name) => `${PACKAGE_PREFIX}${name}`),
);

export function packageSpecifier(name: 'core' | 'wire', style: ImportStyle): string {
  return `${style === 'kit' ? KIT_PREFIX : PACKAGE_PREFIX}${name}`;
}

export function styleOfSource(file: SourceFile, configured: ImportStyle): ImportStyle {
  const sources = file.statements.flatMap((statement) =>
    isImportDeclaration(statement) && isStringLiteral(statement.moduleSpecifier)
      ? [statement.moduleSpecifier.text]
      : [],
  );
  const kit = sources.some((source) => source.startsWith(KIT_PREFIX));
  const packages = sources.some((source) => STYLED_PACKAGES.has(source));
  if (kit === packages) return configured;
  return kit ? 'kit' : 'packages';
}
