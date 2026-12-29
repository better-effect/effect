import { GENERATED_ATTRIBUTE } from '@better-effect/tools-pr-size/pr-size';

export const GENERATOR_ATTRIBUTE = 'generator';

export const GATE_ATTRIBUTE = 'gate';

export interface GeneratedPattern {
  readonly pattern: string;
  readonly line: number;
  readonly generator: string | undefined;
  readonly gate: string | undefined;
  readonly problem: string | undefined;
}

const SEPARATOR = Object.freeze(/[ \t]+/u);
const ATTRIBUTE_TOKEN = Object.freeze(/^[-!]?[\w.-]+(?:=.*)?$/u);
const COMMENT_PREFIX = '#';
const MACRO_PREFIX = '[attr]';
const QUOTE = '"';
const GENERATED_VALUES: readonly string[] = Object.freeze(['true', 'set']);
const UNSET_PREFIX = '-';
const UNSPECIFIED_PREFIX = '!';

const PROBLEMS = Object.freeze({
  quoted: 'a quoted pattern is not read; write the pattern without quotes or spaces',
  macro: 'a macro line is not read; write the attribute on the pattern line',
  missing: 'the line names no pattern before the attributes',
});

function attributesOf(tokens: readonly string[]): ReadonlyMap<string, string | undefined> {
  const found = new Map<string, string | undefined>();
  for (const token of tokens) {
    const equals = token.indexOf('=');
    if (token.startsWith(UNSET_PREFIX) || token.startsWith(UNSPECIFIED_PREFIX)) {
      found.delete(token.slice(1));
    } else if (equals === -1) {
      found.set(token, 'true');
    } else {
      found.set(token.slice(0, equals), token.slice(equals + 1));
    }
  }
  return found;
}

function isSet(attributes: ReadonlyMap<string, string | undefined>): boolean {
  const value = attributes.get(GENERATED_ATTRIBUTE);
  return value !== undefined && GENERATED_VALUES.includes(value);
}

function problemOf(first: string): string | undefined {
  if (first.startsWith(QUOTE)) return PROBLEMS.quoted;
  if (first.startsWith(MACRO_PREFIX)) return PROBLEMS.macro;
  return ATTRIBUTE_TOKEN.test(first) && first.includes(GENERATED_ATTRIBUTE)
    ? PROBLEMS.missing
    : undefined;
}

function recordOf(text: string, line: number): GeneratedPattern | undefined {
  const [first = '', ...rest] = text.trim().split(SEPARATOR);
  const problem = problemOf(first);
  const attributes = attributesOf(problem === undefined ? rest : [first, ...rest]);
  if (!isSet(attributes)) return undefined;
  return {
    pattern: first,
    line,
    generator: attributes.get(GENERATOR_ATTRIBUTE),
    gate: attributes.get(GATE_ATTRIBUTE),
    problem,
  };
}

export function parseGeneratedPatterns(text: string): readonly GeneratedPattern[] {
  return text
    .split('\n')
    .map((row, index) =>
      row.trim() === '' || row.trim().startsWith(COMMENT_PREFIX)
        ? undefined
        : recordOf(row, index + 1),
    )
    .filter((record): record is GeneratedPattern => record !== undefined);
}

export function renderIgnoreBlock(patterns: readonly GeneratedPattern[]): readonly string[] {
  return patterns.filter(({ problem }) => problem === undefined).map(({ pattern }) => pattern);
}
