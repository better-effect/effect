export interface Snippet {
  readonly key: string;
  readonly code: string;
}

export interface Replacement {
  readonly key: string;
  readonly replacement: string;
}

export const CONTEXT_CALLS: readonly string[] = ['use', 'fail', 'sleep', 'now', 'waitUntil'];
const CODE_SPAN = /`([^`]+)`/gu;
const PLACEHOLDER_OP = /(?<![\w.$'])op(?![\w<(:'])/gu;
const LEFT_OUT = /…|\[\.\.\.\]|\{ \.\.\. \}/u;
const OPENERS = '([{';
const CLOSERS = ')]}';
const QUOTES = '\'"`';
const CALL_GOES_ON = '(.';

function callOf(names: readonly string[]): RegExp {
  return new RegExp(String.raw`(?<![\w.$'])(?:${names.join('|')})(?=[<(])`, 'gu');
}

function endOfQuote(text: string, start: number): number {
  const end = text.indexOf(text.charAt(start), start + 1);
  return end === -1 ? text.length : end;
}

function endOfCall(text: string, start: number): number {
  let depth = 0;
  for (let index = start; index < text.length; index += 1) {
    const char = text.charAt(index);
    if (QUOTES.includes(char)) index = endOfQuote(text, index);
    else if (OPENERS.includes(char)) depth += 1;
    else if (CLOSERS.includes(char)) {
      depth -= 1;
      const next = text.charAt(index + 1);
      if (depth === 0 && char === ')' && (next === '' || !CALL_GOES_ON.includes(next))) {
        return index + 1;
      }
    }
  }
  return text.length;
}

function callsIn(text: string, names: readonly string[]): readonly string[] {
  const found: string[] = [];
  let end = 0;
  for (const { index } of text.matchAll(callOf(names))) {
    if (index < end) continue;
    end = endOfCall(text, index);
    found.push(text.slice(index, end));
  }
  return found;
}

function withoutEllipsis(code: string): string {
  return code.replaceAll(/([{;:]\s*)…/gu, '$1').replaceAll('=> …', '=> undefined');
}

export function snippetsOf(
  { key, replacement }: Replacement,
  names: readonly string[],
): readonly Snippet[] {
  const spans = [...replacement.matchAll(CODE_SPAN)].map(([, code = '']) => code);
  const prose = replacement.replaceAll(CODE_SPAN, ' ');
  return [...spans.filter((code) => callOf(names).test(code)), ...callsIn(prose, names)]
    .map(withoutEllipsis)
    .filter((code) => !LEFT_OUT.test(code))
    .map((code) => ({ key, code: code.replaceAll(PLACEHOLDER_OP, 'sub') }));
}

export function asFunctions(snippets: readonly Snippet[]): string {
  return snippets
    .map(({ code }, index) => `async function snippet${String(index)}() { ${code} }`)
    .join('\n');
}
