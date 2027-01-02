import { clearLinesOf } from './event-checks.ts';
import { firstLineOf } from '@better-effect/zf-model';
import type { TrackerComment } from '@better-effect/zf-model';
import {
  isRunLine,
  markerKeyOfLine,
  touchedAt,
  withoutFooter,
} from '@better-effect/zf-process-rules';

const ASKED: readonly string[] = Object.freeze(['question', 'needs-a-person']);
const JOB_FORMS: readonly Readonly<RegExp>[] = Object.freeze([
  /^Finished: all [1-9]\d* sub-issues of this epic are closed\.(?:\n- (?:[\w-]+\/[\w.-]+)?#[1-9]\d* \((?:completed|not planned|duplicate)\))+$/u,
  /^All [1-9]\d* sub-issues of this issue are closed, and it still has a stage\. The job close-finished leaves it open\.$/u,
  /^All [1-9]\d* sub-issues of this epic are closed\. The job close-finished leaves it open for a person\.\nOpen: `[^`\n]{1,200}`$/u,
  /^All [1-9]\d* sub-issues of this epic are closed, and open issues stand below them\. The job close-finished leaves it open for a person\.\nBelow: (?:[\w-]+\/[\w.-]+)?#[1-9]\d* \([1-9]\d*\)(?:, (?:[\w-]+\/[\w.-]+)?#[1-9]\d* \([1-9]\d*\))*$/u,
  /^(?:(?:Verified|Not needed): https:\/\/\S+|Follow-up filed: #\d+)$/u,
  /^Happened: .+\n(?:Head: [0-9a-f]{40}\nCheck:(?: \S+)?|Commit: [0-9a-f]{40}\nLine \d+ of .+)$/u,
]);
const SENTENCES: Readonly<RegExp> = Object.freeze(
  /\n\s*\n|\n(?=\s*(?:[|>]|(?:[-*]|#{1,6}|\d+[.)])\s))|(?<=[.!?])(?<!\b(?:[eE]\.g|[iI]\.e|etc|cf|vs|incl|approx|[nN]o|Mrs?|Ms|Dr|\p{Lu})\.)\s(?!\s*\p{Ll})/u,
);
const ANSWER_MAX = 2000;
const LIST_SIGN: Readonly<RegExp> = Object.freeze(/^\s*(?:(?:[-*+]|\d+[.)])\s+)?/u);
const REASONS: Readonly<RegExp> = Object.freeze(/\bnot (?:planned|needed)\b/iu);
const OPEN: Readonly<RegExp> = Object.freeze(/\bopen\b/iu);
const KEEP: Readonly<RegExp> = Object.freeze(
  /\b(?:keeps?|kept|leav(?:e|es|ing)|left|stay\w*|remain\w*|holds?)\b/iu,
);
const CLOSE: Readonly<RegExp> = Object.freeze(/\bclos(?:e|es|ed|ing|ure)\b/iu);
const NOT_NOW: Readonly<RegExp> = Object.freeze(
  /\b(?:not|cannot|cant|dont|never|nobody|until|till|unless|before|hold|wait(?!:owner\b))\b|n['’]t\b/iu,
);

const PERSON: Readonly<RegExp> = Object.freeze(
  /(?<!wait:)(?<!\w)(?:only|owner|person|myself|by\s+hand)\b/iu,
);
const WHO_CLOSES: Readonly<RegExp> = Object.freeze(
  /^[^\p{L}\n]*who closes (?:it|this issue|this event)\b[^\p{L}\n]*\s+/imu,
);
const PULL_CLOSE: Readonly<RegExp> = Object.freeze(
  /\bclose (?:PR #\d+ and open it again|and reopen the PR)\b/iu,
);

const SWEEP_CLOSES: Readonly<RegExp> = Object.freeze(
  /^(?:(?:Who closes it: )?(?:the sweep closes (?:it|this issue)|this issue closes by itself)|Who closes it: the sweep,?) when the (?:check|command|check command)(?: below)? (?:says|prints|gives the result) (["`])(?:happened|completed|finished|true)\1\.$/iu,
);
const EVENT_CLOSES: readonly Readonly<RegExp>[] = Object.freeze([
  SWEEP_CLOSES,
  /^A person can (?:close it too|also close it after CI finished on the head)\.$/u,
]);
const EVENT_HOLDS: Readonly<RegExp> = Object.freeze(
  /(?<!wait:)(?<!\w)(?:owner|person|confirm\w*|wait(?!:owner\b))\b/iu,
);

export type Hold = 'question' | 'text' | 'sentence' | 'touched';

function isAsked({ body }: TrackerComment): boolean {
  const key = markerKeyOfLine(firstLineOf(body));
  return key !== undefined && ASKED.includes(key);
}

function isExactForm({ body }: TrackerComment): boolean {
  const text = withoutFooter(body);
  return isRunLine(text) || JOB_FORMS.some((form) => form.test(text));
}

function readings(text: string): string[] {
  const raw = text.replaceAll(/\r\n?/gu, '\n');
  const apostrophe = raw.replaceAll(/&(?:#(?:0*39|x0*27|8217|x2019)|apos|[lr]squo);/giu, "'");
  const contraction = raw.replaceAll(/n(?:&[a-z0-9#]+;|(?:ʼ|[^\p{L}\s]){1,2})t\b/giu, "n't");
  return [raw, apostrophe, contraction];
}

function unmarked(text: string): string {
  return text
    .replaceAll(/<br\s*\/?>/giu, ' ')
    .replaceAll(/^ *(?:> *)+/gmu, '')
    .replaceAll(/&(?:nbsp|#0*160|#x0*a0);/giu, ' ')
    .replaceAll(/&(?:#(?:x[\da-f]+|\d+)|[a-z]+);/giu, '')
    .replaceAll(/<[^<>\n]*>|[*_~\p{Cf}]/gu, '')
    .replaceAll(/:\s*\n\s*/gu, ': ');
}

function answersOf(plain: string): string[] {
  const asked = plain.replaceAll('?', '?\n');
  return [...asked.matchAll(/[^\n]+/gu)].flatMap(({ 0: line, index }) => {
    if (!CLOSE.test(line) || /[.!]\s*$/u.test(line)) return [];
    const rest = asked
      .slice(index + line.length, index + line.length + ANSWER_MAX)
      .replace(LIST_SIGN, '');
    const end = rest.search(SENTENCES);
    return [`${line.trim()} ${(end === -1 ? rest : rest.slice(0, end)).trim()}`];
  });
}

function sentencesOf(text: string): string[] {
  return readings(text)
    .flatMap((raw) => {
      const plain = unmarked(raw);
      return [...raw.split(SENTENCES), ...plain.split(SENTENCES), ...answersOf(plain)];
    })
    .map((said) => said.replace(REASONS, ''));
}

const keepsOpen = (said: string): boolean => OPEN.test(said) && KEEP.test(said);

export function saysKeepOpen(text: string): boolean {
  return sentencesOf(text).some(
    (said) => keepsOpen(said) || (CLOSE.test(said) && (NOT_NOW.test(said) || PERSON.test(said))),
  );
}

const isKnown = (said: string, known: readonly Readonly<RegExp>[]): boolean =>
  known.some((form) => form.test(said));

export function speaksOfClose(text: string, known: readonly Readonly<RegExp>[]): boolean {
  return sentencesOf(text).some(
    (said) => keepsOpen(said) || (CLOSE.test(said) && !isKnown(said, known)),
  );
}

function eventText(body: string): string {
  return body.split(PULL_CLOSE).join('').split(WHO_CLOSES).join('\n\nWho closes it: ');
}

export function leavesCloseToSweep(body: string): boolean {
  const clear = eventText(clearLinesOf(body).join('\n'));
  if (!clear.split(SENTENCES).some((one) => SWEEP_CLOSES.test(one))) return false;
  const own = eventText(body);
  const holds = sentencesOf(own).some(
    (one) => EVENT_HOLDS.test(one) && !isKnown(one, EVENT_CLOSES),
  );
  return !holds && !speaksOfClose(own, EVENT_CLOSES);
}

export function holdOf(
  comments: readonly TrackerComment[],
  verdict?: Pick<TrackerComment, 'url' | 'createdAt'>,
): Hold | undefined {
  const trusted = comments.filter((comment) => comment.trusted);
  if (trusted.some(isAsked)) return 'question';
  const from = Date.parse(verdict?.createdAt ?? '1970-01-01');
  const isLeft = (comment: TrackerComment): boolean => {
    const { url, createdAt, updatedAt } = comment;
    if (url === verdict?.url) return updatedAt !== createdAt;
    return !(Date.parse(touchedAt(comment)) < from) && !isExactForm(comment);
  };
  if (trusted.some(isLeft)) return 'text';
  if (verdict === undefined) return undefined;
  const approval = trusted.find(({ url }) => url === verdict.url);
  if (
    approval?.createdAt !== verdict.createdAt ||
    markerKeyOfLine(firstLineOf(approval.body)) !== 'verdict-approved'
  )
    return 'text';
  return saysKeepOpen(approval.body) ? 'sentence' : undefined;
}
