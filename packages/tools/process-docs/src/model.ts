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
export const README = 'README.md';
export const MAX_LINES = 400;
export const SECTION_ORDER: readonly string[] = Object.freeze([
  'when',
  'do',
  'do-not',
  'then',
  'knowledge',
]);
export const REQUIRED_SECTIONS: readonly string[] = Object.freeze(['when', 'do', 'then']);

const linkPattern = (): RegExp => /`(ai-sdlc\/[^`\s]*\.md)`/gu;
const SWITCH_LINE = Object.freeze(/^- (?:When|Otherwise)\b/u);
const SWITCH_END = Object.freeze(/(?:`\.|go back to your task\.)$/u);
const STEP_LINE = Object.freeze(/^\d+\. /u);
const HEADING = Object.freeze(/^#{2,} /u);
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
  under(docs, RESPONSIBILITIES).filter((file) => !isReadme(file));

export const flowFiles = (docs: ProcessDocs): readonly string[] => [
  AGENTS,
  ...under(docs, TASKS),
  ...under(docs, ROUTES),
  ...responsibilityFiles(docs),
];

export const liveFiles = (docs: ProcessDocs): readonly string[] => [
  ...flowFiles(docs),
  ...under(docs, KNOWLEDGE),
  ...under(docs, SETUP),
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
  ];
}

function flowLinks(file: string, text: string): readonly string[] {
  if (file === AGENTS || file.startsWith(`${ROUTES}/`)) {
    return linksIn(section(text, 'switch') ?? '');
  }
  if (file.startsWith(`${TASKS}/`)) return linksIn(section(text, 'steps') ?? '');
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

function definedActions(docs: ProcessDocs): ReadonlySet<string> {
  return new Set(
    under(docs, SETUP).flatMap((file) =>
      [...(section(textOf(docs, file), 'actions') ?? '').matchAll(definitionPattern())].map(
        ([, entry = '']) => `${path.basename(file, '.md')}:${entry}`,
      ),
    ),
  );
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
  return under(docs, KNOWLEDGE).flatMap((file) => {
    const text = textOf(docs, file);
    const listed = linksIn(section(text, 'setup') ?? '');
    const tools = new Set(actionsIn(text).map((action) => action.split(':')[0] ?? ''));
    return [...tools]
      .filter((tool) => !listed.includes(`${SETUP}/${tool}.md`))
      .map((tool) => `${file} does not list the setup file of ${tool}`);
  });
}

function unknownFacts(docs: ProcessDocs): readonly string[] {
  return liveFiles(docs).flatMap((file) =>
    [...textOf(docs, file).matchAll(factPattern())]
      .filter(([, where = '', key = '']) => {
        const target = `${KNOWLEDGE}/${where.replaceAll('.', '/')}.md`;
        return !docs.has(target) || !entryOf(key).test(textOf(docs, target));
      })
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
      under(docs, TASKS).flatMap((file) => taskProblems(file, textOf(docs, file))),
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
        .filter((file) => !reached.has(file))
        .map((file) => `${file} is dead`),
    ),
    check(
      'setup-words',
      'only a setup file names a product or a model',
      liveFiles(docs)
        .filter((file) => !file.startsWith(`${SETUP}/`))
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
