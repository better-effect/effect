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
const RAW_HTML = Object.freeze(/<(?:pre|code|script|style|textarea)\b|<\?|<!(?!--)/iu);
const NEW_BLOCK = Object.freeze(/^ {0,3}(?:> ?)*(?:[-+*] +\S|#{1,6} )/u);
const EMPTY = Object.freeze(/^[ >]*$/u);
const SKIPPED = Object.freeze(/^[ \t]*(?:#|$)/u);
const UNSURE = Object.freeze(/[`<"“«\t]|\]\(/u);
const PERSON = Object.freeze(
  /^ {0,3}(?:> {0,4})*(?:(?:[-+*]|\d{1,9}[.)]) {1,4}){0,2}(?:[A-Za-z0-9][A-Za-z0-9 ,]*[.!?] {1,4})*(?:\*\*|__|[*_])?(?:A person|The owner) builds this(?: issue\b|(?=[.!*_]|$))/u,
);
const START = Object.freeze(
  /^gh (?:api|pr view|pr checks|pr list|run view|run list|issue view|issue list)(?:\s|$)/u,
);
const PLAIN_COMMAND = Object.freeze(/^(?:[^'"\\;&|<>`$]|'[^']*'|"(?:[^"\\`$]|\\.)*")*$/u);
const EXPANDS = Object.freeze(/\{\S*(?:,|\.\.)\S*\}/u);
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

function openLine(scan: Scan, line: string): boolean {
  const [, indent, mark] = FENCE.exec(line) ?? [];
  if (indent !== undefined && mark !== undefined) {
    scan.fence = { indent: indent.length, mark, lines: [] };
    scan.prose.push('');
    return !scan.html;
  }
  const bare = line.replaceAll(/<!--.*?-->/gu, '');
  scan.html = line.trim() !== '' && (scan.html || bare.includes('<'));
  scan.comment = leavesCommentOpen(line, false);
  scan.prose.push(line);
  return !FENCE_MARK.test(line);
}

function takes(scan: Scan, line: string): boolean {
  if (scan.fence !== undefined) return fencedLine(scan, scan.fence, line);
  return scan.comment ? commentLine(scan, line) : openLine(scan, line);
}

function scanOf(body: string): Scan {
  const scan: Scan = { fence: undefined, comment: false, html: false, prose: [], blocks: [] };
  if (!RAW_HTML.test(body)) body.split(/\r\n?|\n/u).every((line) => takes(scan, line));
  return scan;
}

export function saysPersonBuilds(body: string): boolean {
  let before = '';
  return scanOf(body).prose.some((line) => {
    if (EMPTY.test(line)) {
      before = '';
      return false;
    }
    if (NEW_BLOCK.test(line)) before = '';
    const said = PERSON.test(line) && !UNSURE.test(before);
    before += `${line}\n`;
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

function onlyReads(written: string): boolean {
  const command = readsFolded(written);
  if (!START.test(command) || !PLAIN_COMMAND.test(command)) return false;
  if (EXPANDS.test(command.replaceAll(quoted(), '_'))) return false;
  const parts = command.match(words()) ?? [];
  return !parts.some((word) => WRITE_FLAG.test(word.replaceAll(quoted(), '$1$2')));
}

export function holdsCheckCommand(body: string): boolean {
  return scanOf(body).blocks.some((lines) => {
    const commands = lines.filter((line) => !SKIPPED.test(line));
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
