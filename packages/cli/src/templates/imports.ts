import type { ImportStyle } from '../types.ts';

/** Names a template takes from one better-effect package. */
export interface PackageImport {
  readonly from: 'core' | 'wire';
  readonly values?: readonly string[];
  readonly types?: readonly string[];
}

/** The package that serves every name in the `kit` import style. */
export const KIT_PACKAGE = '@better-effect/kit';

function line(kind: 'import' | 'import type', names: readonly string[], source: string): string {
  return `${kind} { ${[...names].sort().join(', ')} } from '${source}';`;
}

/** Import statements of a template: one per package, or one pair (values, types) from the kit package. */
export function importLines(style: ImportStyle, imports: readonly PackageImport[]): string[] {
  const out: string[] = [];
  if (style === 'kit') {
    const values = imports.flatMap((entry) => entry.values ?? []);
    const types = imports.flatMap((entry) => entry.types ?? []);
    if (values.length > 0) out.push(line('import', values, KIT_PACKAGE));
    if (types.length > 0) out.push(line('import type', types, KIT_PACKAGE));
    return out;
  }
  for (const entry of imports) {
    const source = `@better-effect/${entry.from}`;
    if (entry.values !== undefined && entry.values.length > 0)
      out.push(line('import', entry.values, source));
    if (entry.types !== undefined && entry.types.length > 0)
      out.push(line('import type', entry.types, source));
  }
  return out;
}
