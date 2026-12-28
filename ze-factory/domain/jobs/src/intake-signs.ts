import { PERSON_BUILT_LABEL } from '@better-effect/tools-pick';
import type { BoardIssue, TrackerComment } from '@better-effect/zf-model';
import {
  EVENT_LABEL,
  STAGE_PREFIX,
  isEventTitle,
  markerKeyOfLine,
} from '@better-effect/zf-process-rules';
import { unstaged } from './intake-take.ts';

export interface KindTarget {
  readonly label: string;
  readonly inPlan: boolean;
}
const FENCE = Object.freeze(/^( {0,3})(`{3,}(?=[^`]*$)|~{3,})/u);
const FENCE_END = Object.freeze(/^ {0,3}(`{3,}|~{3,}) *$/u);
const FENCE_MARK = Object.freeze(/^[ \t]*(?:(?:>|[-+*]|\d{1,9}[.)])[ \t]*)*(?:```|~~~)/u);
const HTML_THAT_HIDES = Object.freeze(
  /<(?:pre|code|script|style|textarea|samp|kbd|tt|xmp|del|strike|s|template)\b|<\?|<!(?!--)/iu,
);
const CAN_HOLD_MARKUP = Object.freeze(/[<>`~]/u);
const ONE_WHOLE_COMMENT = Object.freeze(/^ {0,3}<!--(?:(?!-->).)*--> *$/u);
const INTERRUPTS_PARAGRAPH = Object.freeze(/^ {0,3}(?:> ?)*(?:[-+*] +\S|#{1,6} )/u);
const BLANK_IN_QUOTE = Object.freeze(/^[ >]*$/u);
const SKIPPED_IN_SHELL = Object.freeze(/^[ \t]*(?:#|$)/u);
const OPENS_HIDDEN_TEXT = Object.freeze(/[`<"“”„‟«»‘‚‛‹›~$\t[]|&#?\w+;|(?<![\p{L}\p{N}])'/u);
const NO_CODE_INDENT = Object.freeze(/^(?!.* {5}\S)/u);
const QUOTES_AND_LISTS = Object.freeze(/ {0,3}(?:> {0,4})*(?:(?:[-+*]|\d{1,9}[.)]) {1,4}){0,2}/u);
const PLAIN_TEXT_BEFORE = Object.freeze(
  /(?:[*_]{0,3}[\p{L}\p{N}(](?:[^`<>"“”„‟«»‘’‚‛‹›~$|&\\[\]\t']|(?<=\p{L})['’](?=\p{L}))*[.!?][*_]{0,3} {1,4})?/u,
);
const EXACT_SENTENCE = Object.freeze(
  /(?:\*\*|__|[*_])?(?:A person|The owner) builds this(?: issue\b(?!-|'|’|[*_ ]*\?)|(?=[.!*_]|$)(?!(?:[*_ ]*\?)))/u,
);
const PERSON_LINE = Object.freeze(
  new RegExp(
    [NO_CODE_INDENT, QUOTES_AND_LISTS, PLAIN_TEXT_BEFORE, EXACT_SENTENCE]
      .map((part) => part.source)
      .join(''),
    'u',
  ),
);
const LONGEST_COMMAND = 1000;
const START = Object.freeze(
  /^gh (?:api|pr view|pr checks|pr list|run view|run list|issue view|issue list)(?:\s|$)/u,
);
const PLAIN_COMMAND = Object.freeze(/^(?:[^'"\\;&|<>`$~*?[()!]|'[^']*'|"(?:[^"\\`$]|\\.)*")*$/u);
const words = (): RegExp => /(?:'[^']*'|"(?:[^"\\]|\\.)*"|[^\s'"])+/gu;
const quoted = (): RegExp => /'([^']*)'|"((?:[^"\\]|\\.)*)"/gu;
const substitutions = (): RegExp => /\$\(([^()`$]*)\)/gu;
const WRITE_FLAG = Object.freeze(/^-(?:[a-zA-Z]*[XfF]|-(?:method|field|raw-field|input))/u);
const CLOSES = Object.freeze(
  /^(?:ANSWER \(|SETTLED by |APPROVED BY A PERSON|REJECTED BY A PERSON)/u,
);

interface Fence {
  readonly indent: number;
  readonly mark: string;
  readonly lines: string[];
}

interface Scan {
  fence: Fence | undefined;
  comment: boolean;
  html: boolean;
  readonly prose: string[];
  readonly blocks: (readonly string[])[];
}

function leavesCommentOpen(line: string, open: boolean): boolean {
  const from = line.lastIndexOf('<!--');
  const to = line.lastIndexOf('-->');
  return from === to ? open : from > to;
}

function withoutComments(line: string): string {
  return line
    .split('-->')
    .map((part) => part.split('<!--', 1)[0] ?? '')
    .join('');
}

function fencedLine(scan: Scan, fence: Fence, line: string): boolean {
  if (line.trim() !== '' && line.length - line.replace(/^ +/u, '').length < fence.indent) {
    return false;
  }
  const end = FENCE_END.exec(line)?.[1];
  if (end?.startsWith(fence.mark) === true) {
    scan.blocks.push(fence.lines);
    scan.fence = undefined;
  } else fence.lines.push(line);
  scan.prose.push('');
  return end !== undefined || fence.indent === 0 || !FENCE_MARK.test(line);
}

function commentLine(scan: Scan, line: string): boolean {
  scan.comment = leavesCommentOpen(line, true);
  scan.prose.push('<');
  return !FENCE_MARK.test(line);
}

function plainLine(scan: Scan, line: string): boolean {
  scan.html &&= line.trim() !== '';
  scan.prose.push(line);
  return true;
}

function openLine(scan: Scan, line: string): boolean {
  if (!CAN_HOLD_MARKUP.test(line)) return plainLine(scan, line);
  const [, indent, mark] = FENCE.exec(line) ?? [];
  if (indent !== undefined && mark !== undefined) {
    scan.fence = { indent: indent.length, mark, lines: [] };
    scan.prose.push('');
    return !scan.html;
  }
  const bare = withoutComments(line);
  scan.html = line.trim() !== '' && (scan.html || bare.includes('<'));
  scan.comment = leavesCommentOpen(line, false);
  scan.prose.push(!scan.html && ONE_WHOLE_COMMENT.test(line) ? '' : line);
  return !FENCE_MARK.test(line);
}

function takes(scan: Scan, line: string): boolean {
  if (scan.fence !== undefined) return fencedLine(scan, scan.fence, line);
  return scan.comment ? commentLine(scan, line) : openLine(scan, line);
}

function scanOf(body: string): Scan {
  const scan: Scan = { fence: undefined, comment: false, html: false, prose: [], blocks: [] };
  if (!HTML_THAT_HIDES.test(body)) body.split(/\r\n?|\n/u).every((line) => takes(scan, line));
  return scan;
}

export function saysPersonBuilds(body: string): boolean {
  let doubt = false;
  let html = false;
  return scanOf(body).prose.some((line) => {
    if (line.trim() === '' || (!html && BLANK_IN_QUOTE.test(line))) {
      doubt = false;
      html = false;
      return false;
    }
    if (!html && INTERRUPTS_PARAGRAPH.test(line)) doubt = false;
    const said = !doubt && PERSON_LINE.test(line);
    doubt ||= OPENS_HIDDEN_TEXT.test(line);
    html ||= line.includes('<');
    return said;
  });
}

function readsFolded(command: string): string {
  return command.replaceAll(quoted(), (part) =>
    part.startsWith('"')
      ? part.replaceAll(substitutions(), (whole, inner: string) =>
          onlyReads(inner.trim()) ? '_' : whole,
        )
      : part,
  );
}

function expandsBraces(command: string): boolean {
  return command
    .replaceAll(quoted(), '_')
    .split(/\s/u)
    .some((word) => word.includes('{') && (word.includes(',') || word.includes('..')));
}

function onlyReads(written: string): boolean {
  if (written.length > LONGEST_COMMAND) return false;
  const command = readsFolded(written);
  if (!START.test(command) || !PLAIN_COMMAND.test(command)) return false;
  if (expandsBraces(command)) return false;
  const parts = command.match(words()) ?? [];
  return !parts.some((word) => WRITE_FLAG.test(word.replaceAll(quoted(), '$1$2')));
}

export function holdsCheckCommand(body: string): boolean {
  return scanOf(body).blocks.some((lines) => {
    const commands = lines.filter((line) => !SKIPPED_IN_SHELL.test(line));
    const [command] = commands;
    return command !== undefined && commands.length === 1 && onlyReads(command);
  });
}

function firstLine({ body }: TrackerComment): string {
  return body.split('\n', 1)[0]?.trim() ?? '';
}

function opens(comment: TrackerComment): boolean {
  const key = markerKeyOfLine(firstLine(comment));
  return key === 'question' || key === 'needs-a-person';
}

function newestOf(comments: readonly TrackerComment[]): string {
  return (
    comments
      .map((comment) => comment.createdAt)
      .toSorted()
      .at(-1) ?? ''
  );
}

export function waitsForPerson(comments: readonly TrackerComment[]): boolean {
  const trusted = comments.filter((comment) => comment.trusted);
  const closing = trusted.filter((comment) => CLOSES.test(firstLine(comment)));
  const opening = trusted.filter((comment) => !closing.includes(comment) && opens(comment));
  if (opening.length === 0) return false;
  return opening.length > closing.length || newestOf(opening) > newestOf(closing);
}

export function kindTargetOf(
  issue: Pick<BoardIssue, 'title' | 'body' | 'labels'>,
): KindTarget | undefined {
  const { labels } = issue;
  if (isEventTitle(issue.title)) {
    if (labels.includes('kind:decision')) return undefined;
    const stages = labels.filter((l) => l.startsWith(STAGE_PREFIX));
    if (stages.length === 0) return { label: EVENT_LABEL, inPlan: false };
    return stages.length === 1 && stages[0] === 'stage:plan'
      ? { label: EVENT_LABEL, inPlan: true }
      : undefined;
  }
  return unstaged(labels.filter((l) => l !== PERSON_BUILT_LABEL)) && saysPersonBuilds(issue.body)
    ? { label: PERSON_BUILT_LABEL, inPlan: false }
    : undefined;
}
