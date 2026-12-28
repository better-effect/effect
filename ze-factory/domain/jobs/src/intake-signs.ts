import { PERSON_BUILT_LABEL } from '@better-effect/tools-pick';
import { linesOutsideFences } from '@better-effect/tools-process-docs';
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
const FENCE_EDGE = Object.freeze(/^\s*(`{3,}|~{3,})/u);
const htmlComments = (): RegExp => /<!--[\s\S]*?(?:-->|$)/gu;
const RAW_HTML = Object.freeze(/<(?:pre|code|script|style|textarea)\b/iu);
const QUOTE = Object.freeze(/^([ \t]*(?:(?:[-+*]|\d{1,9}[.)])[ \t]+)*)(?:>[ \t]?)+/u);
const NEW_BLOCK = Object.freeze(/^ {0,3}(?:[-+*][ \t]+\S|#{1,6}[ \t])/u);
const UNSURE = Object.freeze(/[`<"“]|\]\(/u);
const PERSON = Object.freeze(
  /(?:^|[.!?])[\s>*_-]*(?:A person|The owner) builds this(?: issue\b|(?=[.!*_]|$))/u,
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

interface Lines {
  readonly shown: readonly string[];
  readonly live: ReadonlySet<number>;
}

function linesOf(body: string): Lines {
  const shown = body
    .replaceAll(htmlComments(), (comment) => comment.replaceAll(/[^\n]/gu, ''))
    .split('\n')
    .map((line) => line.replace(/\r$/u, ''));
  return { shown, live: new Set(linesOutsideFences(body).map(({ at }) => at - 1)) };
}

function unquoted(line: string): string {
  const next = line.replace(QUOTE, '$1');
  return next === line ? line : unquoted(next);
}

export function saysPersonBuilds(body: string): boolean {
  if (RAW_HTML.test(body)) return false;
  const { shown, live } = linesOf(body);
  const bare = body.split('\n').map(unquoted).join('\n');
  const alsoLive = new Set(linesOutsideFences(bare).map(({ at }) => at - 1));
  let before = '';
  return shown.some((line, index) => {
    const prose = unquoted(line);
    if (!live.has(index) || !alsoLive.has(index) || prose.trim() === '') {
      before = '';
      return false;
    }
    if (NEW_BLOCK.test(prose)) before = '';
    const found = PERSON.exec(line);
    const said = found !== null && !UNSURE.test(before + line.slice(0, found.index));
    before += `${line}\n`;
    return said;
  });
}

function fencedRuns({ shown, live }: Lines): readonly (readonly string[])[] {
  const runs: string[][] = [[]];
  for (const [index, line] of shown.entries()) {
    if (live.has(index)) runs.push([]);
    else runs.at(-1)?.push(line);
  }
  return runs;
}

function innerOf(run: readonly string[]): readonly string[] {
  const [first = '', ...rest] = run;
  const mark = FENCE_EDGE.exec(first)?.[1];
  const last = rest.at(-1)?.trim() ?? '';
  const closed =
    mark !== undefined && last.startsWith(mark) && last.replaceAll(mark.charAt(0), '') === '';
  return closed ? rest.slice(0, -1) : [];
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
  return fencedRuns(linesOf(body)).some((run) => {
    const commands = innerOf(run)
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('#'));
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
