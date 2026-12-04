export const LINT_CELL_TOKEN: RegExp = Object.freeze(
  /(?<ticks>`+)(?<code>[\s\S]*?)(?<!`)\k<ticks>(?!`)|[(),]|`+|[^`(),\s]+/u,
);
export const LINT_MARKER: RegExp = Object.freeze(/(?:^|\W)[Ll]int$/u);
export const LINT_RULE_NAME: RegExp = Object.freeze(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u);
export const LINT_RULE_REGISTRY: RegExp = Object.freeze(
  /const (?:rules|written)\b[^=]*=\s*(?:Object\.freeze\(\s*)?\{([^}]*)\}/u,
);
export const LINT_RULE_REGISTRY_KEY: RegExp = Object.freeze(
  /^\s*'([a-z][a-z0-9]*(?:-[a-z0-9]+)*)'\s*:/mu,
);

const OPEN = '(';
const CLOSE = ')';
const COMMA = ',';
const SINGLE_FENCE = 1;

interface CellToken {
  readonly text: string;
  readonly name: string | undefined;
}

function ruleName(ticks: string | undefined, code: string | undefined): string | undefined {
  if (ticks?.length !== SINGLE_FENCE || code === undefined) return undefined;
  return LINT_RULE_NAME.test(code) ? code : undefined;
}

function cellTokens(cell: string): readonly CellToken[] {
  const pattern = new RegExp(LINT_CELL_TOKEN, 'gu');
  return Array.from(cell.matchAll(pattern), (match) => ({
    text: match[0],
    name: ruleName(match.groups?.['ticks'], match.groups?.['code']),
  }));
}

function skipParentheticals(tokens: readonly CellToken[], start: number): number {
  let index = start;
  while (tokens[index]?.text === OPEN) {
    let depth = 0;
    do {
      const text = tokens[index]?.text;
      if (text === OPEN) depth += 1;
      if (text === CLOSE) depth -= 1;
      index += 1;
    } while (depth > 0 && index < tokens.length);
  }
  return index;
}

function readList(tokens: readonly CellToken[], start: number, names: Set<string>): number {
  let index = skipParentheticals(tokens, start);
  let expectName = true;
  for (;;) {
    const token = tokens[index];
    if (token === undefined) return index;
    const name: string | undefined = token.name;
    if (expectName && name !== undefined) {
      names.add(name);
      expectName = false;
    } else if (token.text === COMMA) {
      expectName = true;
    } else {
      return index;
    }
    index = skipParentheticals(tokens, index + 1);
  }
}

function isMarker(token: CellToken | undefined): boolean {
  return token !== undefined && token.name === undefined && LINT_MARKER.test(token.text);
}

export function lintRuleNames(cell: string): readonly string[] {
  const tokens = cellTokens(cell);
  const names = new Set<string>();
  let index = 0;
  while (index < tokens.length) {
    index = isMarker(tokens[index]) ? readList(tokens, index + 1, names) : index + 1;
  }
  return [...names];
}

export function registeredRuleNames(text: string): readonly string[] {
  const body = LINT_RULE_REGISTRY.exec(text)?.[1] ?? '';
  const keys = new RegExp(LINT_RULE_REGISTRY_KEY, 'gmu');
  return Array.from(body.matchAll(keys), (match) => match[1] ?? '');
}
