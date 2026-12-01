import path from 'node:path';
import type { ModuleDoc } from './render-export-migration.ts';
import { OUT_DIR as EXPORT_PAGES_DIR } from './render-export-migration.ts';

/** One Effect export that leads to a better-effect export. */
export interface EffectRef {
  /** `Effect.runSync`; for a package other than `effect`, `ai/Chat.send`. */
  readonly label: string;
  /** Repository-relative link target: the migration page of the module, at the export's anchor. */
  readonly page: string;
  readonly disposition: string;
  /** True when the better-effect export is what the Effect export becomes; false when it only appears in the replacement. */
  readonly primary: boolean;
}

/** Better-effect package name, then export name, then the Effect exports that lead to it. */
export type Links = ReadonlyMap<string, ReadonlyMap<string, readonly EffectRef[]>>;

const OWN_PACKAGE = /@better-effect\/([a-z][a-z0-9-]*)/g;
const DEFAULT_PACKAGE = '@better-effect/core';
/** A name that is not a member (`a.map`) and not an object key (`{ timeout: 1 }`). */
const IDENTIFIER = /(?<![\w$.])[A-Za-z_$][\w$]*(?![\w$])(?!\s*:(?!:))/g;
/** Keywords and a binding that may stand before the call the replacement is about (`const x = await run(...)`). */
const LEADING_NOISE =
  /^(?:(?:const|let|var)\s+[\w$]+\s*=\s*)?(?:(?:await|return|new|yield\*?|export)\s+)*/;
const NAME_AT_START = /^[A-Za-z_$][\w$]*/;

/** Text inside backticks of a markdown cell; the odd parts of a split on backticks. */
export function codeSpans(cell: string): readonly string[] {
  return cell.split('`').filter((_, index) => index % 2 === 1);
}

/** Packages a replacement text names (`@better-effect/schedule`), or the default when it names none. */
export function packagesNamed(instead: string): readonly string[] {
  const named = [...instead.matchAll(OWN_PACKAGE)].map((m) => `@better-effect/${m[1] ?? ''}`);
  return named.length === 0 ? [DEFAULT_PACKAGE] : [...new Set(named)];
}

/** The name a replacement text is about: the first word of its first code span, after keywords such as `await`. */
export function leadingName(instead: string): string | undefined {
  const first = codeSpans(instead)[0]?.trim() ?? '';
  return NAME_AT_START.exec(first.replace(LEADING_NOISE, ''))?.[0];
}

/** Identifiers of the code spans, in order, without member names (`a.map`) and without a repeated name. */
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

/**
 * Maps every better-effect export to the Effect exports whose replacement text names it.
 * `exportsOf` is the export list of each better-effect package (spec and main); a name is linked
 * only when the package it is written for exports it, so words such as `use` or `now` (members of
 * the op context, not exports) are never linked.
 */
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
