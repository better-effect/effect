import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const REPOSITORY = path.resolve(import.meta.dirname, '../../..');
const AGENTS = 'AGENTS.md';
const PROCESS_FOLDER = 'ai-sdlc';
const TASKS = `${PROCESS_FOLDER}/tasks`;
const ROUTES = `${PROCESS_FOLDER}/routes`;
const RESPONSIBILITIES = `${PROCESS_FOLDER}/responsibilities`;
const INBOX = `${PROCESS_FOLDER}/inbox`;
const MAX_LINES = 400;
const NAMED_PATH = /`(ai-sdlc\/[^`\s]*\.md)`/gu;
const SWITCH_LINE = /^- (?:When|Otherwise)\b/u;
const SWITCH_END = /(?:`\.|go back to your task\.|stop\.)$/u;
const STEP_LINE = /^\d+\. /u;
const REQUIRED_SECTIONS: readonly string[] = ['## When', '## Do', '## Then'];
const README = 'README.md';

const textOf = (file: string): string => readFileSync(path.join(REPOSITORY, file), 'utf8');

function filesUnder(folder: string): readonly string[] {
  return readdirSync(path.join(REPOSITORY, folder), { withFileTypes: true }).flatMap((entry) => {
    const file = `${folder}/${entry.name}`;
    if (entry.isDirectory()) return filesUnder(file);
    return entry.name.endsWith('.md') ? [file] : [];
  });
}

const bullets = (file: string): readonly string[] =>
  textOf(file)
    .split('\n')
    .filter((line) => line.startsWith('- '));

function switchProblems(file: string): readonly string[] {
  const lines = bullets(file);
  const defaults = lines.filter((line) => line.startsWith('- Otherwise'));
  return [
    ...lines.filter((line) => !SWITCH_LINE.test(line)).map((line) => `${file}: no switch: ${line}`),
    ...lines.filter((line) => !SWITCH_END.test(line)).map((line) => `${file}: no target: ${line}`),
    ...(defaults.length === 1 && lines.at(-1) === defaults[0]
      ? []
      : [`${file}: the last line is not the one default`]),
  ];
}

const processFiles = (): readonly string[] => [AGENTS, ...filesUnder(PROCESS_FOLDER)];

describe('[process-doc] the process documents', () => {
  it('[PD-01] every path that a process document names exists', () => {
    const missing = processFiles()
      .filter((file) => !file.startsWith(INBOX))
      .flatMap((file) =>
        [...textOf(file).matchAll(NAMED_PATH)]
          .map(([, named = '']) => named)
          .filter((named) => !existsSync(path.join(REPOSITORY, named)))
          .map((named) => `${file} names ${named}`),
      );

    expect(missing).toStrictEqual([]);
  });

  it('[PD-02] AGENTS.md is one switch on the prompt that ends with the default', () => {
    expect(switchProblems(AGENTS)).toStrictEqual([]);
    expect(
      bullets(AGENTS)
        .slice(0, -1)
        .filter((line) => !line.includes(`\`${TASKS}/`)),
    ).toStrictEqual([]);
  });

  it('[PD-03] every route is one switch that ends with the default', () => {
    expect(filesUnder(ROUTES).flatMap(switchProblems)).toStrictEqual([]);
  });

  it('[PD-04] every task is one numbered list', () => {
    const problems = filesUnder(TASKS).flatMap((file) => {
      const [title = '', ...rest] = textOf(file).split('\n');
      const steps = rest.filter((line) => line.trim() !== '');
      return [
        ...(title.startsWith('# Task: ') ? [] : [`${file}: no task title`]),
        ...steps.filter((line) => !STEP_LINE.test(line)).map((line) => `${file}: no step: ${line}`),
      ];
    });

    expect(problems).toStrictEqual([]);
  });

  it('[PD-05] every responsibility has the sections When, Do and Then', () => {
    const problems = filesUnder(RESPONSIBILITIES)
      .filter((file) => path.basename(file) !== README)
      .flatMap((file) => {
        const lines = textOf(file).split('\n');
        return REQUIRED_SECTIONS.filter((section) => !lines.includes(section)).map(
          (section) => `${file} has no ${section}`,
        );
      });

    expect(problems).toStrictEqual([]);
  });

  it('[PD-06] no process document is longer than the line limit', () => {
    const long = processFiles().filter((file) => textOf(file).split('\n').length > MAX_LINES + 1);

    expect(long).toStrictEqual([]);
  });

  it('[PD-07] the root holds no process document apart from AGENTS.md, and ai-sdlc holds one README and folders', () => {
    const loose = readdirSync(path.join(REPOSITORY, PROCESS_FOLDER), { withFileTypes: true })
      .filter((entry) => !entry.isDirectory())
      .map((entry) => entry.name);

    expect(loose).toStrictEqual([README]);
    expect(existsSync(path.join(REPOSITORY, 'docs/process.md'))).toBe(false);
  });
});
