import ts from 'typescript';

const MASK = 'x';

const OPERAND_END: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.Identifier,
  ts.SyntaxKind.NumericLiteral,
  ts.SyntaxKind.StringLiteral,
  ts.SyntaxKind.NoSubstitutionTemplateLiteral,
  ts.SyntaxKind.RegularExpressionLiteral,
  ts.SyntaxKind.TemplateTail,
  ts.SyntaxKind.CloseParenToken,
  ts.SyntaxKind.CloseBracketToken,
  ts.SyntaxKind.ThisKeyword,
  ts.SyntaxKind.SuperKeyword,
  ts.SyntaxKind.TrueKeyword,
  ts.SyntaxKind.FalseKeyword,
  ts.SyntaxKind.NullKeyword,
  ts.SyntaxKind.PlusPlusToken,
  ts.SyntaxKind.MinusMinusToken,
  ts.SyntaxKind.ExclamationToken,
]);

const STAR_AFTER_KEYWORD: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.ImportKeyword,
  ts.SyntaxKind.ExportKeyword,
  ts.SyntaxKind.FunctionKeyword,
  ts.SyntaxKind.YieldKeyword,
]);

const STAR_STATEMENT_START: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.OpenBraceToken,
  ts.SyntaxKind.CloseBraceToken,
  ts.SyntaxKind.SemicolonToken,
  ts.SyntaxKind.CommaToken,
  ts.SyntaxKind.StaticKeyword,
  ts.SyntaxKind.AsyncKeyword,
]);

const STAR_TOKENS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.AsteriskToken,
  ts.SyntaxKind.AsteriskAsteriskToken,
  ts.SyntaxKind.AsteriskEqualsToken,
  ts.SyntaxKind.AsteriskAsteriskEqualsToken,
]);

const LITERAL_TOKENS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.StringLiteral,
  ts.SyntaxKind.RegularExpressionLiteral,
]);

const COMMENT_TOKENS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.SingleLineCommentTrivia,
  ts.SyntaxKind.MultiLineCommentTrivia,
]);

const TRIVIA_TOKENS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.WhitespaceTrivia,
  ts.SyntaxKind.NewLineTrivia,
  ...COMMENT_TOKENS,
]);

interface Token {
  readonly kind: ts.SyntaxKind;
  readonly start: number;
  readonly end: number;
}

function endsOperand(kind: ts.SyntaxKind | undefined): boolean {
  return kind !== undefined && OPERAND_END.has(kind);
}

function templateEnd(text: string, start: number): number {
  let depth = 0;
  let index = start + 1;
  while (index < text.length) {
    const char = text[index];
    if (char === '\\') {
      index += 2;
      continue;
    }
    if (char === '`' && depth === 0) return index + 1;
    if (char === '$' && text[index + 1] === '{') {
      depth += 1;
      index += 2;
      continue;
    }
    if (char === '}' && depth > 0) {
      depth -= 1;
      index += 1;
      continue;
    }
    index += 1;
  }
  return text.length;
}

function maskedTemplates(text: string): string {
  const chars = text.split('');
  let index = 0;
  while (index < text.length) {
    if (text[index] !== '`') {
      index += 1;
      continue;
    }
    const end = templateEnd(text, index);
    for (let position = index; position < end; position += 1) chars[position] = MASK;
    index = end;
  }
  return chars.join('');
}

interface Scanned {
  readonly masked: string;
  readonly tokens: readonly Token[];
  readonly comments: boolean;
}

function maskRange(chars: string[], start: number, end: number): void {
  for (let position = start; position < end; position += 1) chars[position] = MASK;
}

interface ScanState {
  readonly chars: string[];
  readonly tokens: Token[];
  comments: boolean;
}

function pushToken(state: ScanState, kind: ts.SyntaxKind, start: number, end: number): void {
  if (LITERAL_TOKENS.has(kind)) maskRange(state.chars, start, end);
  state.tokens.push({ kind, start, end });
}

function step(scanner: ts.Scanner, state: ScanState, kind: ts.SyntaxKind): ts.SyntaxKind {
  const start = scanner.getTokenStart();
  const end = scanner.getTokenEnd();
  if (TRIVIA_TOKENS.has(kind)) {
    if (COMMENT_TOKENS.has(kind)) state.comments = true;
    return scanner.scan();
  }
  if (kind !== ts.SyntaxKind.SlashToken && kind !== ts.SyntaxKind.SlashEqualsToken) {
    pushToken(state, kind, start, end);
    return scanner.scan();
  }
  if (endsOperand(state.tokens.at(-1)?.kind)) {
    pushToken(state, kind, start, end);
    return scanner.scan();
  }
  const rescanned = scanner.reScanSlashToken();
  pushToken(state, rescanned, scanner.getTokenStart(), scanner.getTokenEnd());
  return scanner.scan();
}

function scan(text: string): Scanned {
  const masked = maskedTemplates(text);
  const state: ScanState = { chars: masked.split(''), tokens: [], comments: false };
  const scanner = ts.createScanner(
    ts.ScriptTarget.Latest,
    false,
    ts.LanguageVariant.Standard,
    masked,
  );
  let kind = scanner.scan();
  while (kind !== ts.SyntaxKind.EndOfFileToken) kind = step(scanner, state, kind);
  return { masked: state.chars.join(''), tokens: state.tokens, comments: state.comments };
}

function quantifierAfter(tokens: readonly Token[], index: number): boolean {
  const next = tokens[index + 1];
  if (next === undefined) return false;
  if (next.kind === ts.SyntaxKind.PlusToken || next.kind === ts.SyntaxKind.AsteriskToken) {
    return true;
  }
  return (
    next.kind === ts.SyntaxKind.OpenBraceToken &&
    tokens[index + 2]?.kind === ts.SyntaxKind.NumericLiteral
  );
}

function classWithQuantifier(tokens: readonly Token[]): boolean {
  const stack: boolean[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === undefined) continue;
    if (token.kind === ts.SyntaxKind.OpenBracketToken) {
      stack.push(endsOperand(tokens[index - 1]?.kind));
    } else if (token.kind === ts.SyntaxKind.CloseBracketToken) {
      const computed = stack.pop() ?? false;
      if (!computed && quantifierAfter(tokens, index)) return true;
    }
  }
  return false;
}

function starHasCodeUse(tokens: readonly Token[], index: number): boolean {
  const previous = tokens[index - 1];
  if (previous !== undefined) {
    if (endsOperand(previous.kind)) return true;
    if (STAR_AFTER_KEYWORD.has(previous.kind)) return true;
  }
  const startsStatement = previous === undefined || STAR_STATEMENT_START.has(previous.kind);
  if (!startsStatement) return false;
  const next = tokens[index + 1];
  if (next === undefined) return false;
  if (next.kind === ts.SyntaxKind.OpenBracketToken) return true;
  return (
    next.kind === ts.SyntaxKind.Identifier &&
    tokens[index + 2]?.kind === ts.SyntaxKind.OpenParenToken
  );
}

function hasWildcardStar(tokens: readonly Token[]): boolean {
  return tokens.some(
    (token, index) => STAR_TOKENS.has(token.kind) && !starHasCodeUse(tokens, index),
  );
}

export function isPatternLike(text: string): boolean {
  const { masked, tokens, comments } = scan(text);
  if (comments) return true;
  if (!/[A-Za-z0-9_]/.test(masked)) return true;
  if (/\.[*+?]/.test(masked)) return true;
  const trimmed = masked.trim();
  if (trimmed.startsWith('^') || trimmed.endsWith('$')) return true;
  if (/\(\?[:=!<]/.test(masked)) return true;
  if (/\\[dDwWsSbB]/.test(masked)) return true;
  if (classWithQuantifier(tokens)) return true;
  return hasWildcardStar(tokens);
}
