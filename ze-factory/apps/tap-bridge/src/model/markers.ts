interface MarkerRow {
  readonly start: string;
  readonly text: string;
}

const ROWS: readonly MarkerRow[] = Object.freeze(
  [
    {
      start: 'PLAN READY',
      text: 'The plan is ready[ (round {round})][, written by {planner}][ with {model}].',
    },
    {
      start: 'RED READY',
      text: 'The failing tests are ready[ (round {round})][, written by {worker}][ with {model}].',
    },
    {
      start: 'GREEN READY',
      text: 'The code is ready[ (round {round})][, written by {worker}][ with {model}].',
    },
    { start: 'RED CARRIED', text: 'The approved tests were carried over.' },
    { start: 'VERDICT: APPROVED', text: 'The reviewer approved it.' },
    { start: 'VERDICT: CHANGES', text: 'The reviewer asked for changes.' },
    {
      start: 'REVIEW GRANT',
      text: 'A reviewer of a lower level was allowed[: {reviewer}][ with {model}].',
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

function fieldsOf(line: string): Readonly<Record<string, string>> {
  const found = [...line.matchAll(new RegExp(FIELD_SOURCE, 'gu'))];
  return Object.fromEntries(
    found.map((match) => {
      const value = (match[2] ?? '').replaceAll('"', '').replace(/[:,.;]+$/u, '');
      return [match[1] ?? '', value.split('/').at(-1) ?? value];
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
