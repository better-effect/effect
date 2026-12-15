import path from 'node:path';
export const AGENTS = 'AGENTS.md';
export const PROCESS_FOLDER = 'ai-sdlc';
export const TASKS = `${PROCESS_FOLDER}/tasks`;
export const ROUTES = `${PROCESS_FOLDER}/routes`;
export const RESPONSIBILITIES = `${PROCESS_FOLDER}/responsibilities`;
export const KNOWLEDGE = `${PROCESS_FOLDER}/common-knowledge`;
export const SCHEMAS = `${KNOWLEDGE}/schemas`;
export const SETUP = `${PROCESS_FOLDER}/setup`;
export const INBOX = `${PROCESS_FOLDER}/inbox`;
export const REPOSITORY = `${PROCESS_FOLDER}/repository`;
export const REPOSITORY_KNOWLEDGE = `${REPOSITORY}/knowledge`;
export const REPOSITORY_CONFIG = `${REPOSITORY}/config`;
export const REPOSITORY_SETUP = `${REPOSITORY}/setup`;
export const REPOSITORY_STEPS = `${REPOSITORY}/steps`;
export const REPOSITORY_RESPONSIBILITIES = `${REPOSITORY}/responsibilities`;
export const REPOSITORY_NAME = `${REPOSITORY_CONFIG}/repository.md`;
export const EXTENSION_KNOWLEDGE: readonly string[] = Object.freeze(
  [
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
  ].map((topic) => `${REPOSITORY_KNOWLEDGE}/${topic}.md`),
);
export const extensionSteps = (): ReadonlyMap<string, string | undefined> =>
  new Map([
    [`${REPOSITORY_STEPS}/plan.md`, `${RESPONSIBILITIES}/plan/check-the-size.md`],
    [`${REPOSITORY_STEPS}/red.md`, `${RESPONSIBILITIES}/red/add-the-stubs.md`],
    [`${REPOSITORY_STEPS}/red-review.md`, `${ROUTES}/in-red-review-by-kind-of-work.md`],
    [`${REPOSITORY_STEPS}/green.md`, undefined],
    [`${REPOSITORY_STEPS}/code-review.md`, `${RESPONSIBILITIES}/code-review/review-security.md`],
  ]);
export const extensionPoints = (): readonly string[] => [
  ...EXTENSION_KNOWLEDGE,
  ...extensionSteps().keys(),
  REPOSITORY_NAME,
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
  'run-stop',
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

const linkPattern = (): RegExp => /`(ai-sdlc\/[^`\s]*\.md)`/gu;
const SWITCH_LINE = Object.freeze(/^- (?:When|Otherwise)\b/u);
const SWITCH_END = Object.freeze(/(?:`\.|go back to your task\.)$/u);
const STEP_LINE = Object.freeze(/^\d+\. /u);
const HEADING = Object.freeze(/^#{2,} /u);
const FIELD_LINE = Object.freeze(/^- ([a-z-]+):(.*)$/u);
const ITEM_LINE = Object.freeze(/^ {2}- (.*)$/u);
const SETUP_WORD = Object.freeze(
  /\b(?:T3|Codex|Claude|Gemini|Grok|DeepSeek|GLM|Luna|Sonnet|Opus|OpenAI|GitHub|Nx|pnpm|[Gg]it)\b|gpt-/u,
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

export const linksIn = (text: string): readonly string[] =>
  [...text.matchAll(linkPattern())].map(([, named = '']) => named);

export function section(text: string, tag: string): string | undefined {
  const start = text.indexOf(`<${tag}>`);
  const end = text.indexOf(`</${tag}>`);
  return start === -1 || end < start ? undefined : text.slice(start + tag.length + 2, end);
}

const itemsOf = (text: string): readonly string[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');

const under = (docs: ProcessDocs, folder: string): readonly string[] =>
  [...docs.keys()].filter((file) => file.startsWith(`${folder}/`));

const textOf = (docs: ProcessDocs, file: string): string => docs.get(file) ?? '';

const isReadme = (file: string): boolean => file.endsWith(`/${README}`);

export const responsibilityFiles = (docs: ProcessDocs): readonly string[] =>
  [...under(docs, RESPONSIBILITIES), ...under(docs, REPOSITORY_RESPONSIBILITIES)].filter(
    (file) => !isReadme(file),
  );

const taskFiles = (docs: ProcessDocs): readonly string[] => [
  ...under(docs, TASKS),
  ...under(docs, REPOSITORY_STEPS),
];

export const flowFiles = (docs: ProcessDocs): readonly string[] => [
  AGENTS,
  ...taskFiles(docs),
  ...under(docs, ROUTES),
  ...responsibilityFiles(docs),
];

export const liveFiles = (docs: ProcessDocs): readonly string[] => [
  ...flowFiles(docs),
  ...under(docs, KNOWLEDGE),
  ...under(docs, SETUP),
  ...under(docs, REPOSITORY_KNOWLEDGE),
  ...under(docs, REPOSITORY_CONFIG),
  ...under(docs, REPOSITORY_SETUP),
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

function flowLinks(file: string, text: string): readonly string[] {
  if (file === AGENTS || file.startsWith(`${ROUTES}/`)) {
    return linksIn(section(text, 'switch') ?? '');
  }
  if (file.startsWith(`${TASKS}/`) || file.startsWith(`${REPOSITORY_STEPS}/`)) {
    return linksIn(section(text, 'steps') ?? '');
  }
  return linksIn(section(text, 'then') ?? '');
}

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

const allLinks = (docs: ProcessDocs): ReadonlyMap<string, readonly string[]> =>
  new Map(
    liveFiles(docs).map((file) => [
      file,
      linksIn(textOf(docs, file)).filter((link) => link !== file),
    ]),
  );

function brokenLinks(docs: ProcessDocs): readonly string[] {
  return [...docs.keys()]
    .filter((file) => !file.startsWith(`${INBOX}/`))
    .flatMap((file) =>
      linksIn(textOf(docs, file))
        .filter((named) => !docs.has(named))
        .map((named) => `${file} names ${named}`),
    );
}

function agentsProblems(docs: ProcessDocs): readonly string[] {
  const text = textOf(docs, AGENTS);
  return [
    ...switchProblems(AGENTS, text),
    ...itemsOf(section(text, 'switch') ?? '')
      .filter((line) => !line.includes(`\`${TASKS}/`))
      .map((line) => `${AGENTS}: no task: ${line}`),
  ];
}

function looseFiles(docs: ProcessDocs): readonly string[] {
  return [...docs.keys()]
    .filter((file) => file.startsWith(`${PROCESS_FOLDER}/`))
    .filter((file) => !file.slice(PROCESS_FOLDER.length + 1).includes('/'))
    .filter((file) => file !== `${PROCESS_FOLDER}/${README}`)
    .map((file) => `${file} is not in a folder`);
}

const actionsOf = (docs: ProcessDocs, folder: string): readonly (readonly [string, string])[] =>
  under(docs, folder).flatMap((file) =>
    [...(section(textOf(docs, file), 'actions') ?? '').matchAll(definitionPattern())].map(
      ([, entry = '']) => [`${path.basename(file, '.md')}:${entry}`, file] as const,
    ),
  );

function definedActions(docs: ProcessDocs): ReadonlySet<string> {
  return new Set(
    [...actionsOf(docs, SETUP), ...actionsOf(docs, REPOSITORY_SETUP)].map(([action]) => action),
  );
}

function actionsOnBothLevels(docs: ProcessDocs): readonly string[] {
  const shared = new Map(actionsOf(docs, SETUP));
  return actionsOf(docs, REPOSITORY_SETUP).flatMap(([action, file]) => {
    const first = shared.get(action);
    return first === undefined ? [] : [`${action} is in ${first} and in ${file}`];
  });
}

const FACT_FOLDERS: readonly string[] = Object.freeze([
  KNOWLEDGE,
  REPOSITORY_KNOWLEDGE,
  REPOSITORY_CONFIG,
]);

const holdsFact = (docs: ProcessDocs, where: string, key: string): boolean =>
  FACT_FOLDERS.some((folder) => {
    const target = `${folder}/${where.replaceAll('.', '/')}.md`;
    return docs.has(target) && entryOf(key).test(textOf(docs, target));
  });

function levelProblems(docs: ProcessDocs): readonly string[] {
  return under(docs, SETUP).flatMap((file) =>
    linksIn(textOf(docs, file))
      .filter((link) => link.startsWith(`${REPOSITORY}/`))
      .filter((link) => !link.startsWith(`${REPOSITORY_CONFIG}/`))
      .map((link) => `${file} names ${link}`),
  );
}

const isCore = (file: string): boolean =>
  file === AGENTS ||
  [TASKS, ROUTES, RESPONSIBILITIES, KNOWLEDGE].some((folder) => file.startsWith(`${folder}/`));

const lastStepOf = (text: string): string | undefined =>
  linksIn(section(text, 'steps') ?? '').at(-1);

function extensionProblems(docs: ProcessDocs): readonly string[] {
  const points = extensionPoints();
  const closed = [REPOSITORY_KNOWLEDGE, REPOSITORY_RESPONSIBILITIES, REPOSITORY_STEPS];
  return [
    ...points
      .filter((file) => !docs.has(file))
      .map((file) => `${file} is missing: every repository provides it`),
    ...[...docs.keys()].filter(isCore).flatMap((file) =>
      linksIn(textOf(docs, file))
        .filter((link) => closed.some((folder) => link.startsWith(`${folder}/`)))
        .filter((link) => !points.includes(link))
        .map((link) => `${file} names ${link}, which is no extension point`),
    ),
    ...[...extensionSteps()].flatMap(([file, next]) =>
      next === undefined || !docs.has(file) || lastStepOf(textOf(docs, file)) === next
        ? []
        : [`${file} does not end with ${next}`],
    ),
  ];
}

const ownerOf = (docs: ProcessDocs): string | undefined =>
  /^- `R`: `([\w.-]+)\//mu.exec(docs.get(REPOSITORY_NAME) ?? '')?.[1];

function productNames(docs: ProcessDocs): readonly string[] {
  const owner = ownerOf(docs);
  if (owner === undefined) return [];
  return [...docs.keys()]
    .filter((file) => isCore(file) || file.startsWith(`${SETUP}/`))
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

function repositoryValues(docs: ProcessDocs): readonly string[] {
  return [...docs.keys()]
    .filter((file) => !file.startsWith(`${INBOX}/`))
    .flatMap((file) => {
      const patterns = file.startsWith(`${REPOSITORY}/`) ? [anyValue()] : [anyValue(), coreValue()];
      return textOf(docs, file)
        .split('\n')
        .flatMap((line, index) =>
          valuesIn(line, patterns).map((value) => `${file}:${String(index + 1)} holds ${value}`),
        );
    });
}

const actionsIn = (text: string): readonly string[] =>
  [...text.matchAll(actionPattern())].map(([, action = '']) => action);

function unknownActions(docs: ProcessDocs): readonly string[] {
  const defined = definedActions(docs);
  return liveFiles(docs).flatMap((file) =>
    actionsIn(textOf(docs, file))
      .filter((action) => !defined.has(action))
      .map((action) => `${file} names ${action}`),
  );
}

function missingSetupLinks(docs: ProcessDocs): readonly string[] {
  return [...under(docs, KNOWLEDGE), ...under(docs, REPOSITORY_KNOWLEDGE)].flatMap((file) => {
    const text = textOf(docs, file);
    const listed = linksIn(section(text, 'setup') ?? '');
    const tools = new Set(actionsIn(text).map((action) => action.split(':')[0] ?? ''));
    return [...tools]
      .filter(
        (tool) =>
          !listed.includes(`${SETUP}/${tool}.md`) &&
          !listed.includes(`${REPOSITORY_SETUP}/${tool}.md`),
      )
      .map((tool) => `${file} does not list the setup file of ${tool}`);
  });
}

function unknownFacts(docs: ProcessDocs): readonly string[] {
  return liveFiles(docs).flatMap((file) =>
    [...textOf(docs, file).matchAll(factPattern())]
      .filter(([, where = '', key = '']) => !holdsFact(docs, where, key))
      .map(([, where = '', key = '']) => `${file} names ${where}:${key}`),
  );
}

function duplicateKeys(docs: ProcessDocs): readonly string[] {
  return liveFiles(docs).flatMap((file) => {
    const keys = [...textOf(docs, file).matchAll(/^- `([a-z0-9-]+)`: /gmu)].map(
      ([, key = '']) => key,
    );
    return [...new Set(keys.filter((key, index) => keys.indexOf(key) !== index))].map(
      (key) => `${file} has the key ${key} twice`,
    );
  });
}

export function checkProcessDocs(docs: ProcessDocs): readonly Check[] {
  const links = allLinks(docs);
  const reached = reachedFrom(AGENTS, links);
  const points = extensionPoints();
  const knowledge = under(docs, KNOWLEDGE).filter((file) => !file.startsWith(`${SCHEMAS}/`));
  const check = (id: string, title: string, problems: readonly string[]): Check => ({
    id,
    title,
    problems,
  });
  return [
    check('links', 'every link names a file that exists', brokenLinks(docs)),
    check('agents', 'AGENTS.md is one switch, and every line names a task', agentsProblems(docs)),
    check(
      'routes',
      'every route is one switch that ends with the default',
      under(docs, ROUTES).flatMap((file) => switchProblems(file, textOf(docs, file))),
    ),
    check(
      'tasks',
      'every task is one numbered list inside the steps tags',
      taskFiles(docs).flatMap((file) => taskProblems(file, textOf(docs, file))),
    ),
    check(
      'responsibilities',
      'every responsibility has the tags when, do and then, in order, and no heading',
      responsibilityFiles(docs).flatMap((file) => responsibilityProblems(file, textOf(docs, file))),
    ),
    check(
      'length',
      'no file is longer than the line limit',
      [...docs.keys()]
        .filter((file) => textOf(docs, file).split('\n').length > MAX_LINES + 1)
        .map((file) => `${file} has more than ${String(MAX_LINES)} lines`),
    ),
    check('folders', 'ai-sdlc holds one README and folders', looseFiles(docs)),
    check(
      'flow-cycles',
      'no flow has a cycle',
      cyclesOf(new Map(flowFiles(docs).map((file) => [file, flowLinks(file, textOf(docs, file))]))),
    ),
    check('link-cycles', 'no chain of links leads back to its start', cyclesOf(links)),
    check(
      'dead-files',
      'links from AGENTS.md reach every live file',
      liveFiles(docs)
        .filter((file) => !reached.has(file) && !points.includes(file))
        .map((file) => `${file} is dead`),
    ),
    check(
      'setup-words',
      'only a setup file names a product or a model',
      liveFiles(docs)
        .filter((file) => !file.startsWith(`${SETUP}/`) && !file.startsWith(`${REPOSITORY}/`))
        .filter((file) => SETUP_WORD.test(textOf(docs, file)))
        .map((file) => `${file} names a product or a model`),
    ),
    check(
      'decision-ids',
      'no process file outside the inbox holds a decision id',
      [...docs.keys()]
        .filter((file) => !file.startsWith(`${INBOX}/`))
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
    check('actions', 'every named action is defined in a setup file', unknownActions(docs)),
    check('action-levels', 'an action is defined on one level only', actionsOnBothLevels(docs)),
    check(
      'levels',
      'a setup file names no file of the repository level but its config',
      levelProblems(docs),
    ),
    check(
      'repository-values',
      'no file holds an issue number, a question id or a date, and only the repository level names a model or a slot',
      [...repositoryValues(docs), ...productNames(docs)],
    ),
    check(
      'extension-points',
      'the core names the repository level only at its extension points, and each one exists',
      extensionProblems(docs),
    ),
    check('keys', 'a key is unique in its file', duplicateKeys(docs)),
    check('facts', 'every named fact is an entry of a knowledge file', unknownFacts(docs)),
    check(
      'untagged-actions',
      'every action name is inside an action tag',
      liveFiles(docs)
        .filter((file) => UNTAGGED_ACTION.test(textOf(docs, file)))
        .map((file) => `${file} names an action without the tag`),
    ),
    check(
      'setup-links',
      'a knowledge file that names an action lists the setup file of its tool',
      missingSetupLinks(docs),
    ),
  ];
}
