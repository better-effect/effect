import { packageSpecifier } from '../import-style.ts';
import type { ImportStyle } from '../types.ts';

export interface PackageImport {
  readonly from: 'core' | 'wire';
  readonly values?: readonly string[];
  readonly types?: readonly string[];
}

export const KIT_PACKAGE = '@better-effect/kit';

function line(kind: 'import' | 'import type', names: readonly string[], source: string): string {
  return `${kind} { ${[...names].toSorted().join(', ')} } from '${source}';`;
}

export function importLines(style: ImportStyle, imports: readonly PackageImport[]): string[] {
  const out: string[] = [];
  for (const entry of imports) {
    const source = packageSpecifier(entry.from, style);
    if (entry.values !== undefined && entry.values.length > 0)
      out.push(line('import', entry.values, source));
    if (entry.types !== undefined && entry.types.length > 0)
      out.push(line('import type', entry.types, source));
  }
  return out;
}
