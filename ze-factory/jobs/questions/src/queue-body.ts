import { createHash } from 'node:crypto';
import { groupKey } from './cause.ts';
import type { WaitFacts } from './waits.ts';
export const QUEUE_PARTS = Object.freeze([
  'Questions',
  'A person acts',
  'Merges',
  'Escalations',
  'Outside events',
  'Answered, and the label stays',
  'No question on the issue',
] as const);
export type QueuePart = (typeof QUEUE_PARTS)[number];
const BODY_MAX = 60_000;
const KEEP_FREE = 200;
const TEXT_MAX = 240;
const MARK_LENGTH = 8;
const TIME: Readonly<RegExp> = Object.freeze(/ Rebuilt (\S+) from /u);
const LINK: Readonly<RegExp> = Object.freeze(/\n(https:\/\/\S+)$/u);
const TICK: Readonly<RegExp> = Object.freeze(/^( *- \[)[xX]\]/u);
const MARKS: Readonly<RegExp> = Object.freeze(/<!-- lines of the job:((?: [0-9a-f]{8})+) -->/u);
const NOTES = '## Your notes';
const UNREAD_END = ' (not read in this pass)';
export const WRITTEN =
  'Written by the job `questions` of the runner, not by the owner. Your ticks stay. Write at the end, below "Your notes". A text at another place moves there as it is.';
export const ADVICE =
  'The job reads no answer here. Answer in a comment on the issue, with the number of the question and of the issue, as in `ANSWER Q46 on #7 (owner, <time>): A`.';

export function plainText(text: string, max: number): string {
  return text
    .replaceAll(/Q<n>|@\d{4}-|[@<>]/gu, (word) => (word.length > 1 ? word : ' '))
    .replaceAll(/[[\]`]/gu, '')
    .replaceAll(/\s+/gu, ' ')
    .trim()
    .slice(0, max)
    .toWellFormed();
}

const plainEnds = (body: string): string => body.replaceAll('\r\n', '\n').trimEnd();

export function sameQueue(old: string, build: (at: string) => string): boolean {
  const at = TIME.exec(old)?.[1];
  return at !== undefined && plainEnds(build(at)) === plainEnds(old);
}

const markOf = (line: string): string =>
  createHash('sha256').update(line).digest('hex').slice(0, MARK_LENGTH);

const unticked = (line: string): string => line.trimEnd().replace(TICK, '$1 ]');

interface Kept {
  readonly ticked: readonly string[];
  readonly notes: string;
}

interface Found {
  readonly above: string;
  readonly lines: string[];
}

function noteOf({ above, lines }: Found): string {
  const text = lines.join('\n').trimEnd();
  return above === '' ? text : `Written below this line:\n\n> ${above}\n\n${text}`;
}

function notMarked(lines: readonly string[], marks: ReadonlySet<string>): readonly Found[] {
  const found: Found[] = [];
  let above = '';
  let open: Found | undefined;
  for (const line of lines) {
    if (marks.has(markOf(unticked(line)))) {
      above = line.trim();
      open = undefined;
    } else if (open !== undefined) {
      open.lines.push(line);
    } else if (line.trim() !== '') {
      open = { above, lines: [line] };
      found.push(open);
    }
  }
  return found;
}

function keptOf(body: string): Kept {
  const old = plainEnds(body);
  const [top = '', ...below] = `${old}\n`.split(`\n${NOTES}\n`);
  const marks = MARKS.exec(top)?.[1];
  if (marks === undefined) {
    return { ticked: [], notes: old === '' ? '' : `Text from before:\n\n${old}` };
  }
  const own = new Set(marks.trim().split(' '));
  const lines = top.replace(MARKS, '').split('\n');
  const held = below.join(`\n${NOTES}\n`).replace(/^\n+/u, '').trimEnd();
  const moved = notMarked(lines, own)
    .map(noteOf)
    .filter((note) => !`\n\n${held}\n\n`.includes(`\n\n${note}\n\n`));
  return {
    ticked: lines
      .filter((line) => TICK.test(line) && own.has(markOf(unticked(line))))
      .map((line) => unticked(line).trim()),
    notes: [held, ...moved].filter((note) => note !== '').join('\n\n'),
  };
}

const linkOf = ({ number, url }: WaitFacts): string => `[#${String(number)}](${url})`;

function plainTextOf(said: string): string {
  const link = LINK.exec(said)?.[1];
  const plain = plainText(said.replace(LINK, ''), TEXT_MAX);
  return link === undefined ? plain : `${plain}: ${link}`;
}

function lineOf(wait: WaitFacts, { ticked }: Kept): string {
  const text = `${linkOf(wait)} ${plainTextOf(wait.said)}`;
  const isTicked = ['; it blocks ', UNREAD_END].some((end) =>
    ticked.some((line) => line.startsWith(`- [ ] ${text}${end}`)),
  );
  const read = wait.unread === true ? text + UNREAD_END : text;
  const line = `- [${isTicked ? 'x' : ' '}] ${read}; it blocks ${String(wait.blocking)} issues.`;
  return [line, ...wait.more.map((more) => `  - also open: ${plainText(more, TEXT_MAX)}`)].join(
    '\n',
  );
}

interface Entry {
  readonly text: string;
  readonly issues: number;
}

function entriesOf(
  waits: readonly WaitFacts[],
  names: readonly string[],

  old: Kept,
): readonly Entry[] {
  const done = new Set<string>();
  const gateOf = (w: WaitFacts) => groupKey(w, names);
  return waits.flatMap((wait) => {
    const gate = gateOf(wait);
    const group = gate === undefined ? [] : waits.filter((m) => gateOf(m) === gate);
    if (gate === undefined || group.length < 2) return [{ text: lineOf(wait, old), issues: 1 }];
    if (done.has(gate)) return [];
    done.add(gate);
    const count = String(group.length);
    const head =
      gate.startsWith('gate-') && names.includes(gate.slice(5))
        ? `- Gate \`${gate.slice(5)}\`: ${count} questions.`
        : `- Cause \`${gate}\`: ${count} questions. One answer can fit several.`;
    const lines = group.map((member) => `  ${lineOf(member, old).replaceAll('\n', '\n  ')}`);
    return [{ text: [head, ...lines].join('\n'), issues: group.length }];
  });
}

const sizeOf = (text: string): number =>
  text.length + 2 + text.split('\n').length * (MARK_LENGTH + 1);

export interface QueueNotice {
  readonly heading: string;
  readonly lines: readonly string[];
}
export function minuteOf(at: number): string {
  return `${new Date(at).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}
export function queueBodyOf(input: {
  readonly notices?: readonly QueueNotice[];
  readonly at: string;
  readonly waits: readonly WaitFacts[];

  readonly gates: readonly string[];
  readonly old: string;
}): string {
  const { at, waits, gates } = input;
  const old = keptOf(input.old);
  const lines = [
    `Owner questions queue (kind:tracking). Rebuilt ${at} from the ${String(waits.length)} open \`wait:owner\` issues, in pick order.`,
    '',
    WRITTEN,
    ADVICE,
    ...(input.notices ?? []).flatMap(({ heading, lines: body }) =>
      body.length === 0 ? [] : [`\n## ${heading}\n`, ...body],
    ),
  ];
  let size = sizeOf(lines.join('\n')) + old.notes.length;
  let shown = 0;
  for (const part of QUEUE_PARTS) {
    const inPart = waits.filter((wait) => wait.part === part);
    let heading = `\n## ${part}\n`;
    for (const entry of entriesOf(inPart, gates, old)) {
      const added = heading.length + sizeOf(entry.text);
      if (size + added > BODY_MAX - KEEP_FREE) continue;
      if (heading !== '') lines.push(heading);
      lines.push(entry.text);

      size += added;
      heading = '';
      shown += entry.issues;
    }
  }
  const left = waits.length - shown;
  if (left > 0) lines.push(`\n${String(left)} more issues are left out.`);
  const own = lines
    .join('\n')
    .split('\n')
    .filter((line) => line !== '');
  const marks = own.map((line) => ` ${markOf(unticked(line))}`).join('');
  return [...lines, `\n<!-- lines of the job:${marks} -->\n`, NOTES, '', old.notes].join('\n');
}
