import type { Context, CreateOnceRule, ESTree } from '@oxlint/plugins';
import {
  declaresErrorFactory,
  ERROR_FACTORY,
  importsErrorFactory,
  isErrorBaseCall,
} from './module-state-error-base.ts';
import {
  NO_COVER,
  coverOf,
  declaredCover,
  holdsValue,
  operandCover,
  partsCover,
  partsOf,
} from './module-state-cover.ts';
import type { Cover, Literal } from './module-state-cover.ts';
import { isWritten, mayNarrow, mayWrap, mayWrapDefault } from './module-state-fix.ts';
import type { Repair } from './module-state-fix.ts';
import { MESSAGES, reporterOf } from './module-state-messages.ts';
import type { Demand, Reporter } from './module-state-messages.ts';
import {
  boundNamesOf,
  declarationOf,
  declaratorNames,
  hidesBuiltIn,
  moduleVarsOf,
} from './module-state-names.ts';
import { DEFAULT_EXPORT_NAME, publishedNames } from './module-state-published.ts';
import {
  builtInCallee,
  builtInReference,
  FREEZE_CALLEE,
  keyOf,
  unwrap,
} from './module-state-syntax.ts';
import type { Hides } from './readonly-type.ts';

export const MUTATING_REGEX_FLAGS: readonly string[] = Object.freeze(['g', 'y']);

export const READONLY_COLLECTION_TYPES: readonly string[] = Object.freeze([
  'ReadonlyMap',
  'ReadonlySet',
]);

export const COLLECTION_NAMES: readonly string[] = Object.freeze([
  'Map',
  'Set',
  'WeakMap',
  'WeakSet',
]);

export const ANNOTATABLE_COLLECTION_NAMES: readonly string[] = Object.freeze(['Map', 'Set']);

export const PLATFORM_OBJECT = 'Object';

export const SYMBOL_CALLEES: readonly string[] = Object.freeze(['Symbol', 'Symbol.for']);

interface Walk {
  readonly context: Context;
  readonly bound: ReadonlySet<string>;
  readonly errorFactory: boolean;
  readonly names: ReadonlySet<string>;
  readonly hides: Hides;
  readonly fixable: boolean;
  readonly narrowable: boolean;
  readonly written: boolean;
  readonly published: boolean;
  readonly exempt: boolean;
  readonly typed: boolean;
  readonly cover: Cover;
  readonly report: Reporter;
  readonly emit: Reporter;
}

function isCollectionNamed(node: ESTree.Node): node is ESTree.NewExpression {
  if (node.type !== 'NewExpression') return false;
  const callee = unwrap(node.callee);
  let name: string | undefined;
  if (callee.type === 'Identifier') name = callee.name;
  if (callee.type === 'MemberExpression') name = keyOf(callee);
  return name !== undefined && COLLECTION_NAMES.includes(name);
}

function hasReadOnlyType(type: ESTree.TSType | undefined, hides: Hides): boolean {
  return (
    type?.type === 'TSTypeReference' &&
    type.typeName.type === 'Identifier' &&
    READONLY_COLLECTION_TYPES.includes(type.typeName.name) &&
    !hides(type.typeName)
  );
}

function isRegex(node: ESTree.Node): node is ESTree.RegExpLiteral {
  return node.type === 'Literal' && 'regex' in node && Boolean(node.regex);
}

function freezeOf(node: ESTree.Node): Repair {
  return { kind: 'freeze', node };
}

function judgeRegex(
  node: ESTree.RegExpLiteral,
  walk: Walk,
  frozen: boolean,
  written: ESTree.Node = node,
): void {
  const { flags } = node.regex;
  if (MUTATING_REGEX_FLAGS.some((flag) => flags.includes(flag))) walk.report(node, 'statefulRegex');
  else if (!frozen && !walk.exempt) {
    walk.report(node, 'unfrozenRegex', walk.fixable ? [freezeOf(written)] : undefined);
  }
}

function judgeNew(node: ESTree.NewExpression, walk: Walk, annotated: boolean): void {
  const name = builtInReference(node.callee, walk.bound);
  if (name === undefined || !COLLECTION_NAMES.includes(name)) walk.report(node, 'opaqueValue');
  else if (!annotated || !ANNOTATABLE_COLLECTION_NAMES.includes(name)) {
    walk.report(node, 'mutableCollection');
  }
}

function judgeParts(literal: Literal, walk: Walk): void {
  for (const { node: part, key, spread } of partsOf(literal)) {
    const value = unwrap(part);
    const cover = spread ? walk.cover : partsCover(walk.cover, key, walk.hides);
    const held: Walk = { ...walk, cover };
    if (isRegex(value) && !walk.published) judgeRegex(value, held, true);
    else judge(part, held, false);
  }
}

function literalRepairs(
  literal: Literal,
  written: ESTree.Node,
  walk: Walk,
  nested: readonly (readonly Repair[])[],
): readonly Repair[] | undefined {
  if (!walk.exempt) return walk.fixable ? [freezeOf(written), ...nested.flat()] : undefined;
  if (walk.typed || written !== literal) {
    return walk.fixable && nested.length === 0 ? [freezeOf(written)] : undefined;
  }
  return walk.narrowable ? [{ kind: 'const', node: literal }] : undefined;
}

function demandOf(walk: Walk): Demand {
  if (!walk.exempt) return 'published';
  return walk.written ? 'written' : 'local';
}

function judgeUnfrozen(literal: Literal, walk: Walk, written: ESTree.Node): void {
  const nested: (readonly Repair[])[] = [];
  const covered: Walk = {
    ...walk,
    cover: NO_COVER,
    report: (node, messageId, repairs = []) => {
      if (messageId === 'statefulRegex' || isCollectionNamed(node)) walk.emit(node, messageId);
      else if (messageId === 'unfrozenLiteral') nested.push(repairs);
      else if (messageId === 'unfrozenRegex' && walk.published) nested.push(repairs);
    },
  };
  for (const { node } of partsOf(literal)) judge(node, covered, false);
  const repairs = literalRepairs(literal, written, walk, nested);
  walk.report(literal, 'unfrozenLiteral', repairs, demandOf(walk));
}

function judgeFrozen(argument: ESTree.Node, walk: Walk, annotated: boolean): void {
  const node = unwrap(argument);
  const held: Walk = walk.typed ? walk : { ...walk, cover: coverOf(argument, walk.cover) };
  if (isCollectionNamed(node)) judgeNew(node, held, annotated);
  else if (isRegex(node)) judgeRegex(node, held, true);
  else if (node.type === 'ObjectExpression' || node.type === 'ArrayExpression') {
    judgeParts(node, held);
  } else if (!['CallExpression', 'NewExpression', 'TaggedTemplateExpression'].includes(node.type)) {
    judge(node, held, false);
  }
}

function judgeCall(node: ESTree.CallExpression, walk: Walk, annotated: boolean): void {
  const callee = builtInCallee(node.callee, walk.bound) ?? '';
  if (SYMBOL_CALLEES.includes(callee)) return;
  if (walk.fixable && walk.errorFactory && isErrorBaseCall(node)) {
    walk.report(node, 'unfrozenErrorBase', [freezeOf(node)]);
    return;
  }
  const [argument, ...rest] = node.arguments;
  const freezes = callee === FREEZE_CALLEE && rest.length === 0;
  if (freezes && argument !== undefined && argument.type !== 'SpreadElement') {
    judgeFrozen(argument, { ...walk, cover: operandCover(walk.cover) }, annotated);
  } else {
    walk.report(node, 'opaqueValue');
  }
}

function judgeStaticMember(member: ESTree.ClassElement, walk: Walk): void {
  if (member.type !== 'PropertyDefinition' && member.type !== 'AccessorProperty') return;
  if (!member.static || member.value === null) return;
  const fixed = member.type === 'PropertyDefinition' && member.readonly === true;
  const type = member.typeAnnotation?.typeAnnotation;
  const held: Walk = {
    ...walk,
    exempt: fixed && !walk.published,
    typed: type !== undefined,
    cover: type === undefined ? NO_COVER : declaredCover(type, walk.hides),
  };
  judge(member.value, held, fixed && hasReadOnlyType(type, walk.hides));
}

function judgeClass(node: ESTree.Class, walk: Walk): void {
  const own = node.type === 'ClassExpression' ? node.id?.name : undefined;
  const bound = own === undefined ? walk.bound : new Set([...walk.bound, own]);
  const inside: Walk = {
    ...walk,
    bound,
    report: walk.emit,
    fixable: false,
    narrowable: false,
    written: false,
  };
  for (const member of node.body.body) judgeStaticMember(member, inside);
}

function operandsOf(node: ESTree.Node): readonly ESTree.Node[] | undefined {
  if (node.type === 'UnaryExpression') return [node.argument];
  if (node.type === 'BinaryExpression' || node.type === 'LogicalExpression') {
    return [node.left, node.right];
  }
  if (node.type === 'ConditionalExpression') {
    return [node.test, node.consequent, node.alternate];
  }
  return undefined;
}

const PLAIN_FORMS: readonly string[] = Object.freeze([
  'Literal',
  'TemplateLiteral',
  'Identifier',
  'PrivateIdentifier',
  'MemberExpression',
  'FunctionExpression',
  'ArrowFunctionExpression',
]);

function judgeOperation(node: ESTree.Node, walk: Walk): void {
  const operands = operandsOf(node);
  if (operands !== undefined) {
    const held: Walk = { ...walk, cover: operandCover(walk.cover) };
    for (const operand of operands) judge(operand, held, false);
  } else if (!PLAIN_FORMS.includes(node.type)) walk.report(node, 'opaqueValue');
}

function judgeLiteral(literal: Literal, walk: Walk, written: ESTree.Node): void {
  if (walk.exempt && holdsValue(walk.cover)) judgeParts(literal, walk);
  else judgeUnfrozen(literal, walk, written);
}

function judge(value: ESTree.Node, walk: Walk, annotated: boolean): void {
  const node = unwrap(value);
  const held: Walk = walk.typed ? walk : { ...walk, cover: coverOf(value, walk.cover) };
  if (isRegex(node)) judgeRegex(node, held, false, value);
  else if (node.type === 'ObjectExpression' || node.type === 'ArrayExpression') {
    judgeLiteral(node, held, value);
  } else if (node.type === 'NewExpression') judgeNew(node, held, annotated);
  else if (node.type === 'CallExpression') judgeCall(node, held, annotated);
  else if (node.type === 'ClassExpression') judgeClass(node, { ...held, cover: NO_COVER });
  else if (node.type === 'ChainExpression') judge(node.expression, held, annotated);
  else judgeOperation(node, held);
}

function reportRebindable(program: ESTree.Program, context: Context): ReadonlySet<string> {
  const vars = program.body.flatMap(moduleVarsOf);
  const lets = program.body
    .map(declarationOf)
    .filter((node) => node.type === 'VariableDeclaration')
    .filter((node) => node.kind === 'let');
  for (const declaration of [...lets, ...vars]) {
    for (const node of declaration.declarations) context.report({ node, messageId: 'moduleLet' });
  }
  return new Set([...program.body.flatMap(boundNamesOf), ...vars.flatMap(declaratorNames)]);
}

function judgeConstant(declarator: ESTree.VariableDeclarator, walk: Walk): void {
  const { id, init } = declarator;
  if (init === null) return;
  const type = id.type === 'Identifier' ? id.typeAnnotation?.typeAnnotation : undefined;
  const written = isWritten(declarator, walk.context);
  const fixable = !walk.bound.has(PLATFORM_OBJECT) && mayWrap(declarator, walk.context);
  const held: Walk = {
    ...walk,
    written,
    fixable: fixable && !written,
    narrowable: walk.exempt && mayNarrow(declarator, walk.context),
    typed: type !== undefined,
    cover: type === undefined ? NO_COVER : declaredCover(type, walk.hides),
  };
  judge(init, held, hasReadOnlyType(type, walk.hides));
}

function judgeConstants(declaration: ESTree.VariableDeclaration, walk: Walk): void {
  if (declaration.kind === 'let' || declaration.kind === 'var') return;
  for (const declarator of declaration.declarations) judgeConstant(declarator, walk);
}

function approvesErrorFactory(program: ESTree.Program, context: Context): boolean {
  const binding = program.body.find((statement) => boundNamesOf(statement).includes(ERROR_FACTORY));
  return (
    binding !== undefined &&
    (importsErrorFactory(binding) || declaresErrorFactory(declarationOf(binding), context.filename))
  );
}

const VALUELESS_DEFAULTS: readonly string[] = Object.freeze([
  'FunctionDeclaration',
  'TSDeclareFunction',
  'TSInterfaceDeclaration',
]);

function judgeStatement(statement: ESTree.Node, walk: Walk): void {
  const node = declarationOf(statement);
  const isDefault = statement.type === 'ExportDefaultDeclaration';
  const published =
    boundNamesOf(statement).some((name) => walk.names.has(name)) ||
    (isDefault && walk.names.has(DEFAULT_EXPORT_NAME));
  const held: Walk = { ...walk, published };
  if (node.type === 'VariableDeclaration') {
    judgeConstants(node, { ...held, exempt: !published });
  } else if (node.type === 'ClassDeclaration') judgeClass(node, held);
  else if (isDefault && !VALUELESS_DEFAULTS.includes(node.type)) {
    const fixable = !walk.bound.has(PLATFORM_OBJECT) && mayWrapDefault(node, walk.context);
    judge(node, { ...held, fixable }, false);
  }
}

type RuleSchema = Extract<
  NonNullable<NonNullable<CreateOnceRule['meta']>['schema']>,
  readonly unknown[]
>[number];

const NAME_LIST: RuleSchema = { type: 'array', items: { type: 'string' } };

export const noModuleState: CreateOnceRule = {
  meta: {
    type: 'problem',
    fixable: 'code',
    docs: Object.freeze({ description: 'Require every module-level value to be immutable' }),
    schema: [
      {
        type: 'object',
        properties: {
          publicExports: { type: 'object', additionalProperties: NAME_LIST },
        },
        additionalProperties: false,
      },
    ],
    messages: MESSAGES,
  },
  createOnce(context) {
    return {
      Program(program): void {
        const emit = reporterOf(context);
        const walk: Walk = {
          context,
          bound: reportRebindable(program, context),
          errorFactory: approvesErrorFactory(program, context),
          names: publishedNames(context),
          hides: (name) => hidesBuiltIn(name, context),
          fixable: false,
          narrowable: false,
          written: false,
          published: false,
          exempt: false,
          typed: false,
          cover: NO_COVER,
          report: emit,
          emit,
        };
        for (const statement of program.body) judgeStatement(statement, walk);
      },
    };
  },
};
