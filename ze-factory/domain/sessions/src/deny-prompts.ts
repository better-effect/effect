import { freshOf } from '@better-effect/zf-harness-contract';
import type { DenyPrompt } from '@better-effect/zf-harness-contract';
import { LAST_LINE_MAX, bottomOf } from './dialogs.ts';

export const FOOTER_WINDOW = 3;
export const MIN_OPTIONS = 2;

const OPTION: Readonly<RegExp> = Object.freeze(/^\s*([❯›])?\s*(\d+)\.\s+(.*?)\s*$/u);
const ONE_DIGIT: Readonly<RegExp> = Object.freeze(/^[1-9]$/u);

export interface Denial {
  readonly prompt: DenyPrompt;
  readonly keys: readonly string[];
  readonly what: string;
}

interface Option {
  readonly number: string;
  readonly text: string;
  readonly marked: boolean;
}

interface Block {
  readonly options: readonly Option[];
  readonly titleAt: number;
}

function optionOf(line: string): Option | undefined {
  const found = OPTION.exec(line);
  const number = found?.[2];
  const text = found?.[3];
  if (number === undefined || text === undefined) return undefined;
  return { number, text, marked: found?.[1] !== undefined };
}

function footerAt(lines: readonly string[], prompt: DenyPrompt): number {
  const from = Math.max(0, lines.length - FOOTER_WINDOW);
  return lines.findLastIndex((line, at) => at >= from && freshOf(prompt.footer).test(line.trim()));
}

function blockAbove(lines: readonly string[], footer: number): Block | undefined {
  const options: Option[] = [];
  let at = footer - 1;
  for (
    let option = optionOf(lines[at] ?? '');
    option !== undefined;
    option = optionOf(lines[at] ?? '')
  ) {
    options.unshift(option);
    at -= 1;
  }
  return options.length < MIN_OPTIONS || at < 0 ? undefined : { options, titleAt: at };
}

function onlyOne(options: readonly Option[], pattern: Readonly<RegExp>): Option | undefined {
  const hits = options.filter((option) => freshOf(pattern).test(option.text));
  return hits.length === 1 ? hits[0] : undefined;
}

function keysOf(prompt: DenyPrompt, options: readonly Option[]): readonly string[] | undefined {
  const allow = onlyOne(options, prompt.allow);
  const deny = onlyOne(options, prompt.deny);
  if (allow === undefined || deny === undefined || allow === deny) return undefined;
  if (options.filter((option) => option.marked).length !== 1) return undefined;
  return ONE_DIGIT.test(deny.number) ? [deny.number, ...prompt.after] : undefined;
}

function whatOf(line: string): string {
  return line.trim().replaceAll(/\s+/gu, ' ').slice(0, LAST_LINE_MAX);
}

function denialOf(lines: readonly string[], prompt: DenyPrompt): Denial | undefined {
  const footer = footerAt(lines, prompt);
  const block = footer < 0 ? undefined : blockAbove(lines, footer);
  if (block === undefined) return undefined;
  const region = lines.slice(block.titleAt, footer + 1).join('\n');
  if (!prompt.patterns.every((pattern) => freshOf(pattern).test(region))) return undefined;
  const keys = keysOf(prompt, block.options);
  return keys === undefined
    ? undefined
    : { prompt, keys, what: whatOf(lines[block.titleAt] ?? '') };
}

export function denialFor(screen: string, prompts: readonly DenyPrompt[]): Denial | undefined {
  const lines = bottomOf(screen).split('\n');
  for (const prompt of prompts) {
    const found = denialOf(lines, prompt);
    if (found !== undefined) return found;
  }
  return undefined;
}
