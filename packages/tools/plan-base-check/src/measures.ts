import type { Plan } from '@better-effect/tools-plan-readers';

export interface MainFacts {
  readonly tracked: ReadonlySet<string>;
  readonly targets: ReadonlyMap<string, ReadonlySet<string>>;
  readonly sharedTargets: ReadonlySet<string>;
  readonly scripts: ReadonlySet<string>;
  readonly testIds: ReadonlyMap<string, readonly string[]>;
  readonly decisions: string;
}

export interface Criterion {
  readonly name: string;
  readonly isNumbered: boolean;
  readonly text: string;
}

const HEADING: Readonly<RegExp> = Object.freeze(/^(#{2,6})\s+(.*)$/);
const FENCE: Readonly<RegExp> = Object.freeze(/^\s*(?:```|~~~)/);
const CRITERIA_TITLE: Readonly<RegExp> = Object.freeze(/^\P{L}*acceptance criteria\b/iu);
const OWN_NAME: Readonly<RegExp> = Object.freeze(/^\W*((?:AC|criterion) ?\d+|[A-Z]+-\d+)\b/i);
const GIVEN: Readonly<RegExp> = Object.freeze(/\bgiven\b/i);
const ITEM: Readonly<RegExp> = Object.freeze(/^ ?(?:(\d+)[.)]|[-*])\s+(.*)$/);
const LEFT_OUT: Readonly<RegExp> = Object.freeze(
  /^(?:\*\*)?(?:\((?:moved|removed)|moved|removed|~~|old\b|criterion \d+, old\b)/i,
);
const WORDS: readonly string[] = Object.freeze(['Given', 'When', 'Then']);
const NAME_LENGTH = 40;
const FILE_PATH: Readonly<RegExp> = Object.freeze(/^[\w@.-]+(?:\/[\w@.-]+)+\.[A-Za-z0-9]+$/);
const TARGET: Readonly<RegExp> = Object.freeze(/^([a-z][a-z0-9-]*):([a-z][a-z0-9-]*)(?::[a-z]+)?$/);
const LINE_SUFFIX: Readonly<RegExp> = Object.freeze(/:\d+(?:-\d+)?$/);
const BUILT: Readonly<RegExp> = Object.freeze(/(?:^|\/)(?:dist|node_modules|out-tsc)\//);
const NOT_TODAY: Readonly<RegExp> = Object.freeze(
  /\b(?:old|historical|new|creat\w*|add(?:s|ed)?|mov\w*|renam\w*|remov\w*|delet\w*|generat\w*|gone|no longer|does not exist|not on main|on the branch)\b/i,
);
const OPEN_ID: Readonly<RegExp> = Object.freeze(/\[(?:[A-Z][A-Z0-9-]*-(?:n+|x+|N+|X+|\?+)|new)\]/);
const LEDGER_ID: Readonly<RegExp> = Object.freeze(/^(?:B|DL)-/);
const DECISION_ROW: Readonly<RegExp> = Object.freeze(/^\| (DL-\d+) \|/);

export function unfenced(text: string): readonly string[] {
  const kept: string[] = [];
  let isFenced = false;
  for (const line of text.split(/\r?\n/)) {
    if (FENCE.test(line)) isFenced = !isFenced;
    else if (!isFenced) kept.push(line);
  }
  return kept;
}

export function criteriaOf(text: string): readonly Criterion[] {
  const found: { number: string | undefined; lines: string[] }[] = [];
  let isInside = false;
  for (const line of unfenced(text)) {
    const title = HEADING.exec(line)?.[2];
    if (title !== undefined) {
      isInside = CRITERIA_TITLE.test(title);
      continue;
    }
    if (!isInside) continue;
    const item = ITEM.exec(line);
    if (item === null) found.at(-1)?.lines.push(line);
    else found.push({ number: item[1], lines: [item[2] ?? ''] });
  }
  const items = found.map(({ number, lines }) => ({ number, text: lines.join(' ').trim() }));
  const hasNumbers = items.some(({ number }) => number !== undefined);
  return items
    .filter(({ number, text: whole }) => number !== undefined || (!hasNumbers && GIVEN.test(whole)))
    .map(({ number, text: whole }) => {
      const name = number ?? OWN_NAME.exec(whole)?.[1];
      return {
        name: name ?? `"${whole.slice(0, NAME_LENGTH)}"`,
        isNumbered: name !== undefined,
        text: whole,
      };
    });
}

function namesLine(names: readonly string[], what: string): readonly string[] {
  if (names.length === 0) return [];
  return [
    names.length === 1
      ? `criterion ${names.join('')} has no ${what}`
      : `criteria ${names.join(', ')} have no ${what}`,
  ];
}

function criterionLines(text: string): readonly string[] {
  const live = criteriaOf(text).filter((criterion) => !LEFT_OUT.test(criterion.text));
  const without = (word: string): readonly string[] =>
    live
      .filter((criterion) => !new RegExp(`\\b${word}\\b`, 'i').test(criterion.text))
      .map(({ name }) => name);
  return [
    ...namesLine(
      live.filter(({ isNumbered }) => !isNumbered).map(({ name }) => name),
      'number',
    ),
    ...WORDS.flatMap((word) => namesLine(without(word.toLowerCase()), word)),
  ];
}

export function wordsInCode(line: string): readonly string[] {
  return [...line.matchAll(/`([^`]+)`/g)].flatMap((found) => (found[1] ?? '').split(/\s+/));
}

function pathsIn(line: string): readonly string[] {
  return wordsInCode(line)
    .map((word) => word.replace(LINE_SUFFIX, ''))
    .filter((word) => FILE_PATH.test(word));
}

function isNotToday(line: string): boolean {
  return NOT_TODAY.test(line.replaceAll(/`[^`]+`/g, ''));
}

function pathLines(text: string, plan: Plan, facts: MainFacts): readonly string[] {
  const roots = new Set([...facts.tracked].map((file) => file.split('/')[0] ?? ''));
  const lines = unfenced(text);
  const planned = new Set([
    ...plan.listed,
    ...lines.filter((line) => isNotToday(line)).flatMap((line) => pathsIn(line)),
  ]);
  return lines
    .flatMap((line) => pathsIn(line))
    .filter((file) => roots.has(file.split('/')[0] ?? ''))
    .filter((file) => !facts.tracked.has(file) && !planned.has(file) && !BUILT.test(file))
    .map((file) => `the path ${file} is not on main`);
}

function targetLines(text: string, plan: Plan, facts: MainFacts): readonly string[] {
  if (plan.listed.some((file) => file.endsWith('project.json'))) return [];
  return unfenced(text)
    .filter((line) => !isNotToday(line))
    .flatMap((line) => wordsInCode(line))
    .filter((word) => !facts.scripts.has(word))
    .flatMap((word) => {
      const [, project = '', target = ''] = TARGET.exec(word) ?? [];
      const known = facts.targets.get(project);
      if (known === undefined || known.has(target) || facts.sharedTargets.has(target)) return [];
      return [`the project ${project} has no target ${target}`];
    });
}

function titlesOf(text: string): readonly string[] {
  return [...text.matchAll(/\bit(?:\.\w+(?:\([^)]*\))?)*\(\s*(['"`])((?:(?!\1).)*)/g)].map(
    (found) => found[2] ?? '',
  );
}

export function plannedIdsOf(text: string): readonly string[] {
  const ids = titlesOf(text).flatMap((title) =>
    [...title.matchAll(/\[([A-Z][A-Z0-9-]*-\d+[A-Z]?)\]/g)].map((found) => found[1] ?? ''),
  );
  return [...new Set(ids)].filter((id) => !LEDGER_ID.test(id));
}

function idLines(text: string, plan: Plan, facts: MainFacts): readonly string[] {
  const titles = titlesOf(text);
  const used = plannedIdsOf(text).flatMap((id) => {
    const files = facts.testIds.get(id) ?? [];
    const other = files.find((file) => !plan.listed.includes(file));
    return other === undefined ? [] : [`the test id [${id}] is in use in ${other}`];
  });
  const open = titles
    .filter((title) => OPEN_ID.test(title))
    .map((title) => `the case title "${title.slice(0, NAME_LENGTH)}" has no final test id`);
  return [...used, ...open];
}

function decisionsIn(text: string): readonly string[] {
  return text.match(/\bDL-\d+\b/g) ?? [];
}

function decisionLines(text: string, facts: MainFacts): readonly string[] {
  const named = new Set(decisionsIn(text));
  return facts.decisions.split('\n').flatMap((line) => {
    const newer = DECISION_ROW.exec(line)?.[1];
    if (newer === undefined || named.has(newer)) return [];
    const older = [
      ...line.matchAll(/\b(?:replaces|supersedes)\s+((?:(?:and|,)?\s*DL-\d+)+)/gi),
    ].flatMap((found) => decisionsIn(found[1] ?? ''));
    return older
      .filter((id) => named.has(id))
      .map((id) => `${id} is replaced by ${newer}, which the plan does not name`);
  });
}

export function measureLines(text: string, plan: Plan, facts: MainFacts): readonly string[] {
  return [
    ...new Set([
      ...criterionLines(text),
      ...pathLines(text, plan, facts),
      ...targetLines(text, plan, facts),
      ...idLines(text, plan, facts),
      ...decisionLines(text, facts),
    ]),
  ];
}
