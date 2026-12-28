import path from 'node:path';
import {
  emptyDoProblems,
  flowTagProblems,
  isPlaceholder,
  nameProblems,
  pathProblems,
  routeTitleProblems,
  stepNumberProblems,
  tableProblems,
  titleProblems,
} from './form-checks.ts';
import { escaped, isTaskPage, JOB_DOCS, jobPageKind, pagePattern } from './layout.ts';
import type { JobPageKind, ProcessLayout } from './layout.ts';
import { section } from './sections.ts';

export interface ProcessPlaces extends ProcessLayout {
  readonly tasks: string;
  readonly routes: string;
  readonly responsibilities: string;
  readonly knowledge: string;
  readonly schemas: string;
  readonly setup: string;
  readonly inbox: string;
  readonly repository: string;
  readonly repositoryKnowledge: string;
  readonly repositoryConfig: string;
  readonly repositorySetup: string;
  readonly repositorySteps: string;
  readonly repositoryResponsibilities: string;
  readonly repositoryName: string;
}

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
export const README = 'README.md';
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

const linkPattern = (layout: ProcessLayout): RegExp =>
  new RegExp(`\x60(${pagePattern(layout, '[^\x60\\s]*\\.md')})\x60`, 'gu');
const SWITCH_LINE = Object.freeze(/^- (?:When|Otherwise)\b/u);
const SWITCH_END = Object.freeze(/(?:`\.|go back to your task\.)$/u);
const STEP_LINE = Object.freeze(/^\d+\. /u);
const HEADING = Object.freeze(/^#{2,} /u);
const FIELD_LINE = Object.freeze(/^- ([a-z-]+):(.*)$/u);
const ITEM_LINE = Object.freeze(/^ {2}- (.*)$/u);
const SETUP_WORD = Object.freeze(
  /\b(?:T3|Codex|Claude|Gemini|Grok|DeepSeek|GLM|Luna|Sonnet|Opus|OpenAI|GitHub|Nx|pnpm|[Gg]it|Herdr|herdr-core|agent-director)\b|gpt-/u,
);
const DECISION_ID = Object.freeze(/\bDL-\d+\b/u);
const COMMAND = Object.freeze(
  /`(?:gh|pnpm|git|node|npm|npx) [^`]*`|^\s*(?:gh|pnpm|git|node|npm|npx) /mu,
);
const actionPattern = (): RegExp => /<action>([a-z]+:[a-z-]+)<\/action>/gu;
const definitionPattern = (): RegExp => /^- `([a-z-]+)`: /gmu;
const factPattern = (): RegExp => /<fact>([a-z][a-z.-]*):([a-z0-9-]+)<\/fact>/gu;
const UNTAGGED_ACTION = Object.freeze(/`(?:tracker|vcs|build|sessions)\.[a-z-]+`/u);
const entryOf = (key: string): RegExp => new RegExp(`^- \x60${key}\x60: `, 'mu');

export type ProcessDocs = ReadonlyMap<string, string>;

export interface Check {
  readonly id: string;
  readonly title: string;
  readonly problems: readonly string[];
}

export const linksIn = (text: string, places: ProcessLayout): readonly string[] =>
  [...text.matchAll(linkPattern(places))].map(([, named = '']) => named);

const itemsOf = (text: string): readonly string[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');

const under = (docs: ProcessDocs, folder: string): readonly string[] =>
  [...docs.keys()].filter((file) => file.startsWith(`${folder}/`));

const textOf = (docs: ProcessDocs, file: string): string => docs.get(file) ?? '';

const jobPages = (docs: ProcessDocs, p: ProcessPlaces, kind: JobPageKind): readonly string[] =>
  [...docs.keys()].filter((file) => jobPageKind(file, p) === kind);

const knowledgeFiles = (docs: ProcessDocs, p: ProcessPlaces): readonly string[] => [
  ...under(docs, p.knowledge),
  ...under(docs, p.repositoryKnowledge),
  ...jobPages(docs, p, 'knowledge'),
];

const isReadme = (file: string): boolean => file.endsWith(`/${README}`);

export const responsibilityFiles = (docs: ProcessDocs, p: ProcessPlaces): readonly string[] => [
  ...[...under(docs, p.responsibilities), ...under(docs, p.repositoryResponsibilities)].filter(
    (file) => !isReadme(file),
  ),
  ...jobPages(docs, p, 'responsibility'),
];

const taskFiles = (docs: ProcessDocs, p: ProcessPlaces): readonly string[] => [
  ...under(docs, p.tasks),
  ...under(docs, p.repositorySteps),
  ...jobPages(docs, p, 'task'),
];

export const flowFiles = (docs: ProcessDocs, p: ProcessPlaces): readonly string[] => [
  p.entry,
  ...taskFiles(docs, p),
  ...under(docs, p.routes),
  ...responsibilityFiles(docs, p),
];

export const liveFiles = (docs: ProcessDocs, p: ProcessPlaces): readonly string[] => [
  ...flowFiles(docs, p),
  ...under(docs, p.knowledge),
  ...under(docs, p.setup),
  ...under(docs, p.repositoryKnowledge),
  ...under(docs, p.repositoryConfig),
  ...under(docs, p.repositorySetup),
  ...jobPages(docs, p, 'knowledge'),
];

export function switchProblems(file: string, text: string): readonly string[] {
  const body = section(text, 'switch');
  if (body === undefined) return [`${file}: no switch tags`];
  const lines = itemsOf(body);
  const defaults = lines.filter((line) => line.startsWith('- Otherwise'));
  return [
    ...lines.filter((line) => !SWITCH_LINE.test(line)).map((line) => `${file}: no switch: ${line}`),
    ...lines.filter((line) => !SWITCH_END.test(line)).map((line) => `${file}: no target: ${line}`),
    ...(defaults.length === 1 && lines.at(-1) === defaults[0]
      ? []
      : [`${file}: the last line is not the one default`]),
  ];
}

export function taskProblems(file: string, text: string): readonly string[] {
  const body = section(text, 'steps');
  if (body === undefined) return [`${file}: no steps tags`];
  return [
    ...(text.startsWith('# Task: ') ? [] : [`${file}: no task title`]),
    ...itemsOf(body)
      .filter((line) => !STEP_LINE.test(line))
      .map((line) => `${file}: no step: ${line}`),
  ];
}

interface Field {
  readonly name: string;
  readonly items: string[];
  readonly inline: boolean;
}

const fieldOf = (name: string, raw: string): Field => {
  const value = raw.trim();
  return { name, items: value === '' ? [] : [value], inline: value !== '' };
};

function contractFields(file: string, body: string): { fields: Field[]; problems: string[] } {
  const fields: Field[] = [];
  const problems: string[] = [];
  const lines = body.split('\n').map((each) => each.replace(/\r$/u, ''));
  for (const line of lines.filter((each) => each.trim() !== '')) {
    const field = FIELD_LINE.exec(line);
    const item = ITEM_LINE.exec(line);
    const last = fields.at(-1);
    if (field !== null) {
      fields.push(fieldOf(field[1] ?? '', field[2] ?? ''));
    } else if (item === null || last === undefined) {
      problems.push(`${file}: no contract field: ${line.trim()}`);
    } else {
      if (last.inline)
        problems.push(`${file}: the contract field ${last.name} has a value and items`);
      last.items.push(item[1] ?? '');
    }
  }
  return { fields, problems: [...new Set(problems)] };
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

function flowLinks(file: string, text: string, p: ProcessPlaces): readonly string[] {
  if (file === p.entry || file.startsWith(`${p.routes}/`)) {
    return linksIn(section(text, 'switch') ?? '', p);
  }
  if (isTaskPage(file, p) || file.startsWith(`${p.repositorySteps}/`)) {
    return linksIn(section(text, 'steps') ?? '', p);
  }
  return linksIn(section(text, 'then') ?? '', p);
}

type Edges = ReadonlyMap<string, readonly string[]>;

export function cyclesOf(edges: ReadonlyMap<string, readonly string[]>): readonly string[] {
  const done = new Set<string>();
  const cycles: string[] = [];
  const visit = (file: string, way: readonly string[]): void => {
    if (way.includes(file)) {
      cycles.push([...way.slice(way.indexOf(file)), file].join(' -> '));
      return;
    }
    if (done.has(file)) return;
    for (const next of edges.get(file) ?? []) visit(next, [...way, file]);
    done.add(file);
  };
  for (const file of edges.keys()) visit(file, []);
  return cycles;
}

function reachedFrom(
  start: string,
  edges: ReadonlyMap<string, readonly string[]>,
): ReadonlySet<string> {
  const reached = new Set<string>();
  const visit = (file: string): void => {
    if (reached.has(file)) return;
    reached.add(file);
    for (const next of edges.get(file) ?? []) visit(next);
  };
  visit(start);
  return reached;
}

const allLinks = (docs: ProcessDocs, p: ProcessPlaces): ReadonlyMap<string, readonly string[]> =>
  new Map(
    liveFiles(docs, p).map((file) => [
      file,
      linksIn(textOf(docs, file), p).filter((link) => link !== file),
    ]),
  );

function brokenLinks(docs: ProcessDocs, p: ProcessPlaces): readonly string[] {
  return [...docs.keys()]
    .filter((file) => !file.startsWith(`${p.inbox}/`))
    .flatMap((file) =>
      textOf(docs, file)
        .split('\n')
        .flatMap((line, index) =>
          linksIn(line, p)
            .filter((named) => !docs.has(named) && !isPlaceholder(named))
            .map((named) => `${file}:${String(index + 1)} names ${named}`),
        ),
    );
}

function namedJobFolders(docs: ProcessDocs, p: ProcessPlaces): readonly string[] {
  if (p.jobs === undefined) return [];
  const named = new RegExp(`\x60(${escaped(p.jobs)}/[\\w-]+/${JOB_DOCS})/`, 'gu');
  const found = [...docs.values()].flatMap((text) =>
    [...text.matchAll(named)].map(([, folder = '']) => folder),
  );
  return [...new Set(found)];
}

function brokenPaths(docs: ProcessDocs, p: ProcessPlaces): readonly string[] {
  const files = [...docs.keys()];
  const folders = [p.folder, ...namedJobFolders(docs, p)];
  return files
    .filter((file) => !file.startsWith(`${p.inbox}/`))
    .flatMap((file) =>
      folders.flatMap((folder) => pathProblems(file, textOf(docs, file), { folder, files })),
    );
}

function offFlow(docs: ProcessDocs, p: ProcessPlaces, flow: Edges): readonly string[] {
  const reached = reachedFrom(p.entry, flow);
  return flowFiles(docs, p)
    .filter((file) => !reached.has(file))
    .map((file) => `${file} is on no flow from ${p.entry}`);
}

function formProblems(docs: ProcessDocs, p: ProcessPlaces): readonly string[] {
  return liveFiles(docs, p).flatMap((file) => [
    ...titleProblems(file, textOf(docs, file)),
    ...tableProblems(file, textOf(docs, file)),
    ...(file === p.entry ? [] : nameProblems(file)),
  ]);
}

function agentsProblems(docs: ProcessDocs, p: ProcessPlaces): readonly string[] {
  const text = textOf(docs, p.entry);
  return [
    ...switchProblems(p.entry, text),
    ...itemsOf(section(text, 'switch') ?? '')
      .filter(
        (line) =>
          !line.includes(`\`${p.tasks}/`) &&
          !linksIn(line, p).some((link) => jobPageKind(link, p) === 'task'),
      )
      .map((line) => `${p.entry}: no task: ${line}`),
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

const actionsOf = (docs: ProcessDocs, folder: string): readonly (readonly [string, string])[] =>
  under(docs, folder).flatMap((file) =>
    [...(section(textOf(docs, file), 'actions') ?? '').matchAll(definitionPattern())].map(
      ([, entry = '']) => [`${path.basename(file, '.md')}:${entry}`, file] as const,
    ),
  );

function definedActions(docs: ProcessDocs, p: ProcessPlaces): ReadonlySet<string> {
  return new Set(
    [...actionsOf(docs, p.setup), ...actionsOf(docs, p.repositorySetup)].map(([action]) => action),
  );
}

function actionsOnBothLevels(docs: ProcessDocs, p: ProcessPlaces): readonly string[] {
  const shared = new Map(actionsOf(docs, p.setup));
  return actionsOf(docs, p.repositorySetup).flatMap(([action, file]) => {
    const first = shared.get(action);
    return first === undefined ? [] : [`${action} is in ${first} and in ${file}`];
  });
}

const factFolders = (p: ProcessPlaces): readonly string[] => [
  p.knowledge,
  p.repositoryKnowledge,
  p.repositoryConfig,
];

const holdsFact = (docs: ProcessDocs, where: string, key: string, p: ProcessPlaces): boolean =>
  factFolders(p).some((folder) => {
    const target = `${folder}/${where.replaceAll('.', '/')}.md`;
    return docs.has(target) && entryOf(key).test(textOf(docs, target));
  });

function levelProblems(docs: ProcessDocs, p: ProcessPlaces): readonly string[] {
  return under(docs, p.setup).flatMap((file) =>
    linksIn(textOf(docs, file), p)
      .filter((link) => link.startsWith(`${p.repository}/`))
      .filter((link) => !link.startsWith(`${p.repositoryConfig}/`))
      .map((link) => `${file} names ${link}`),
  );
}

const isCore = (file: string, p: ProcessPlaces): boolean =>
  file === p.entry ||
  jobPageKind(file, p) !== undefined ||
  [p.tasks, p.routes, p.responsibilities, p.knowledge].some((folder) =>
    file.startsWith(`${folder}/`),
  );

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

const ownerOf = (docs: ProcessDocs, p: ProcessPlaces): string | undefined =>
  /^- `R`: `([\w.-]+)\//mu.exec(docs.get(p.repositoryName) ?? '')?.[1];

function productNames(docs: ProcessDocs, p: ProcessPlaces): readonly string[] {
  const owner = ownerOf(docs, p);
  if (owner === undefined) return [];
  return [...docs.keys()]
    .filter((file) => isCore(file, p) || file.startsWith(`${p.setup}/`))
    .flatMap((file) =>
      textOf(docs, file)
        .split('\n')
        .flatMap((line, index) =>
          line.includes(owner) ? [`${file}:${String(index + 1)} holds ${owner}`] : [],
        ),
    );
}

const MONTH = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)';
const anyValue = (): RegExp =>
  new RegExp(`#\\d{2,}\\b|\\bQ\\d+\\b|\\b\\d{1,2} ${MONTH}\\b|\\b20\\d{2}-\\d{2}-\\d{2}\\b`, 'gu');
const coreValue = (): RegExp =>
  /\b(?:gpt|grok|glm|deepseek)-\d(?:[\w.-]*\w)?|\bclaude-(?:opus|sonnet|haiku)(?:[\w.-]*\w)?|\bworker-\d+\b/gu;

const valuesIn = (line: string, patterns: readonly RegExp[]): readonly string[] =>
  patterns.flatMap((pattern) => [...line.matchAll(pattern)].map(([value]) => value));

function repositoryValues(docs: ProcessDocs, p: ProcessPlaces): readonly string[] {
  return [...docs.keys()]
    .filter((file) => !file.startsWith(`${p.inbox}/`))
    .flatMap((file) => {
      const patterns = file.startsWith(`${p.repository}/`)
        ? [anyValue()]
        : [anyValue(), coreValue()];
      return textOf(docs, file)
        .split('\n')
        .flatMap((line, index) =>
          valuesIn(line, patterns).map((value) => `${file}:${String(index + 1)} holds ${value}`),
        );
    });
}

const actionsIn = (text: string): readonly string[] =>
  [...text.matchAll(actionPattern())].map(([, action = '']) => action);

function unknownActions(docs: ProcessDocs, p: ProcessPlaces): readonly string[] {
  const defined = definedActions(docs, p);
  return liveFiles(docs, p).flatMap((file) =>
    actionsIn(textOf(docs, file))
      .filter((action) => !defined.has(action))
      .map((action) => `${file} names ${action}`),
  );
}

function missingSetupLinks(docs: ProcessDocs, p: ProcessPlaces): readonly string[] {
  return knowledgeFiles(docs, p).flatMap((file) => {
    const text = textOf(docs, file);
    const listed = linksIn(section(text, 'setup') ?? '', p);
    const tools = new Set(actionsIn(text).map((action) => action.split(':')[0] ?? ''));
    return [...tools]
      .filter(
        (tool) =>
          !listed.includes(`${p.setup}/${tool}.md`) &&
          !listed.includes(`${p.repositorySetup}/${tool}.md`),
      )
      .map((tool) => `${file} does not list the setup file of ${tool}`);
  });
}

function unknownFacts(docs: ProcessDocs, p: ProcessPlaces): readonly string[] {
  return liveFiles(docs, p).flatMap((file) =>
    [...textOf(docs, file).matchAll(factPattern())]
      .filter(([, where = '', key = '']) => !holdsFact(docs, where, key, p))
      .map(([, where = '', key = '']) => `${file} names ${where}:${key}`),
  );
}

function duplicateKeys(docs: ProcessDocs, p: ProcessPlaces): readonly string[] {
  return liveFiles(docs, p).flatMap((file) => {
    const keys = [...textOf(docs, file).matchAll(/^- `([a-z0-9-]+)`: /gmu)].map(
      ([, key = '']) => key,
    );
    return [...new Set(keys.filter((key, index) => keys.indexOf(key) !== index))].map(
      (key) => `${file} has the key ${key} twice`,
    );
  });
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
