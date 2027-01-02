import type { CreateOnceRule, ESTree, SourceCode, Token } from '@oxlint/plugins';

const MIN_TOKENS = 30;
const MIN_LINE_DISTANCE = 3;
const COPIED_MESSAGE =
  'The implementation repeats the callback type of `{{name}}` from the preceding overload, which can trigger the clone check. Declare a private alias for that exact type before the first overload and its documentation, for example `type Predicate<T> = (value: T, index: number) => unknown`. Use the alias only on the implementation parameter, for example `{{name}}: Predicate<T>`. See https://github.com/better-effect/effect/issues/5355';
const SPLIT_MESSAGE =
  'The implementation repeats the callback type of `{{name}}` from the preceding overload, and a single alias can still trigger the clone check. Extract smaller private types before the first overload and its documentation so each copied run stays below 30 tokens, for example `type ProjectContext = { readonly signal: AbortSignal; readonly retries: number; readonly label: string }`. Declare the private callback with those types, for example `type Project<T, B> = (value: T, index: number, context: ProjectContext) => B | PromiseLike<B>`. Use the callback alias only on the implementation parameter, for example `{{name}}: Project<T, B>`. See https://github.com/better-effect/effect/issues/5355';

interface CallbackParameter {
  readonly identifier: ESTree.BindingIdentifier;
  readonly annotation: ESTree.TSFunctionType;
}

interface PlacedOverload {
  readonly name: string;
  readonly overload: ESTree.Function;
  readonly statement: ESTree.Node;
  readonly statements: readonly ESTree.Node[];
  readonly index: number;
  readonly bodyStart: number;
}

function sameToken(left: Token, right: Token): boolean {
  return left.type === right.type && left.value === right.value;
}

function sameSequence(left: readonly Token[], right: readonly Token[]): boolean {
  return (
    left.length === right.length &&
    left.every((token, index) => {
      const other = right[index];
      return other !== undefined && sameToken(token, other);
    })
  );
}

function significant(tokens: readonly Token[]): boolean {
  const first = tokens[0];
  const last = tokens.at(-1);
  if (first === undefined || last === undefined) return false;
  return (
    tokens.length >= MIN_TOKENS && last.loc.end.line - first.loc.start.line >= MIN_LINE_DISTANCE
  );
}

function suffixTokens(left: readonly Token[], right: readonly Token[]): readonly Token[] {
  const limit = Math.min(left.length, right.length);
  let count = 0;
  while (count < limit) {
    const fromLeft = left.at(-1 - count);
    const fromRight = right.at(-1 - count);
    if (fromLeft === undefined || fromRight === undefined || !sameToken(fromLeft, fromRight)) {
      break;
    }
    count += 1;
  }
  return left.slice(left.length - count);
}

function withTerminator(source: SourceCode, node: ESTree.Node): readonly Token[] {
  const tokens = source.getTokens(node);
  const last = tokens.at(-1);
  if (last === undefined || last.value === ';') return tokens;
  const next = source.getTokenAfter(last);
  return next?.value === ';' ? [...tokens, next] : tokens;
}

function withoutSemicolon(tokens: readonly Token[]): readonly Token[] {
  const last = tokens.at(-1);
  return last?.value === ';' ? tokens.slice(0, -1) : tokens;
}

function headerBeforeBody(
  source: SourceCode,
  statement: ESTree.Node,
  bodyStart: number,
): readonly Token[] {
  return source.getTokens(statement).filter((token) => token.range[0] < bodyStart);
}

function functionTypeOf(type: ESTree.TSType | undefined): ESTree.TSFunctionType | undefined {
  if (type === undefined) return undefined;
  if (type.type === 'TSParenthesizedType') return functionTypeOf(type.typeAnnotation);
  return type.type === 'TSFunctionType' ? type : undefined;
}

function callbackOf(parameter: ESTree.ParamPattern): CallbackParameter | undefined {
  if (parameter.type !== 'Identifier') return undefined;
  const annotation = functionTypeOf(parameter.typeAnnotation?.typeAnnotation);
  if (annotation === undefined) return undefined;
  return { identifier: parameter, annotation };
}

function hasCallback(node: ESTree.Function): boolean {
  return node.params.some((parameter) => callbackOf(parameter) !== undefined);
}

function namedStatement(node: ESTree.Function): ESTree.Node | undefined {
  const { parent } = node;
  if (parent.type === 'ExportNamedDeclaration') return parent;
  if (parent.type === 'Program' || parent.type === 'BlockStatement') return node;
  return undefined;
}

function isStatementList(node: ESTree.Node | null): node is ESTree.Program | ESTree.BlockStatement {
  return node?.type === 'Program' || node?.type === 'BlockStatement';
}

function statementList(statement: ESTree.Node): readonly ESTree.Node[] | undefined {
  const { parent } = statement;
  if (!isStatementList(parent)) return undefined;
  if (parent.type === 'Program') return parent.body;
  return parent.body;
}

function indexOfNode(nodes: readonly ESTree.Node[], target: ESTree.Node): number {
  return nodes.findIndex((node) => node === target);
}

function isDeclaredOverload(node: ESTree.Node | null): node is ESTree.Function {
  return node?.type === 'TSDeclareFunction';
}

function overloadNamed(statement: ESTree.Node, name: string): ESTree.Function | undefined {
  const declared = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
  if (!isDeclaredOverload(declared) || declared.declare === true) return undefined;
  if (declared.id?.name !== name) return undefined;
  return declared;
}

function placedOverload(node: ESTree.Function): PlacedOverload | undefined {
  const name = node.id?.name;
  const body = node.body;
  if (name === undefined || body === null || !hasCallback(node)) return undefined;
  const statement = namedStatement(node);
  if (statement === undefined) return undefined;
  const statements = statementList(statement);
  if (statements === undefined) return undefined;
  const index = indexOfNode(statements, statement);
  const ordinary = statements[index - 1];
  if (ordinary === undefined) return undefined;
  const overload = overloadNamed(ordinary, name);
  if (overload === undefined) return undefined;
  return { name, overload, statement, statements, index, bodyStart: body.range[0] };
}

function spanOf(
  source: SourceCode,
  placed: PlacedOverload,
  ordinaryTokens: readonly Token[],
  header: readonly Token[],
): readonly Token[] {
  const earlier = placed.statements[placed.index - 2];
  if (earlier === undefined || overloadNamed(earlier, placed.name) === undefined) return header;
  return [...suffixTokens(withTerminator(source, earlier), ordinaryTokens), ...header];
}

function repeatedHeader(source: SourceCode, node: ESTree.Function): ESTree.Function | undefined {
  const placed = placedOverload(node);
  if (placed === undefined) return undefined;
  const ordinary = placed.statements[placed.index - 1];
  if (ordinary === undefined) return undefined;
  const ordinaryTokens = withTerminator(source, ordinary);
  const header = withoutSemicolon(ordinaryTokens);
  if (!sameSequence(headerBeforeBody(source, placed.statement, placed.bodyStart), header)) {
    return undefined;
  }
  return significant(spanOf(source, placed, ordinaryTokens, header)) ? placed.overload : undefined;
}

function overloadAnnotation(
  overload: ESTree.Function,
  index: number,
): ESTree.TSFunctionType | undefined {
  const parameter = overload.params[index];
  return parameter === undefined ? undefined : callbackOf(parameter)?.annotation;
}

function repairMessage(
  source: SourceCode,
  implementation: ESTree.TSFunctionType,
  overload: ESTree.TSFunctionType | undefined,
): 'copied' | 'split' {
  if (significant(source.getTokens(implementation))) return 'split';
  if (overload !== undefined && significant(source.getTokens(overload))) return 'split';
  return 'copied';
}

export const noOverloadCallbackCopy: CreateOnceRule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow a callback type copied from an overload into its implementation in repository sources and require a private type on the implementation',
    },
    schema: [],
    messages: {
      copied: COPIED_MESSAGE,
      split: SPLIT_MESSAGE,
    },
  },
  createOnce(context) {
    return {
      FunctionDeclaration(node): void {
        const overload = repeatedHeader(context.sourceCode, node);
        if (overload === undefined) return;
        for (const [index, parameter] of node.params.entries()) {
          const callback = callbackOf(parameter);
          if (callback === undefined) continue;
          context.report({
            node: callback.identifier,
            messageId: repairMessage(
              context.sourceCode,
              callback.annotation,
              overloadAnnotation(overload, index),
            ),
            data: { name: callback.identifier.name },
          });
        }
      },
    };
  },
};
