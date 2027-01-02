import { PERSON_BUILT_LABEL } from '@better-effect/tools-pick';
import type { BoardIssue, TrackerComment } from '@better-effect/zf-model';
import {
  ANSWER_START,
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
const LINE_END = Object.freeze(/\r\n?|\n/u);
const LETTER = 'A-Za-zÀ-ÖØ-öø-ÿ';
const CHARACTER = Object.freeze(
  String.raw`(?:[${LETTER}0-9 .,:;!?()/#@%+=*_–—-]|(?<=[${LETTER}])'(?=[${LETTER}]))`,
);
const QUOTE_AND_BULLET = '(?:> ?)*(?:[-*] )?';
const TEXT_START = Object.freeze(String.raw`(?:[${LETTER}]|[*_]{1,3}(?=[^ *_]))`);
const EMPHASIS = Object.freeze(String.raw`(?:\*\*|__|[*_])?`);
const EARLIER_SENTENCE = Object.freeze(
  String.raw`(?:[${LETTER}]${CHARACTER}*[.!?][*_]* ${EMPHASIS})?`,
);
const SENTENCE_END = Object.freeze(
  String.raw`(?: issue[.,:;!)*_]*(?: |$)|(?:[*_]*[.!][.!*_]* |[.!*_]*$))(?!.*\?)`,
);
const PLAIN_TEXT_LINE = Object.freeze(
  new RegExp(`^${QUOTE_AND_BULLET}(?:${TEXT_START}${CHARACTER}*)?$`, 'u'),
);
const HEADING_LINE = Object.freeze(/^#{1,6} [^<]*$/u);
const COMMENT_LINE = Object.freeze(/^<!-- [\w:. -]*[\w:.] -->$/u);
const PERSON_LINE = Object.freeze(
  new RegExp(
    `^${QUOTE_AND_BULLET}${EMPHASIS}${EARLIER_SENTENCE}(?:A person|The owner) builds this${SENTENCE_END}`,
    'u',
  ),
);
const CODE_MARK = Object.freeze(/`{3}|~{3}/u);
const SHELL_FENCE = Object.freeze(/^```(?:sh|bash)?$/u);
const SHELL_COMMENT_OR_EMPTY = Object.freeze(/^(?:#|$)/u);
const READ = Object.freeze(
  /gh (?:api|pr view|pr checks|pr list|run view|run list|issue view|issue list)/u.source,
);
const INNER_READ = Object.freeze(String.raw`\$\(${READ}(?: [\w./:=,@-]+)+\)`);
const QUOTED_CHARACTER = Object.freeze(/[^"\\`$]/u.source);
const WORD = Object.freeze(
  String.raw`(?:[\w./:=,@%+-]|'[^']*'|"(?:${QUOTED_CHARACTER}|${INNER_READ})*")+`,
);
const READ_COMMAND = Object.freeze(new RegExp(`^${READ}(?: ${WORD})*$`, 'u'));
const words = (): RegExp => /(?:'[^']*'|"[^"]*"|[^\s'"])+/gu;
const substitutions = (): RegExp => /\$\(([^()`$]*)\)/gu;
const WRITE_FLAG = Object.freeze(/^-(?:[a-zA-Z]*[XfF]|-(?:method|field|raw-field|input))/u);
const CLOSES = Object.freeze(/^(?:SETTLED by |APPROVED BY A PERSON|REJECTED BY A PERSON)/u);

function isPlain(line: string): boolean {
  return PLAIN_TEXT_LINE.test(line) || HEADING_LINE.test(line) || COMMENT_LINE.test(line);
}

export function saysPersonBuilds(body: string): boolean {
  for (const line of body.split(LINE_END)) {
    if (!isPlain(line)) return false;
    if (PERSON_LINE.test(line)) return true;
  }
  return false;
}

function writes(command: string): boolean {
  const inner = [...command.matchAll(substitutions())].map(([, written = '']) => written);
  return [command, command.replaceAll(substitutions(), ''), ...inner].some((part) =>
    (part.match(words()) ?? []).some((word) => WRITE_FLAG.test(word.replaceAll(/["']/gu, ''))),
  );
}

function commandLines(lines: readonly string[]): readonly string[] {
  const marked = lines.flatMap((line, at) => (CODE_MARK.test(line) ? [at] : []));
  const [open = 0, close = 0] = marked;
  if (marked.length !== 2 || !SHELL_FENCE.test(lines[open] ?? '') || lines[close] !== '```') {
    return [];
  }
  if (lines.slice(0, open).some((line) => line.includes('<'))) return [];
  return lines.slice(open + 1, close).filter((line) => !SHELL_COMMENT_OR_EMPTY.test(line));
}

export function holdsCheckCommand(body: string): boolean {
  const commands = commandLines(body.split(LINE_END));
  const [command] = commands;
  return (
    command !== undefined && commands.length === 1 && READ_COMMAND.test(command) && !writes(command)
  );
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

function closes(comment: TrackerComment): boolean {
  const line = firstLine(comment);
  return ANSWER_START.test(line) || CLOSES.test(line);
}

export function waitsForPerson(comments: readonly TrackerComment[]): boolean {
  const trusted = comments.filter((comment) => comment.trusted);
  const closing = trusted.filter((comment) => closes(comment));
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
    const stages = labels.filter((label) => label.startsWith(STAGE_PREFIX));
    if (stages.length === 0) return { label: EVENT_LABEL, inPlan: false };
    return stages.length === 1 && stages[0] === 'stage:plan'
      ? { label: EVENT_LABEL, inPlan: true }
      : undefined;
  }
  return unstaged(labels.filter((label) => label !== PERSON_BUILT_LABEL)) &&
    saysPersonBuilds(issue.body)
    ? { label: PERSON_BUILT_LABEL, inPlan: false }
    : undefined;
}
