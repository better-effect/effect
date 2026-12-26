import path from 'node:path';
import { globMatcherOf } from './path-patterns.ts';

const FENCE: Readonly<RegExp> = Object.freeze(/^\s*(?:```|~~~)/u);
const HEADING: Readonly<RegExp> = Object.freeze(/^(#{1,6})\s+(.*)$/u);
const HOW: Readonly<RegExp> = Object.freeze(/\bHow\b/u);
const READERS: Readonly<RegExp> = Object.freeze(/^[^\p{L}]*Readers\b/u);
const LEAD: Readonly<RegExp> = Object.freeze(/^(?:\d+[.)]\s+)?(?:[A-Za-z][A-Za-z ]*:\s+)?/u);
const BETWEEN: Readonly<RegExp> = Object.freeze(/,\s*(?![^{]*\})|\s+(?:and|to|->|→)\s+/u);
const LINE_END: Readonly<RegExp> = Object.freeze(/:\d+(?:-\d+)?$/u);
const EXTENSION: Readonly<RegExp> = Object.freeze(/\.[A-Za-z0-9]+$/u);
const TASK_LINE: Readonly<RegExp> = Object.freeze(/^\s*- \[[ xX]\]\s/u);
const RED_FILES: Readonly<RegExp> = Object.freeze(/<!--\s*red-files\b([\s\S]*?)-->/u);
const SECTION_LEVEL = 2;
const FILE_LEVEL = 3;

export interface PlannedFile {
  readonly path: string;
  readonly note: string;
  readonly text: string;
}

export interface PlannedFiles {
  readonly files: readonly PlannedFile[];
  readonly redFiles: readonly string[];
}

function pathShaped(word: string): boolean {
  return word !== '' && !/\s/u.test(word) && (word.includes('/') || EXTENSION.test(word));
}

function pathsOf(title: string): readonly string[] {
  const plain = title
    .replaceAll('`', '')
    .replaceAll(/\([^()]*\)/gu, ' ')
    .trim()
    .replace(LEAD, '');
  const words = plain
    .split(BETWEEN)
    .map((word) => word.trim().replace(LINE_END, ''))
    .filter(pathShaped);
  const folder = words.find((word) => word.includes('/'));
  return words.map((word) =>
    word.includes('/') || folder === undefined
      ? word
      : path.posix.join(path.posix.dirname(folder), word),
  );
}

interface Block {
  readonly title: string;
  readonly lines: string[];
}

interface Line {
  readonly text: string;
  readonly level: number;
  readonly title: string;
}

function linesOf(text: string): readonly Line[] {
  let fenced = false;
  return text.split(/\r?\n/u).flatMap((line): readonly Line[] => {
    if (FENCE.test(line)) {
      fenced = !fenced;
      return [];
    }
    const [, marks = '', title = ''] = fenced ? [] : (HEADING.exec(line) ?? []);
    return [{ text: line, level: marks.length, title }];
  });
}

function howLinesOf(text: string): readonly Line[] {
  let inHow = false;
  return linesOf(text).filter((line) => {
    if (line.level > 0 && line.level <= SECTION_LEVEL) inHow = HOW.test(line.title);
    return inHow && (line.level === 0 || line.level >= FILE_LEVEL);
  });
}

function blocksOf(text: string): readonly Block[] {
  const blocks: Block[] = [];
  for (const { level, title, text: line } of howLinesOf(text)) {
    if (level > 0) blocks.push({ title, lines: [] });
    else blocks.at(-1)?.lines.push(line);
  }
  return blocks.filter((block) => !READERS.test(block.title));
}

function filesOf(block: Block): readonly PlannedFile[] {
  const text = block.lines.join('\n');
  const note = Array.from(block.title.matchAll(/\([^()]*\)/gu), ([found]) => found).join(' ');
  const tasks = block.lines
    .filter((line) => TASK_LINE.test(line))
    .flatMap((line) => Array.from(line.matchAll(/`([^`\s]+)`/gu), ([, word = '']) => word))
    .map((word) => word.replace(LINE_END, ''))
    .filter(pathShaped);
  return [...pathsOf(block.title), ...tasks].map((file) => ({ path: file, note, text }));
}

export function redFilesOf(text: string): readonly string[] {
  return (RED_FILES.exec(text)?.[1] ?? '')
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

export function plannedFilesOf(text: string): PlannedFiles {
  return { files: blocksOf(text).flatMap(filesOf), redFiles: redFilesOf(text) };
}

export function isPlanned(plan: PlannedFiles, file: string): boolean {
  return (
    plan.redFiles.includes(file) ||
    plan.files.some((one) => one.path === file) ||
    globMatcherOf(plan.files.map((one) => one.path))(file)
  );
}
