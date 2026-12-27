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
const FENCE = Object.freeze(/^\s*(`{3,}|~{3,})(.*)$/u);
const PERSON = Object.freeze(
  /(?:^|[.!?])[\s>*_-]*(?:A person|The owner) builds this(?: issue\b|(?=[.!*_]|$))/u,
);
const START = Object.freeze(
  /^gh (?:api|pr view|pr checks|pr list|run view|run list|issue view|issue list)(?:\s|$)/u,
);
const SIGNS = Object.freeze(
  /[;&|<>`]|\$\(|(?:^|\s)(?:-X|--method|-f|-F|--field|--raw-field|--input)/u,
);
const CLOSES = Object.freeze(
  /^(?:ANSWER \(|SETTLED by |APPROVED BY A PERSON|REJECTED BY A PERSON)/u,
);

function split(body: string): {
  readonly outside: readonly string[];
  readonly blocks: readonly (readonly string[])[];
} {
  const outside: string[] = [];
  const blocks: string[][] = [];
  let open: string[] | undefined;
  let fence = '';
  for (const line of body.split(/\r?\n/u)) {
    const [, mark = '', rest = ''] = FENCE.exec(line) ?? [];
    if (open === undefined) {
      if (mark === '') outside.push(line);
      else {
        open = [];
        fence = mark;
      }
    } else if (mark.startsWith(fence) && rest.trim() === '') {
      blocks.push(open);
      open = undefined;
    } else open.push(line);
  }
  return { outside, blocks };
}

export function saysPersonBuilds(body: string): boolean {
  return split(body).outside.some((line) => PERSON.test(line));
}

function bare(line: string): string {
  return line.replaceAll(/'[^']*'|"(?:[^"\\]|\\.)*"/gu, '');
}

export function holdsCheckCommand(body: string): boolean {
  return split(body).blocks.some((block) => {
    const lines = block.map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('#'));
    const [line] = lines;
    return line !== undefined && lines.length === 1 && START.test(line) && !SIGNS.test(bare(line));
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
