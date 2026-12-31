interface MarkerRow {
  readonly start: string;
  readonly text: string;
}

const ROWS: readonly MarkerRow[] = Object.freeze(
  [
    {
      start: 'PLAN READY',
      text: 'The plan is ready[ (round {round})].',
    },
    {
      start: 'RED READY',
      text: 'The failing tests are ready[ (round {round})].',
    },
    {
      start: 'GREEN READY',
      text: 'The code is ready[ (round {round})].',
    },
    { start: 'RED CARRIED', text: 'The approved tests were carried over.' },
    { start: 'VERDICT: APPROVED', text: 'The reviewer approved it.' },
    { start: 'VERDICT: CHANGES', text: 'The reviewer asked for changes.' },
    {
      start: 'REVIEW GRANT',
      text: 'A reviewer of a lower level was allowed.',
    },
    { start: 'PLAN GAP', text: 'The plan misses files[: {rest}].' },
    { start: 'PLAN FILES ADDED', text: 'Files were added to the plan[: {rest}].' },
    { start: 'PLAN AMENDMENT', text: 'The plan was changed.' },
    { start: 'AC REWORD', text: 'A criterion of the plan was reworded.' },
    {
      start: 'DISPUTE ACCEPTED',
      text: 'The dispute about a test was accepted. The test was repaired.',
    },
    { start: 'DISPUTE REJECTED', text: 'The dispute about a test was rejected. The test stays.' },
    { start: 'DISPUTE', text: 'The worker says that a test is wrong[ (round {round})].' },
    { start: 'FROZEN LINE MISSING', text: 'The PR body does not name the frozen tests.' },
    { start: 'CI RED', text: 'A check failed[: {rest}].' },
    { start: 'MERGE CONFLICT', text: 'The branch has a merge conflict.' },
    { start: 'NOT READY', text: 'It is not ready for the merge[: {rest}].' },
    { start: 'QUEUED', text: 'It is in the merge queue.' },
    { start: 'QUEUE RETRY', text: 'The merge queue tries it again[: {rest}].' },
    { start: 'QUEUE EJECTED', text: 'The merge queue put it out[: {rest}].' },
    { start: 'MERGE CHECK FAILED', text: 'A check of the merge failed[: {rest}].' },
    { start: 'MERGE WITHDRAWN', text: 'The merge was withdrawn[: {rest}].' },
    { start: 'READY FOR OWNER MERGE', text: 'It is ready. The owner must merge it.' },
    { start: 'VERIFIED', text: 'It was checked on main with no findings.' },
    {
      start: 'PICK',
      text: 'A model picked option {option}[ with {confidence} confidence][: {rest}].',
    },
    { start: 'DECIDED BY MODELS', text: 'The models decided[: option {option}].' },
    { start: 'MODELS DISAGREE', text: 'The models disagree[: {rest}].' },
    { start: 'APPROVED BY A PERSON', text: 'A person approved the decision.' },
    { start: 'REJECTED BY A PERSON', text: 'A person rejected the decision[: {rest}].' },
    { start: 'QUESTION', text: 'A question waits for the owner[: {rest}].' },
    { start: 'NEEDS-HUMAN', text: 'It needs a person.' },
    { start: 'ANSWER', text: 'The owner answered[: {rest}].' },
    { start: 'SETTLED', text: 'A rule settled it[: {rest}].' },
    { start: 'ADOPTED PR', text: 'A PR was adopted[: {rest}].' },
    { start: 'SYNC RETURN', text: 'The sync of the specs sent it back[: {rest}].' },
    { start: 'SYNC', text: 'A spec changed[: {rest}].' },
  ].map((row) => Object.freeze(row)),
);

const HIDDEN: readonly string[] = Object.freeze([
  'CLAIM',
  'RELEASED',
  'TRACE',
  'CONTRIBUTE',
  'JOB LEASE',
  'PASS',
  'WATCHDOG',
  'POLISH',
]);
const MARKER_START: Readonly<RegExp> = Object.freeze(/^[A-Z][A-Z0-9]+\b/u);
const QUESTION_START: Readonly<RegExp> = Object.freeze(/^Q\d+:/u);
const FIELD_SOURCE = '([a-z][a-z-]*)=("[^"]*"|\\S+)';
const SEGMENT_SOURCE = '\\[([^\\]]*)\\]';
const PLACE_SOURCE = '\\{([a-z-]+)\\}';

export function fieldsOf(line: string): Readonly<Record<string, string>> {
  const found = [...line.matchAll(new RegExp(FIELD_SOURCE, 'gu'))];
  return Object.fromEntries(
    found.map((match) => {
      const value = (match[2] ?? '').replaceAll('"', '').replace(/[:,.;]+$/u, '');
      return [match[1] ?? '', value];
    }),
  );
}

function restOf(line: string, start: string): string {
  const tail = line.slice(start.length).replaceAll(new RegExp(FIELD_SOURCE, 'gu'), ' ');
  return tail
    .replace(/^[^:—]*\)\s*:/u, '')
    .replace(/^[\s:—-]+/u, '')
    .replaceAll(/\s+/gu, ' ')
    .trim();
}

function filled(text: string, values: Readonly<Record<string, string>>): string | undefined {
  const keys = [...text.matchAll(new RegExp(PLACE_SOURCE, 'gu'))].map((match) => match[1] ?? '');
  if (keys.some((key) => (values[key] ?? '') === '')) return undefined;
  return text.replaceAll(
    new RegExp(PLACE_SOURCE, 'gu'),
    (_whole, key: string) => values[key] ?? '',
  );
}

function sentenceOf(row: MarkerRow, line: string): string {
  const values = { ...fieldsOf(line), rest: restOf(line, row.start) };
  const whole = row.text.replaceAll(
    new RegExp(SEGMENT_SOURCE, 'gu'),
    (_whole, part: string) => filled(part, values) ?? '',
  );
  return filled(whole, values) ?? line;
}

export function markerText(first: string): string | undefined {
  const line = first.replace(/^#+\s*/u, '').trim();
  if (QUESTION_START.test(line)) return `A question waits for the owner: ${line}`;
  if (!MARKER_START.test(line) || HIDDEN.some((word) => line.startsWith(word))) return undefined;
  const row = ROWS.find((known) => line.startsWith(known.start));
  return row === undefined ? line : sentenceOf(row, line);
}

export interface Maker {
  readonly worker: string | undefined;
  readonly model: string | undefined;
}

const MAKER_KEYS: readonly string[] = Object.freeze(['worker', 'planner', 'reviewer']);
const CLAIM_START = 'CLAIM ';

export function makerOf(first: string): Maker {
  const fields = fieldsOf(first);
  const key = MAKER_KEYS.find((name) => (fields[name] ?? '') !== '');
  return { worker: key === undefined ? undefined : fields[key], model: fields['model'] };
}

export function isClaim(first: string): boolean {
  return first.startsWith(CLAIM_START);
}

export function byText(maker: Maker, login: string): string {
  const parts = (maker.worker ?? '').split('/').filter((part) => part !== '');
  const slot = parts.at(-1);
  if (slot === undefined) return login === '' ? '' : `by a runner of ${login}`;
  const model = (maker.model ?? '') === '' ? '' : ` (${maker.model ?? ''})`;
  const machine = parts.length >= 3 ? ` on ${parts.at(-2) ?? ''}` : '';
  const owner = login === '' ? '' : `, a runner of ${login}`;
  return `by ${slot}${model}${machine}${owner}`;
}

export interface Run {
  readonly maker: Maker;
  readonly issue: number | undefined;
  readonly stage: string | undefined;
  readonly told: string;
  readonly cost: string | undefined;
  readonly time: string | undefined;
}

const TRACE_START = 'TRACE ';
const MILLION = 1_000_000;
const THOUSAND = 1000;
const MINUTE = 60;
const OUTCOMES: Readonly<Record<string, string>> = Object.freeze({
  completed: 'finished the work',
  'handed-off': 'did its part and handed the work on',
  blocked: 'stopped, because the work is blocked',
  paused: 'paused the work',
  failed: 'failed',
  'ownership-lost': 'lost the claim of the work',
  stopped: 'was stopped',
});

function tokensOf(value: string | undefined): string {
  const count = Number(value);
  if (value === undefined || !Number.isFinite(count)) return 'tokens unknown';
  if (count >= MILLION) return `${(count / MILLION).toFixed(1)}M tokens`;
  return count >= THOUSAND
    ? `${String(Math.round(count / THOUSAND))}k tokens`
    : `${String(count)} tokens`;
}

function costOf(value: string | undefined): string {
  const cost = Number(value);
  if (value === 'unpriced') return 'no price for this model';
  return value === undefined || !Number.isFinite(cost) ? 'cost unknown' : `$${cost.toFixed(2)}`;
}

function timeOf(value: string | undefined): readonly string[] {
  const seconds = Number(value);
  if (value === undefined || !Number.isFinite(seconds) || seconds <= 0) return [];
  return [
    seconds < MINUTE ? `${String(seconds)} s` : `${String(Math.round(seconds / MINUTE))} min`,
  ];
}

function usageOf(fields: Readonly<Record<string, string>>): string | undefined {
  const usage = [tokensOf(fields['tokens']), costOf(fields['cost'])];
  return usage.some((fact) => !fact.endsWith('unknown')) ? usage.join(', ') : undefined;
}

function outcomeOf(fields: Readonly<Record<string, string>>): string {
  const outcome = fields['outcome'] ?? 'unknown';
  const stage = fields['stage'] === undefined ? '' : ` (${fields['stage']})`;
  return `${OUTCOMES[outcome] ?? `ended its run: ${outcome}`}${stage}`;
}

export function runOf(first: string): Run | undefined {
  if (!first.startsWith(TRACE_START)) return undefined;
  const fields = fieldsOf(first);
  const issue = Number(fields['issue']);
  return {
    maker: makerOf(first),
    issue: Number.isInteger(issue) && issue > 0 ? issue : undefined,
    stage: fields['stage'],
    told: outcomeOf(fields),
    cost: usageOf(fields),
    time: timeOf(fields['agent-s']).at(0),
  };
}
