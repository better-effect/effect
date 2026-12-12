import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const REPOSITORY = path.resolve(import.meta.dirname, '../../..');
const AGENTS = 'AGENTS.md';
const PROCESS_FOLDER = 'ai-sdlc';
const TASKS = `${PROCESS_FOLDER}/tasks`;
const ROUTES = `${PROCESS_FOLDER}/routes`;
const RESPONSIBILITIES = `${PROCESS_FOLDER}/responsibilities`;
const KNOWLEDGE = `${PROCESS_FOLDER}/common-knowledge`;
const SETUP = `${PROCESS_FOLDER}/setup`;
const DECISIONS = `${PROCESS_FOLDER}/decisions`;
const DECISION_INDEX = `${DECISIONS}/index.md`;
const INBOX = `${PROCESS_FOLDER}/inbox`;
const MAX_LINES = 400;
const LINK = /`(ai-sdlc\/[^`\s]*\.md)`/gu;
const SWITCH_LINE = /^- (?:When|Otherwise)\b/u;
const SWITCH_END = /(?:`\.|go back to your task\.)$/u;
const STEP_LINE = /^\d+\. /u;
const HEADING = /^#{2,} /u;
const SECTION_ORDER: readonly string[] = ['when', 'do', 'do-not', 'then', 'knowledge'];
const REQUIRED_SECTIONS: readonly string[] = ['when', 'do', 'then'];
const README = 'README.md';
const SETUP_WORD = /\b(?:T3|Codex|Claude|Gemini|Grok|DeepSeek|GLM|Luna|Sonnet|Opus|OpenAI)\b|gpt-/u;
const DECISION_ID = /\bDL-\d+/u;

const textOf = (file: string): string => readFileSync(path.join(REPOSITORY, file), 'utf8');

function filesUnder(folder: string): readonly string[] {
  return readdirSync(path.join(REPOSITORY, folder), { withFileTypes: true }).flatMap((entry) => {
    const file = `${folder}/${entry.name}`;
    if (entry.isDirectory()) return filesUnder(file);
    return entry.name.endsWith('.md') ? [file] : [];
  });
}

const linksIn = (text: string): readonly string[] =>
  [...text.matchAll(LINK)].map(([, named = '']) => named);

function section(text: string, tag: string): string | undefined {
  const start = text.indexOf(`<${tag}>`);
  const end = text.indexOf(`</${tag}>`);
  return start === -1 || end < start ? undefined : text.slice(start + tag.length + 2, end);
}

const itemsOf = (text: string): readonly string[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');

function switchProblems(file: string, text: string): readonly string[] {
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

function taskProblems(file: string, text: string): readonly string[] {
  const body = section(text, 'steps');
  if (body === undefined) return [`${file}: no steps tags`];
  return [
    ...(text.startsWith('# Task: ') ? [] : [`${file}: no task title`]),
    ...itemsOf(body)
      .filter((line) => !STEP_LINE.test(line))
      .map((line) => `${file}: no step: ${line}`),
  ];
}

function responsibilityProblems(file: string, text: string): readonly string[] {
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
  if (file === AGENTS || file.startsWith(ROUTES)) return linksIn(section(text, 'switch') ?? '');
  if (file.startsWith(TASKS)) return linksIn(section(text, 'steps') ?? '');
  return linksIn(section(text, 'then') ?? '');
}

function cyclesOf(edges: ReadonlyMap<string, readonly string[]>): readonly string[] {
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

const responsibilityFiles = (): readonly string[] =>
  filesUnder(RESPONSIBILITIES).filter((file) => path.basename(file) !== README);

const flowFiles = (): readonly string[] => [
  AGENTS,
  ...filesUnder(TASKS),
  ...filesUnder(ROUTES),
  ...responsibilityFiles(),
];

const liveFiles = (): readonly string[] => [
  ...flowFiles(),
  ...filesUnder(KNOWLEDGE),
  ...filesUnder(SETUP),
  ...filesUnder(DECISIONS),
];

const allLinks = (): ReadonlyMap<string, readonly string[]> =>
  new Map(liveFiles().map((file) => [file, linksIn(textOf(file)).filter((link) => link !== file)]));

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

const processFiles = (): readonly string[] => [AGENTS, ...filesUnder(PROCESS_FOLDER)];

describe('[process-doc] the process documents', () => {
  it('[PD-01] every link in a process document names a file that exists', () => {
    const missing = processFiles()
      .filter((file) => !file.startsWith(INBOX))
      .flatMap((file) =>
        linksIn(textOf(file))
          .filter((named) => !existsSync(path.join(REPOSITORY, named)))
          .map((named) => `${file} names ${named}`),
      );

    expect(missing).toStrictEqual([]);
  });

  it('[PD-02] AGENTS.md is one switch on the prompt, and every line names a task', () => {
    const text = textOf(AGENTS);

    expect(switchProblems(AGENTS, text)).toStrictEqual([]);
    expect(
      itemsOf(section(text, 'switch') ?? '').filter((line) => !line.includes(`\`${TASKS}/`)),
    ).toStrictEqual([]);
  });

  it('[PD-03] every route is one switch that ends with the default', () => {
    expect(filesUnder(ROUTES).flatMap((file) => switchProblems(file, textOf(file)))).toStrictEqual(
      [],
    );
  });

  it('[PD-04] every task is one numbered list inside the steps tags', () => {
    expect(filesUnder(TASKS).flatMap((file) => taskProblems(file, textOf(file)))).toStrictEqual([]);
  });

  it('[PD-05] every responsibility has the tags when, do and then, in order, and no heading', () => {
    expect(
      responsibilityFiles().flatMap((file) => responsibilityProblems(file, textOf(file))),
    ).toStrictEqual([]);
  });

  it('[PD-06] no process document is longer than the line limit', () => {
    const long = processFiles().filter((file) => textOf(file).split('\n').length > MAX_LINES + 1);

    expect(long).toStrictEqual([]);
  });

  it('[PD-07] ai-sdlc holds one README and folders, and docs/process.md is gone', () => {
    const loose = readdirSync(path.join(REPOSITORY, PROCESS_FOLDER), { withFileTypes: true })
      .filter((entry) => !entry.isDirectory())
      .map((entry) => entry.name);

    expect(loose).toStrictEqual([README]);
    expect(existsSync(path.join(REPOSITORY, 'docs/process.md'))).toBe(false);
  });

  it('[PD-08] no flow has a cycle', () => {
    const edges = new Map(flowFiles().map((file) => [file, flowLinks(file, textOf(file))]));

    expect(cyclesOf(edges)).toStrictEqual([]);
  });

  it('[PD-09] a cycle of two files and a file that names itself are both reported', () => {
    expect(
      cyclesOf(
        new Map([
          ['a.md', ['b.md']],
          ['b.md', ['a.md']],
        ]),
      ),
    ).toStrictEqual(['a.md -> b.md -> a.md']);
    expect(cyclesOf(new Map([['a.md', ['a.md']]]))).toStrictEqual(['a.md -> a.md']);
    expect(
      cyclesOf(
        new Map([
          ['a.md', ['b.md', 'c.md']],
          ['b.md', ['c.md']],
          ['c.md', []],
        ]),
      ),
    ).toStrictEqual([]);
  });

  it('[PD-10] no chain of links of any kind leads back to its start', () => {
    expect(cyclesOf(allLinks())).toStrictEqual([]);
  });

  it('[PD-11] no file is dead: links from AGENTS.md reach every task, route, responsibility, knowledge, setup and decision file', () => {
    const reached = reachedFrom(AGENTS, allLinks());

    expect(liveFiles().filter((file) => !reached.has(file))).toStrictEqual([]);
  });

  it('[PD-12] only a setup file names a product or a model', () => {
    const named = liveFiles()
      .filter((file) => !file.startsWith(SETUP))
      .filter((file) => SETUP_WORD.test(textOf(file)));

    expect(named).toStrictEqual([]);
  });

  it('[PD-13] the decision index is one switch, and every decision file is on it', () => {
    const text = textOf(DECISION_INDEX);
    const onIndex = linksIn(text);

    expect(switchProblems(DECISION_INDEX, text)).toStrictEqual([]);
    expect(
      filesUnder(DECISIONS).filter((file) => file !== DECISION_INDEX && !onIndex.includes(file)),
    ).toStrictEqual([]);
  });

  it('[PD-14] every line of a decision file starts with a decision id', () => {
    const problems = filesUnder(DECISIONS)
      .filter((file) => file !== DECISION_INDEX)
      .flatMap((file) =>
        itemsOf(textOf(file))
          .filter((line) => line.startsWith('- ') && !DECISION_ID.test(line.slice(0, 12)))
          .map((line) => `${file}: no decision id: ${line}`),
      );

    expect(problems).toStrictEqual([]);
  });
});
