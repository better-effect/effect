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
  /^(?:(?:Verified|Not needed): https:\/\/\S+|Follow-up filed: #\d+)$/u,
  /^Happened: .+\n(?:Head: [0-9a-f]{40}\nCheck:(?: \S+)?|Commit: [0-9a-f]{40}\nLine \d+ of .+)$/u,
]);
const SENTENCES: Readonly<RegExp> = Object.freeze(
  /\n\s*\n|\n(?=\s*(?:[-*|#>]|\d+[.)]\s))|(?<=[.!?;])\s/u,
);
const REASONS: Readonly<RegExp> = Object.freeze(/\bnot (?:planned|needed)\b/iu);
const OPEN: Readonly<RegExp> = Object.freeze(/\bopen\b/iu);
const KEEP: Readonly<RegExp> = Object.freeze(
  /\b(?:keep|kept|leav(?:e|es|ing)|left|stay\w*|remain\w*|hold)\b/iu,
);
const CLOSE: Readonly<RegExp> = Object.freeze(/\bclos(?:e|es|ed|ing|ure)\b/iu);
const NOT_NOW: Readonly<RegExp> = Object.freeze(
  /\b(?:not|never|until|till|unless|before|hold|wait(?!:))\b|n['’]t\b/iu,
);

const PERSON: Readonly<RegExp> = Object.freeze(
  /(?<![\w:])(?:only|owner|person|myself|by hand)\b/iu,
);
const WHO_CLOSES: Readonly<RegExp> = Object.freeze(
  /^[^\p{L}\n]*who closes (?:it|this issue|this event)\b[^\p{L}\n]*\s+/imu,
);
const PULL_CLOSE: Readonly<RegExp> = Object.freeze(
  /\bclose (?:PR #\d+ and open it again|and reopen the PR)\b/iu,
);

const SWEEP_CLOSES: Readonly<RegExp> = Object.freeze(
  /^(?:Who closes it: )?(?:the sweep(?: closes (?:it|this issue))?,?|this issue closes by itself) when the (?:check|command|check command)(?: below)? (?:says|prints|gives the result) (["`])(?:happened|completed|finished|true)\1\.$/iu,
);
const EVENT_CLOSES: readonly Readonly<RegExp>[] = Object.freeze([
  SWEEP_CLOSES,
  /^A person can(?: also)? close it(?: too| after CI finished on the head)\.$/u,
]);
const EVENT_HOLDS: Readonly<RegExp> = Object.freeze(
  /(?<![\w:])(?:owner|person|confirm\w*|wait(?!:))\b/iu,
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

const sentencesOf = (text: string): readonly string[] =>
  text
    .replaceAll('\r', '')
    .split(SENTENCES)
    .map((sentence) => sentence.replace(REASONS, ''));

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

export function leavesCloseToSweep(body: string): boolean {
  const own = body
    .replaceAll('\r', '')
    .replaceAll(/<!--.*?(?:-->|$)/gmu, '')
    .split(PULL_CLOSE)
    .join('')
    .split(WHO_CLOSES)
    .join('\n\nWho closes it: ');
  const said = sentencesOf(own);
  const holds = said.some((one) => EVENT_HOLDS.test(one) && !isKnown(one, EVENT_CLOSES));
  return said.some((one) => SWEEP_CLOSES.test(one)) && !holds && !speaksOfClose(own, EVENT_CLOSES);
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
  const verdictBody = trusted.find(({ url }) => url === verdict?.url)?.body ?? '';
  return saysKeepOpen(verdictBody) ? 'sentence' : undefined;
}
