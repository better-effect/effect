import {
  emptyDoProblems,
  flowTagProblems,
  routeTitleProblems,
  stepNumberProblems,
} from './form-checks.ts';
import type { ProcessLayout } from './layout.ts';
import { section } from './sections.ts';
import {
  README,
  linksIn,
  under,
  textOf,
  jobPages,
  knowledgeFiles,
  responsibilityFiles,
  taskFiles,
  flowFiles,
  liveFiles,
  switchProblems,
  taskProblems,
  contractFields,
  flowLinks,
  cyclesOf,
  reachedFrom,
  allLinks,
  brokenLinks,
  brokenPaths,
  offFlow,
  formProblems,
  agentsProblems,
  actionsOnBothLevels,
  levelProblems,
  isCore,
  productNames,
  repositoryValues,
  unknownActions,
  missingSetupLinks,
  unknownFacts,
  duplicateKeys,
} from './process-pages.ts';
import type { ProcessPlaces, ProcessDocs } from './process-pages.ts';

export {
  README,
  linksIn,
  responsibilityFiles,
  flowFiles,
  liveFiles,
  switchProblems,
  taskProblems,
  cyclesOf,
};
export type { ProcessPlaces, ProcessDocs };

export function placesOf(layout: ProcessLayout): ProcessPlaces {
  const { folder } = layout;
  const knowledge = `${folder}/common-knowledge`;
  const repository = `${folder}/repository`;
  const repositoryConfig = `${repository}/config`;
  return Object.freeze({
    ...layout,
    tasks: `${folder}/tasks`,
    routes: `${folder}/routes`,
    responsibilities: `${folder}/responsibilities`,
    knowledge,
    schemas: `${knowledge}/schemas`,
    setup: `${folder}/setup`,
    inbox: `${folder}/inbox`,
    repository,
    repositoryKnowledge: `${repository}/knowledge`,
    repositoryConfig,
    repositorySetup: `${repository}/setup`,
    repositorySteps: `${repository}/steps`,
    repositoryResponsibilities: `${repository}/responsibilities`,
    repositoryName: `${repositoryConfig}/repository.md`,
  });
}

const EXTENSION_TOPICS: readonly string[] = Object.freeze([
  'checks',
  'code',
  'migration',
  'naming',
  'planning',
  'questions',
  'review',
  'scope',
  'sources',
  'stubs',
  'tracker',
]);
export const extensionKnowledge = (places: ProcessPlaces): readonly string[] =>
  EXTENSION_TOPICS.map((topic) => `${places.repositoryKnowledge}/${topic}.md`);
export const extensionSteps = (places: ProcessPlaces): ReadonlyMap<string, string | undefined> => {
  const { repositorySteps: steps, responsibilities, routes } = places;
  return new Map([
    [`${steps}/plan.md`, `${responsibilities}/plan/check-the-size.md`],
    [`${steps}/red.md`, `${responsibilities}/red/add-the-stubs.md`],
    [`${steps}/red-review.md`, `${routes}/in-red-review-by-kind-of-work.md`],
    [`${steps}/green.md`, undefined],
    [`${steps}/code-review.md`, `${responsibilities}/code-review/review-security.md`],
  ]);
};
export const extensionPoints = (places: ProcessPlaces): readonly string[] => [
  ...extensionKnowledge(places),
  ...extensionSteps(places).keys(),
  places.repositoryName,
];

export const MAX_LINES = 400;
export const SECTION_ORDER: readonly string[] = Object.freeze([
  'when',
  'contract',
  'do',
  'do-not',
  'then',
  'knowledge',
]);
export const REQUIRED_SECTIONS: readonly string[] = Object.freeze(['when', 'do', 'then']);
export const CONTRACT_FIELDS: readonly string[] = Object.freeze([
  'inputs',
  'changes',
  'outputs',
  'invariants',
  'on-failure',
  'retry',
  'done-when',
  'judgment',
]);
export const CHANGE_KINDS: readonly string[] = Object.freeze([
  'artifact',
  'commit',
  'push',
  'merge',
  'pull-request',
  'pr-body-line',
  'marker',
  'verdict',
  'label',
  'dependency',
  'comment',
  'issue',
  'close',
]);
export const OUTPUT_KINDS: readonly string[] = Object.freeze([
  ...CHANGE_KINDS,
  'finding',
  'result',
  'report',
]);
const FIRST_WORDS: ReadonlyMap<string, readonly string[]> = new Map([
  ['changes', [...CHANGE_KINDS, 'none']],
  ['outputs', OUTPUT_KINDS],
  ['retry', ['read-back', 'stable-key']],
  ['judgment', ['model', 'person', 'none']],
]);

const HEADING = Object.freeze(/^#{2,} /u);

const SETUP_WORD = Object.freeze(
  /\b(?:T3|Codex|Claude|Gemini|Grok|DeepSeek|GLM|Luna|Sonnet|Opus|OpenAI|GitHub|Nx|pnpm|[Gg]it|Herdr|herdr-core|agent-director)\b|gpt-/u,
);
const DECISION_ID = Object.freeze(/\bDL-\d+\b/u);
const COMMAND = Object.freeze(
  /`(?:gh|pnpm|git|node|npm|npx) [^`]*`|^\s*(?:gh|pnpm|git|node|npm|npx) /mu,
);

const UNTAGGED_ACTION = Object.freeze(/`(?:tracker|vcs|build|sessions)\.[a-z-]+`/u);

export interface Check {
  readonly id: string;
  readonly title: string;
  readonly problems: readonly string[];
}

const firstWord = (item: string): string => item.split(/[\s:.,]/u)[0] ?? '';

export function contractProblems(file: string, text: string): readonly string[] {
  const body = section(text, 'contract');
  if (body === undefined) return [];
  const { fields, problems } = contractFields(file, body);
  const names = fields.map((field) => field.name);
  const changes = fields.find((field) => field.name === 'changes');
  const changed = changes?.items.some((item) => firstWord(item) !== 'none') ?? false;
  const second = text.indexOf('<contract>', text.indexOf('<contract>') + 1);
  return [
    ...problems,
    ...(second === -1 ? [] : [`${file}: the contract section is there twice`]),
    ...names
      .filter((name) => !CONTRACT_FIELDS.includes(name))
      .map((name) => `${file}: unknown contract field: ${name}`),
    ...[...new Set(names.filter((name, index) => names.indexOf(name) !== index))].map(
      (name) => `${file}: the contract field ${name} is there twice`,
    ),
    ...fields.flatMap((field) =>
      field.items
        .map(firstWord)
        .filter((word) => {
          const allowed = FIRST_WORDS.get(field.name);
          return allowed !== undefined && !allowed.includes(word);
        })
        .map((word) => `${file}: unknown ${field.name} kind: ${word}`),
    ),
    ...fields
      .filter((field) => field.items.length > 1 && field.items.map(firstWord).includes('none'))
      .map((field) => `${file}: the contract field ${field.name} holds none with other items`),
    ...fields
      .filter((field) => field.items.length === 0)
      .map((field) => `${file}: the contract field ${field.name} is empty`),
    ...(changed && !names.includes('retry')
      ? [`${file}: a file with a change gives no retry`]
      : []),
  ];
}

export function responsibilityProblems(file: string, text: string): readonly string[] {
  const found = SECTION_ORDER.filter((tag) => section(text, tag) !== undefined);
  const places = found.map((tag) => text.indexOf(`<${tag}>`));
  return [
    ...REQUIRED_SECTIONS.filter((tag) => !found.includes(tag)).map(
      (tag) => `${file}: no ${tag} tags`,
    ),
    ...(places.every((place, index) => index === 0 || place > (places[index - 1] ?? 0))
      ? []
      : [`${file}: the tags are out of order`]),
    ...text
      .split('\n')
      .filter((line) => HEADING.test(line))
      .map((line) => `${file}: heading in place of tags: ${line}`),
    ...contractProblems(file, text),
  ];
}

function looseFiles(docs: ProcessDocs, p: ProcessPlaces): readonly string[] {
  return [...docs.keys()]
    .filter((file) => file.startsWith(`${p.folder}/`))
    .filter((file) => !file.slice(p.folder.length + 1).includes('/'))
    .filter((file) => file !== `${p.folder}/${README}`)
    .map((file) => `${file} is not in a folder`)
    .concat(
      jobPages(docs, p, 'loose').map(
        (file) => `${file} is no task, responsibility or knowledge file of a job`,
      ),
    );
}

const lastStepOf = (text: string, p: ProcessPlaces): string | undefined =>
  linksIn(section(text, 'steps') ?? '', p).at(-1);

function extensionProblems(docs: ProcessDocs, p: ProcessPlaces): readonly string[] {
  const points = extensionPoints(p);
  const closed = [p.repositoryKnowledge, p.repositoryResponsibilities, p.repositorySteps];
  return [
    ...points
      .filter((file) => !docs.has(file))
      .map((file) => `${file} is missing: every repository provides it`),
    ...[...docs.keys()]
      .filter((file) => isCore(file, p))
      .flatMap((file) =>
        linksIn(textOf(docs, file), p)
          .filter((link) => closed.some((folder) => link.startsWith(`${folder}/`)))
          .filter((link) => !points.includes(link))
          .map((link) => `${file} names ${link}, which is no extension point`),
      ),
    ...[...extensionSteps(p)].flatMap(([file, next]) =>
      next === undefined || !docs.has(file) || lastStepOf(textOf(docs, file), p) === next
        ? []
        : [`${file} does not end with ${next}`],
    ),
  ];
}

export function checkProcessDocs(docs: ProcessDocs, p: ProcessPlaces): readonly Check[] {
  const links = allLinks(docs, p);
  const flow = new Map(
    flowFiles(docs, p).map((file) => [file, flowLinks(file, textOf(docs, file), p)]),
  );
  const reached = reachedFrom(p.entry, links);
  const points = extensionPoints(p);
  const knowledge = [...under(docs, p.knowledge), ...jobPages(docs, p, 'knowledge')].filter(
    (file) => !file.startsWith(`${p.schemas}/`),
  );
  const check = (id: string, title: string, problems: readonly string[]): Check => ({
    id,
    title,
    problems,
  });
  return [
    check('links', 'every link names a file that exists', brokenLinks(docs, p)),
    check('paths', 'every path of the folder names a file or a folder', brokenPaths(docs, p)),
    check(
      'agents',
      `${p.entry} is one switch, and every line names a task`,
      agentsProblems(docs, p),
    ),
    check(
      'routes',
      'every route is one switch that ends with the default',
      under(docs, p.routes).flatMap((file) => [
        ...routeTitleProblems(file, textOf(docs, file)),
        ...switchProblems(file, textOf(docs, file)),
      ]),
    ),
    check(
      'tasks',
      'every task is one numbered list inside the steps tags',
      taskFiles(docs, p).flatMap((file) => [
        ...taskProblems(file, textOf(docs, file)),
        ...stepNumberProblems(file, textOf(docs, file)),
      ]),
    ),
    check(
      'responsibilities',
      'every responsibility has the tags when, do and then, in order, and no heading',
      responsibilityFiles(docs, p).flatMap((file) => [
        ...responsibilityProblems(file, textOf(docs, file)),
        ...emptyDoProblems(file, textOf(docs, file)),
      ]),
    ),
    check(
      'knowledge',
      'no knowledge file has the tags when, do or then',
      knowledgeFiles(docs, p).flatMap((file) => flowTagProblems(file, textOf(docs, file))),
    ),
    check(
      'form',
      'every live file has one title, no table and a lower-case name',
      formProblems(docs, p),
    ),
    check(
      'length',
      'no file is longer than the line limit',
      [...docs.keys()]
        .filter((file) => textOf(docs, file).split('\n').length > MAX_LINES + 1)
        .map((file) => `${file} has more than ${String(MAX_LINES)} lines`),
    ),
    check('folders', `${p.folder} holds one README and folders`, looseFiles(docs, p)),
    check('flow-cycles', 'no flow has a cycle', cyclesOf(flow)),
    check(
      'off-flow',
      `steps, switches and then sections lead from ${p.entry} to every task, route and responsibility`,
      offFlow(docs, p, flow),
    ),
    check('link-cycles', 'no chain of links leads back to its start', cyclesOf(links)),
    check(
      'dead-files',
      `links from ${p.entry} reach every live file`,
      liveFiles(docs, p)
        .filter((file) => !reached.has(file) && !points.includes(file))
        .map((file) => `${file} is dead`),
    ),
    check(
      'setup-words',
      'only a setup file names a product or a model',
      liveFiles(docs, p)
        .filter((file) => !file.startsWith(`${p.setup}/`) && !file.startsWith(`${p.repository}/`))
        .filter((file) => SETUP_WORD.test(textOf(docs, file)))
        .map((file) => `${file} names a product or a model`),
    ),
    check(
      'decision-ids',
      'no process file outside the inbox holds a decision id',
      [...docs.keys()]
        .filter((file) => !file.startsWith(`${p.inbox}/`))
        .filter((file) => DECISION_ID.test(textOf(docs, file)))
        .map((file) => `${file} holds a decision id`),
    ),
    check(
      'commands',
      'no knowledge file holds a command of a tool',
      knowledge
        .filter((file) => COMMAND.test(textOf(docs, file)))
        .map((file) => `${file} holds a command`),
    ),
    check('actions', 'every named action is defined in a setup file', unknownActions(docs, p)),
    check('action-levels', 'an action is defined on one level only', actionsOnBothLevels(docs, p)),
    check(
      'levels',
      'a setup file names no file of the repository level but its config',
      levelProblems(docs, p),
    ),
    check(
      'repository-values',
      'no file holds an issue number, a question id or a date, and only the repository level names a model or a slot',
      [...repositoryValues(docs, p), ...productNames(docs, p)],
    ),
    check(
      'extension-points',
      'the core names the repository level only at its extension points, and each one exists',
      extensionProblems(docs, p),
    ),
    check('keys', 'a key is unique in its file', duplicateKeys(docs, p)),
    check('facts', 'every named fact is an entry of a knowledge file', unknownFacts(docs, p)),
    check(
      'untagged-actions',
      'every action name is inside an action tag',
      liveFiles(docs, p)
        .filter((file) => UNTAGGED_ACTION.test(textOf(docs, file)))
        .map((file) => `${file} names an action without the tag`),
    ),
    check(
      'setup-links',
      'a knowledge file that names an action lists the setup file of its tool',
      missingSetupLinks(docs, p),
    ),
  ];
}
