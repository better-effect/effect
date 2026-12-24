import type { Context, Diagnostic, Fix, FixFn, Rule, SourceCode } from '@oxlint/plugins';
import { asRecord, isNode, isRecord, rangeOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { commentsIn } from './replacement-comments.ts';
import type { ReadComments } from './replacement-comments.ts';
import { writesShadowedName } from './shadowed-names.ts';

export const MIGRATION_RULE_PREFIX = 'migrate-';

const SENSITIVE_DIRECTIVE = Object.freeze(
  /^[\s*/]*(?:(?:eslint|oxlint|rslint)-(?:disable|enable)|@ts-expect-error|@ts-ignore)/u,
);
const SAME_LINE_DIRECTIVE = Object.freeze(/^[\s*/]*(?:eslint|oxlint|rslint)-disable-line/u);
const NEXT_LINE_DIRECTIVE = Object.freeze(
  /^[\s*/]*(?:(?:eslint|oxlint|rslint)-disable-next-line|@ts-expect-error|@ts-ignore)/u,
);
const HEADER_DIRECTIVE = Object.freeze(
  /^(?:\/\/\/?\s*@ts-(?:no)?check(?=[\s:]|$)|\/\/\/\s*<(?:reference|amd-dependency|amd-module)\s|\/\*[\s\S]*?@jsx(?:frag|importsource|runtime)?(?![\w-]))/iu,
);
const SHEBANG = Object.freeze(/^#!.*/u);
const LINE_BREAK = Object.freeze(/\r\n|[\n\r\u2028\u2029]/u);
const LEADING_BREAK = Object.freeze(/^[\n\r\u2028\u2029]/u);
const COMMENT_SECOND_CHARACTER = Object.freeze(/^[*/]/u);
const STATEMENT_HOLDERS: ReadonlySet<string> = new Set([
  'Program',
  'BlockStatement',
  'StaticBlock',
  'SwitchCase',
  'TSModuleBlock',
  'ClassBody',
]);
const TEXT_NODES: ReadonlySet<string> = new Set(['Literal', 'TemplateElement']);
const TEMPLATE_NODE = 'TemplateLiteral';
const MARKUP_NODES: ReadonlySet<string> = new Set(['JSXElement', 'JSXFragment', 'JSXText']);
const CODE_CONTAINER = 'JSXExpressionContainer';
const NOTHING_READ: ReadComments = Object.freeze({ comments: Object.freeze([]), complete: false });

type Span = readonly [start: number, end: number];

type TypedNode = NodeRecord & { readonly type: string };

interface Remark {
  readonly span: Span;
  readonly value: string;
  readonly line: boolean;
}

interface File {
  readonly source: SourceCode;
  readonly text: string;
  readonly remarks: readonly Remark[];
}

interface Edit {
  readonly fix: Fix;
  readonly inCode: boolean;
  readonly reading: ReadComments;
}

interface Replaced {
  readonly remark: Remark;
  readonly from: number;
}

function fileOf(source: SourceCode): File {
  const remarks = source.getAllComments().map((comment): Remark => {
    const span = rangeOf(asRecord(comment));
    return { span, value: comment.value, line: comment.type !== 'Block' };
  });
  return { source, text: source.text, remarks };
}

const isWithin = (offset: number, [start, end]: Span): boolean => start < offset && offset < end;

const covers = ([start, end]: Span, [from, to]: Span): boolean => start <= from && to <= end;

const byRange = ({ range: [from, to] }: Fix, { range: [start, end] }: Fix): number =>
  from === start ? to - end : from - start;

const spelling = (file: File, { span }: Remark): string => file.text.slice(...span);

const breaksBetween = (file: File, from: number, to: number): number =>
  file.text.slice(from, to).split(LINE_BREAK).length - 1;

function lineageAt(file: File, offset: number): readonly TypedNode[] {
  const lineage: TypedNode[] = [];
  let node: unknown = file.source.getNodeByRangeIndex(offset);
  while (isNode(node)) {
    lineage.push(node);
    node = node['parent'];
  }
  return lineage;
}

const isInText = (lineage: readonly TypedNode[], offset: number): boolean =>
  lineage.some((node) => TEXT_NODES.has(node.type) && isWithin(offset, rangeOf(node)));

function isInMarkup(lineage: readonly TypedNode[], offset: number): boolean {
  const decisive = lineage.find(
    (node) =>
      MARKUP_NODES.has(node.type) ||
      (node.type === CODE_CONTAINER && isWithin(offset, rangeOf(node))),
  );
  return decisive !== undefined && MARKUP_NODES.has(decisive.type);
}

function startsOutsideCode(file: File, offset: number): boolean {
  const inComment = file.remarks.some(
    ({ span, line }) => isWithin(offset, span) || (line && offset === span[1]),
  );
  if (inComment) return true;
  const lineage = lineageAt(file, offset);
  return isInText(lineage, offset) || isInMarkup(lineage, offset);
}

function editOf(file: File, fix: Fix): Edit {
  const inCode = !startsOutsideCode(file, fix.range[0]);
  return { fix, inCode, reading: inCode ? commentsIn(fix.text) : NOTHING_READ };
}

function cutsContext(file: File, [start, end]: Span): boolean {
  const inTemplate = lineageAt(file, start).some(
    (node) => node.type === TEMPLATE_NODE && isWithin(start, rangeOf(node)),
  );
  if (inTemplate) return true;
  if (file.remarks.some(({ span }) => isWithin(end, span))) return true;
  const around = lineageAt(file, end).filter((node) => isWithin(end, rangeOf(node)));
  return isInText(around, end) || isInMarkup(around, end);
}

function touchingRuns(edits: readonly Edit[]): readonly (readonly Edit[])[] {
  const runs: Edit[][] = [];
  for (const edit of edits.toSorted((left, right) => byRange(left.fix, right.fix))) {
    const run = runs.at(-1);
    if (run?.at(-1)?.fix.range[1] === edit.fix.range[0]) run.push(edit);
    else runs.push([edit]);
  }
  return runs;
}

const lastCommentOf = ({ fix, reading }: Edit): string | undefined => {
  const last = reading.comments.at(-1);
  return last !== undefined && fix.text.endsWith(last) ? last : undefined;
};

const spanOf = (run: readonly Edit[]): Span => [
  run[0]?.fix.range[0] ?? 0,
  run.at(-1)?.fix.range[1] ?? 0,
];

function leavesLineCommentOpen(file: File, run: readonly Edit[]): boolean {
  const [, end] = spanOf(run);
  return run.some((edit, index) => {
    if (lastCommentOf(edit)?.startsWith('//') !== true) return false;
    const written = run.slice(index + 1).map(({ fix }) => fix.text);
    const after = `${written.join('')}${file.text.charAt(end)}`;
    return after !== '' && !LEADING_BREAK.test(after);
  });
}

const followsSlash = (file: File, start: number): boolean =>
  file.text.charAt(start - 1) === '/' && !file.remarks.some(({ span }) => span[1] === start);

const endsInCodeSlash = (edit: Edit): boolean =>
  edit.fix.text.endsWith('/') && lastCommentOf(edit) === undefined;

function opensComment(file: File, run: readonly Edit[]): boolean {
  const [start, end] = spanOf(run);
  const written = run.filter(({ fix }) => fix.text !== '');
  const slashBefore = [followsSlash(file, start), ...written.map(endsInCodeSlash)];
  const following = [...written.map(({ fix }) => fix.text), file.text.charAt(end)];
  return following.some(
    (text, index) => slashBefore[index] === true && COMMENT_SECOND_CHARACTER.test(text),
  );
}

function isOpen(file: File, edit: Edit, several: boolean): boolean {
  if (!edit.inCode || (several && !edit.reading.complete)) return true;
  return cutsContext(file, edit.fix.range);
}

const breaksSeam = (file: File, run: readonly Edit[]): boolean =>
  leavesLineCommentOpen(file, run) || opensComment(file, run);

function isCodeSlash(file: File, offset: number): boolean {
  if (file.remarks.some(({ span: [start, end] }) => start <= offset && offset < end)) return false;
  return !lineageAt(file, offset).some(
    (node) =>
      TEXT_NODES.has(node.type) && !isRecord(node['regex']) && isWithin(offset, rangeOf(node)),
  );
}

function hasCodeSlashBetween(file: File, edits: readonly Edit[]): boolean {
  const sorted = edits.map(({ fix }) => fix).toSorted(byRange);
  return sorted.slice(1).some((next, index) => {
    const from = sorted[index]?.range[1] ?? next.range[0];
    const gap = file.text.slice(from, next.range[0]);
    return [...gap.matchAll(/\//gu)].some((found) => isCodeSlash(file, from + found.index));
  });
}

function isUnsettled(file: File, edits: readonly Edit[]): boolean {
  const several = edits.length > 1;
  if (edits.some((edit) => isOpen(file, edit, several))) return true;
  return (
    touchingRuns(edits).some((run) => breaksSeam(file, run)) || hasCodeSlashBetween(file, edits)
  );
}

function isUncertain(edits: readonly Edit[], comment: string): boolean {
  return edits.some(({ fix, reading }) => {
    const proved = reading.comments.filter((found) => found === comment).length;
    return !reading.complete && fix.text.split(comment).length - 1 > proved;
  });
}

function missingFrom(
  file: File,
  replaced: readonly Replaced[],
  edits: readonly Edit[],
): readonly Replaced[] | undefined {
  const unused = edits.flatMap(({ reading }) => reading.comments);
  const missing: Replaced[] = [];
  for (const entry of replaced) {
    const at = unused.indexOf(spelling(file, entry.remark));
    if (at < 0) missing.push(entry);
    else unused.splice(at, 1);
  }
  const unsure = missing.some(({ remark }) => isUncertain(edits, spelling(file, remark)));
  return unsure ? undefined : missing;
}

function anchorOf(file: File, from: number): number {
  const held = lineageAt(file, from).find((node) => {
    const parent = node['parent'];
    return isNode(parent) && STATEMENT_HOLDERS.has(parent.type);
  });
  return held === undefined ? from : Math.min(rangeOf(held)[0], from);
}

function aboveDirectives(file: File, point: number): number | undefined {
  const directive = file.remarks.find(
    ({ span, value }) =>
      span[1] <= point &&
      NEXT_LINE_DIRECTIVE.test(value) &&
      breaksBetween(file, span[1], point) === 1,
  );
  if (directive === undefined) return point;
  if (file.text.slice(directive.span[1], point).trim() !== '') return undefined;
  return aboveDirectives(file, directive.span[0]);
}

const sharesLine = (file: File, [start, end]: Span, point: number): boolean =>
  breaksBetween(file, Math.min(end, point), Math.max(start, point)) === 0;

function lineSafePoint(file: File, anchor: number): number | undefined {
  const point = aboveDirectives(file, anchor);
  if (point === undefined) return undefined;
  const governed = file.remarks.some(
    ({ span, value }) => SAME_LINE_DIRECTIVE.test(value) && sharesLine(file, span, point),
  );
  return governed ? undefined : point;
}

function appended(texts: Map<number, string>, at: number, text: string): void {
  texts.set(at, `${texts.get(at) ?? ''}${text}`);
}

function insertionsOf(
  file: File,
  missing: readonly Replaced[],
): ReadonlyMap<number, string> | undefined {
  const anchored = new Map<number, string>();
  for (const { remark, from } of missing) {
    const separator = remark.line ? '\n' : ' ';
    appended(anchored, anchorOf(file, from), `${spelling(file, remark)}${separator}`);
  }
  const placed = new Map<number, string>();
  for (const [anchor, text] of anchored) {
    const point = LINE_BREAK.test(text) ? lineSafePoint(file, anchor) : anchor;
    if (point === undefined) return undefined;
    appended(placed, point, text);
  }
  return placed;
}

function withInsertions(fixes: readonly Fix[], placed: ReadonlyMap<number, string>): Fix[] {
  const result = fixes.toSorted(byRange);
  for (const [point, text] of placed) {
    const at = result.findIndex(({ range }) => range[0] === point || isWithin(point, range));
    const target = result[at];
    if (target === undefined) result.push({ range: [point, point], text });
    else result[at] = { range: target.range, text: `${text}${target.text}` };
  }
  return result.toSorted(byRange);
}

function keptFixes(file: File, fixes: Fix[]): Fix[] | null {
  const replaced = file.remarks.flatMap((remark): readonly Replaced[] => {
    const owner = fixes.find(({ range }) => covers(range, remark.span));
    return owner === undefined ? [] : [{ remark, from: owner.range[0] }];
  });
  if (replaced.length === 0) return fixes;
  if (replaced.some(({ remark }) => SENSITIVE_DIRECTIVE.test(remark.value))) return null;
  const edits = fixes.map((fix) => editOf(file, fix));
  if (isUnsettled(file, edits)) return null;
  const missing = missingFrom(file, replaced, edits);
  if (missing === undefined) return null;
  if (missing.length === 0) return fixes;
  const placed = insertionsOf(file, missing);
  return placed === undefined ? null : withInsertions(fixes, placed);
}

interface Header {
  readonly end: number;
  readonly directives: readonly string[];
}

function headerOf(text: string): Header {
  const start = SHEBANG.exec(text)?.[0].length ?? 0;
  const trivia = Array.from(
    text.slice(start).matchAll(/[\s\u0085\u200B]+|\/\/.*|\/\*[\s\S]*?\*\//guy),
    ([found]) => found,
  );
  return {
    end: start + trivia.join('').length,
    directives: trivia.filter((found) => HEADER_DIRECTIVE.test(found)),
  };
}

function applied(text: string, fixes: readonly Fix[]): string {
  const sorted = fixes.toSorted(byRange);
  const written = sorted.map(
    ({ range, text: put }, index) =>
      `${text.slice(sorted[index - 1]?.range[1] ?? 0, range[0])}${put}`,
  );
  return `${written.join('')}${text.slice(sorted.at(-1)?.range[1] ?? 0)}`;
}

function activatesDirective(text: string, fixes: readonly Fix[]): boolean {
  const before = headerOf(text);
  if (fixes.every(({ range }) => range[0] > before.end)) return false;
  const active = [...before.directives];
  return headerOf(applied(text, fixes)).directives.some((found) => {
    const at = active.indexOf(found);
    if (at < 0) return true;
    active.splice(at, 1);
    return false;
  });
}

function listed(result: ReturnType<FixFn>): Fix[] {
  if (result === null || result === undefined) return [];
  const all = Symbol.iterator in result ? [...result] : [result];
  return all.filter((fix) => fix !== null && fix !== undefined);
}

const keeping =
  (host: Context, fix: FixFn): FixFn =>
  (fixer) => {
    const fixes = listed(fix(fixer));
    if (fixes.length === 0) return fixes;
    if (writesShadowedName(host.sourceCode, fixes)) return null;
    const file = fileOf(host.sourceCode);
    const kept = keptFixes(file, fixes);
    return kept === null || activatesDirective(file.text, kept) ? null : kept;
  };

function keptDiagnostic(host: Context, diagnostic: Diagnostic): Diagnostic {
  const { fix, suggest } = diagnostic;
  if (fix === undefined && !suggest) return diagnostic;
  return {
    ...diagnostic,
    ...(fix === undefined ? {} : { fix: keeping(host, fix) }),
    ...(suggest
      ? { suggest: suggest.map((offer) => ({ ...offer, fix: keeping(host, offer.fix) })) }
      : {}),
  };
}

const isReportingContext = (value: unknown): value is Context =>
  isRecord(value) && typeof value['report'] === 'function';

function reportingThrough(host: Context): Context {
  const report = (diagnostic: Diagnostic): void => {
    host.report(keptDiagnostic(host, diagnostic));
  };
  const view: unknown = new Proxy(
    {},
    { get: (_empty, key): unknown => (key === 'report' ? report : Reflect.get(host, key, host)) },
  );
  return isReportingContext(view) ? view : host;
}

export function keepingComments(rule: Rule): Rule {
  if (!('createOnce' in rule)) return rule;
  const kept: Rule = { ...rule, createOnce: (host) => rule.createOnce(reportingThrough(host)) };
  Reflect.deleteProperty(kept, 'create');
  return kept;
}
