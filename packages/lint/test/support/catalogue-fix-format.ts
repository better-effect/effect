import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { CatalogueRow } from '../../src/catalogue/row-types.ts';

export type FixFormatReason =
  | 'empty-fix'
  | 'or'
  | 'no-code'
  | 'guide-not-last'
  | 'unknown-package'
  | 'unknown-export';

export interface FixFormatFinding {
  readonly rule: string;
  readonly messageId: string;
  readonly reason: FixFormatReason;
  readonly detail: string;
}

export type FormatRow = Pick<CatalogueRow, 'id' | 'messages'>;

export type ApiReports = ReadonlyMap<string, ReadonlySet<string>>;

interface Span {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

interface Mention {
  readonly packageName: string;
  readonly names: readonly string[];
}

export const CHOICE_WORDS = /\b(?:or|either|otherwise)\b/i;
export const CODE_SPAN = /`([^`]*)`/g;
export const GUIDE_LINK_SPAN = /^#\S*$/;
export const GUIDE_LINK_TAIL = /; see `#[^\s`]*`$/;
export const GUIDE_ADDRESS = /(?<=\bGuide: (?:https?:\/\/[^\s`]*Guide: )*)https?:\/\/[^\s`]*/g;
export const GUIDE_ADDRESS_TAIL =
  /(?<=\bGuide: (?:https?:\/\/[^\s`]*Guide: )*)(?=https?:\/\/(?:[^\s`/?#]*@)?[^\s`/?#:@][^\s`/?#@]*(?:[/?#]|$))https?:\/\/[^\s`]*[^\s`.,;:!?]$/;
export const PACKAGE_SPAN = /^@better-effect\/([a-z0-9-]+)$/;
export const IMPORT_SPAN = /^import\s*\{([^}]*)\}\s*from\s*['"]@better-effect\/([a-z0-9-]+)['"]/;
export const FROM_JOINER = ' from ';
export const PACKAGE_SCOPE = '@better-effect/';
export const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
export const CALL_NAME = /(?<![.\w$])([A-Za-z_$][\w$]*)\(/g;
export const NOT_CALLS: ReadonlySet<string> = new Set([
  'if',
  'for',
  'while',
  'switch',
  'catch',
  'function',
  'return',
  'typeof',
  'new',
  'await',
  'async',
  'void',
  'delete',
  'throw',
]);
export const DECLARATION =
  /^export\s+(?:declare\s+)?(?:abstract\s+)?(?:function|class|const|let|interface|type|enum|namespace)\s+([A-Za-z_$][\w$]*)/;
export const EXPORT_LIST = /^export\s+(?:type\s+)?\{([^}]*)\}/;
export const PACKAGES_DIRECTORY = path.resolve(import.meta.dirname, '..', '..', '..');
export const REPORT_DIRECTORY = 'etc';
export const REPORT_SUFFIX = '.api.md';

function spansOf(fix: string): readonly Span[] {
  return [...fix.matchAll(CODE_SPAN)].map((match) => ({
    text: match[1] ?? '',
    start: match.index,
    end: match.index + match[0].length,
  }));
}

function isGuideLink(span: Span): boolean {
  return GUIDE_LINK_SPAN.test(span.text);
}

function withoutCode(fix: string): string {
  return fix.replaceAll(CODE_SPAN, '`');
}

function offersChoice(fix: string): boolean {
  return CHOICE_WORDS.test(withoutCode(fix).replaceAll(GUIDE_ADDRESS, ' '));
}

function hasCode(spans: readonly Span[]): boolean {
  return spans.some((span) => !isGuideLink(span) && span.text.trim() !== '');
}

function guideFormOk(fix: string, spans: readonly Span[]): boolean {
  const prose = withoutCode(fix);
  const anchors = spans.filter(isGuideLink).length;
  const links = anchors + [...prose.matchAll(GUIDE_ADDRESS)].length;
  if (links !== 1) return links === 0;
  return anchors === 1 ? GUIDE_LINK_TAIL.test(fix) : GUIDE_ADDRESS_TAIL.test(prose);
}

function namesInSpan(text: string): readonly string[] {
  if (IDENTIFIER.test(text)) return [text];
  return [...text.matchAll(CALL_NAME)]
    .map((match) => match[1] ?? '')
    .filter((name) => !NOT_CALLS.has(name));
}

function namesInImport(list: string): readonly string[] {
  return list
    .split(',')
    .map((part) => (part.split(/\s+as\s+/)[0] ?? '').replace(/^type\s+/, '').trim())
    .filter((name) => name !== '');
}

function mentionAt(spans: readonly Span[], index: number, fix: string): Mention | undefined {
  const span = spans[index];
  if (span === undefined) return undefined;
  const imported = IMPORT_SPAN.exec(span.text);
  if (imported !== null) {
    return { packageName: imported[2] ?? '', names: namesInImport(imported[1] ?? '') };
  }
  const next = spans[index + 1];
  if (next === undefined || fix.slice(span.end, next.start) !== FROM_JOINER) return undefined;
  const target = PACKAGE_SPAN.exec(next.text);
  if (target === null) return undefined;
  return { packageName: target[1] ?? '', names: namesInSpan(span.text) };
}

function mentionsOf(fix: string, spans: readonly Span[]): readonly Mention[] {
  return spans.flatMap((_, index) => mentionAt(spans, index, fix) ?? []);
}

function exportFindings(
  mention: Mention,
  reports: ApiReports,
): readonly [FixFormatReason, string][] {
  const exported = reports.get(mention.packageName);
  if (exported === undefined)
    return [['unknown-package', `${PACKAGE_SCOPE}${mention.packageName}`]];
  return mention.names
    .filter((name) => !exported.has(name))
    .map((name): [FixFormatReason, string] => ['unknown-export', name]);
}

function reasonsOf(fix: string, reports: ApiReports): readonly [FixFormatReason, string][] {
  if (fix.trim() === '') return [['empty-fix', '']];
  const spans = spansOf(fix);
  const found: [FixFormatReason, string][] = [];
  if (offersChoice(fix)) found.push(['or', '']);
  if (!hasCode(spans)) found.push(['no-code', '']);
  if (!guideFormOk(fix, spans)) found.push(['guide-not-last', '']);
  for (const mention of mentionsOf(fix, spans)) found.push(...exportFindings(mention, reports));
  return found;
}

export function checkFixFormat(
  rows: readonly FormatRow[],
  reports: ApiReports,
): readonly FixFormatFinding[] {
  return rows.flatMap((row) =>
    Object.entries(row.messages).flatMap(([messageId, message]) =>
      reasonsOf(message.fix, reports).map(([reason, detail]) => ({
        rule: row.id,
        messageId,
        reason,
        detail,
      })),
    ),
  );
}

function exportedNames(line: string): readonly string[] {
  const declared = DECLARATION.exec(line);
  if (declared !== null) return [declared[1] ?? ''];
  const listed = EXPORT_LIST.exec(line);
  if (listed === null) return [];
  return (listed[1] ?? '')
    .split(',')
    .map((part) => (part.split(/\s+as\s+/).at(-1) ?? '').replace(/^type\s+/, '').trim())
    .filter((name) => name !== '');
}

export function exportsOf(report: string): ReadonlySet<string> {
  return new Set(report.split('\n').flatMap(exportedNames));
}

export function loadApiReports(): ApiReports {
  const reports = new Map<string, ReadonlySet<string>>();
  for (const entry of readdirSync(PACKAGES_DIRECTORY, { withFileTypes: true })) {
    const file = path.join(
      PACKAGES_DIRECTORY,
      entry.name,
      REPORT_DIRECTORY,
      `${entry.name}${REPORT_SUFFIX}`,
    );
    if (entry.isDirectory() && existsSync(file)) {
      reports.set(entry.name, exportsOf(readFileSync(file, 'utf8')));
    }
  }
  return reports;
}
