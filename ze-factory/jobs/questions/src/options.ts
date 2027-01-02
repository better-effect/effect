import { isRecord, isString } from '@better-effect/kernel/guards';
import type { JSONValue } from '@better-effect/zf-model';
export const KINDS = Object.freeze([
  'open-question',
  'no-question',
  'quorum',
  'enforcement',
  'cause',
] as const);
export type ModelItemKind = (typeof KINDS)[number];
export type Pages = Readonly<Partial<Record<ModelItemKind, string>>>;
function isPage(path: unknown): path is string {
  return (
    isString(path) &&
    /^[\w./-]+\.md$/u.test(path) &&
    path.split('/').every((word) => word !== '' && word !== '.' && word !== '..')
  );
}
export function optionProblems(value: JSONValue): readonly string[] {
  if (!isRecord(value)) return ['value'];
  const problems = Object.keys(value).filter((k) => k !== 'pages');
  const pages = value['pages'];
  if (pages === undefined) return problems;
  if (!isRecord(pages)) return [...problems, 'pages'];
  for (const [kind, path] of Object.entries(pages)) {
    if (!KINDS.some((k) => k === kind) || !isPage(path)) problems.push(`pages.${kind}`);
  }
  return problems;
}
export function pagesOf(value: JSONValue | undefined): Pages {
  const pages = isRecord(value) ? value['pages'] : undefined;
  if (!isRecord(pages)) return {};
  return Object.fromEntries(
    KINDS.flatMap((kind) => (isPage(pages[kind]) ? [[kind, pages[kind]]] : [])),
  );
}
