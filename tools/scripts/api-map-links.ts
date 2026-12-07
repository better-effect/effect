import path from 'node:path';
import type { ModuleDoc } from './render-export-migration.ts';
import { OUT_DIR as EXPORT_PAGES_DIR } from './render-export-migration.ts';

export interface EffectRef {
  readonly label: string;
  readonly page: string;
  readonly disposition: string;
  readonly primary: boolean;
}

export type Links = ReadonlyMap<string, ReadonlyMap<string, readonly EffectRef[]>>;

const OWN_PACKAGE = /@better-effect\/([a-z][a-z0-9-]*)/g;
const DEFAULT_PACKAGE = '@better-effect/core';
const IDENTIFIER = /(?<![\w$.])[A-Za-z_$][\w$]*(?![\w$])(?!\s*:(?!:))/g;
const LEADING_NOISE =
  /^(?:(?:const|let|var)\s+[\w$]+\s*=\s*)?(?:(?:await|return|new|yield\*?|export)\s+)*/;
const NAME_AT_START = /^[A-Za-z_$][\w$]*/;

export function codeSpans(cell: string): readonly string[] {
  return cell.split('`').filter((_, index) => index % 2 === 1);
}

export function packagesNamed(instead: string): readonly string[] {
  const named = [...instead.matchAll(OWN_PACKAGE)].map((m) => `@better-effect/${m[1] ?? ''}`);
  return named.length === 0 ? [DEFAULT_PACKAGE] : [...new Set(named)];
}

export function leadingName(instead: string): string | undefined {
  const first = codeSpans(instead)[0]?.trim() ?? '';
  return NAME_AT_START.exec(first.replace(LEADING_NOISE, ''))?.[0];
}

export function identifiersIn(instead: string): readonly string[] {
  return [
    ...new Set(
      codeSpans(instead).flatMap((span) => [...span.matchAll(IDENTIFIER)].map((m) => m[0])),
    ),
  ];
}

const stem = (id: string): string => path.posix.basename(id);
const packageOf = (id: string): string => id.split('/')[0] ?? id;

function refOf(doc: ModuleDoc, name: string, disposition: string, primary: boolean): EffectRef {
  const base = `${stem(doc.id)}.${name}`;
  return {
    label: packageOf(doc.id) === 'effect' ? base : `${doc.id.replace(/\/[^/]*$/, '')}/${base}`,
    page: `${EXPORT_PAGES_DIR}/${doc.id}.md#${name}`,
    disposition,
    primary,
  };
}

export function buildLinks(
  docs: readonly ModuleDoc[],
  exportsOf: ReadonlyMap<string, ReadonlySet<string>>,
): Links {
  const out = new Map<string, Map<string, EffectRef[]>>();
  const add = (pkg: string, name: string, ref: EffectRef): void => {
    const byName = out.get(pkg) ?? new Map<string, EffectRef[]>();
    byName.set(name, [...(byName.get(name) ?? []), ref]);
    out.set(pkg, byName);
  };
  const rows = docs.flatMap((doc) => doc.rows.map((row) => ({ doc, row })));
  for (const { doc, row } of rows) {
    const names = identifiersIn(row.instead);
    const leading = leadingName(row.instead);
    for (const pkg of packagesNamed(row.instead)) {
      const known = exportsOf.get(pkg);
      for (const name of names.filter((n) => known?.has(n) === true)) {
        add(pkg, name, refOf(doc, row.name, row.disposition, name === leading));
      }
    }
  }
  return out;
}
