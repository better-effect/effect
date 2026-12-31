import type { Context, CreateOnceRule, ESTree } from '@oxlint/plugins';
import {
  coverOf,
  declaredCover,
  holdsValue,
  operandCover,
  partsCover,
} from './module-state-cover.ts';
import type { Cover } from './module-state-cover.ts';
import { isErrorBaseCall } from './module-state-error-base.ts';
import { isWritten, mayWrap, mayWrapDefault } from './module-state-fix.ts';
import { demandOf, MESSAGES, reporterOf } from './module-state-messages.ts';
import type { Demand, Reporter } from './module-state-messages.ts';
import {
  approvesErrorFactory,
  declarationOf,
  hidesBuiltIn,
  namesOf,
  reportRebindable,
} from './module-state-names.ts';
import { mayNarrow } from './module-state-narrow.ts';
import type { Repair } from './module-state-narrow.ts';
import { DEFAULT_EXPORT_NAME, publicationOf } from './module-state-published.ts';
import {
  builtInCallee,
  builtInReference,
  FREEZE_CALLEE,
  keyOf,
  unwrap,
} from './module-state-syntax.ts';
import { noConstantRestatement } from './no-constant-restatement.ts';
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
  readonly hides: Hides;
  readonly isPublished: (names: readonly string[]) => boolean;
  readonly sink: (demand: Demand) => Reporter;
  readonly report: Reporter;
  readonly emit: Reporter;
  readonly fixable: boolean;
  readonly published: boolean;
  readonly exempt: boolean;
  readonly cover: Cover;
  readonly declared: boolean;
  readonly typed: boolean;
  readonly narrowable: boolean;
}

type Literal = ESTree.ObjectExpression | ESTree.ArrayExpression;

function isCollectionNamed(node: ESTree.Node): node is ESTree.NewExpression {
  if (node.type !== 'NewExpression') return false;
  const callee = unwrap(node.callee);
  let name: string | undefined;
  if (callee.type === 'Identifier') name = callee.name;
  if (callee.type === 'MemberExpression') name = keyOf(callee);
  return name !== undefined && COLLECTION_NAMES.includes(name);
}

function hasReadOnlyType(
  annotation: ESTree.TSTypeAnnotation | null | undefined,
  hides: Hides,
): boolean {
  const type = annotation?.typeAnnotation;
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

function judgeRegex(
  node: ESTree.RegExpLiteral,
  walk: Walk,
  frozen: boolean,
  written: ESTree.Node = node,
): void {
  const { flags } = node.regex;
  if (MUTATING_REGEX_FLAGS.some((flag) => flags.includes(flag))) walk.report(node, 'statefulRegex');
  else if (!frozen) {
    const repairs: readonly Repair[] = [{ kind: 'freeze', node: written }];
    walk.report(node, 'unfrozenRegex', walk.fixable ? repairs : undefined);
  }
}

function judgeNew(node: ESTree.NewExpression, walk: Walk, annotated: boolean): void {
  const name = builtInReference(node.callee, walk.bound);
  if (name === undefined || !COLLECTION_NAMES.includes(name)) walk.report(node, 'opaqueValue');
  else if (!annotated || !ANNOTATABLE_COLLECTION_NAMES.includes(name)) {
    walk.report(node, 'mutableCollection');
  }
}

function partsOf(literal: Literal): readonly ESTree.Node[] {
  const parts: readonly (ESTree.Node | null)[] =
    literal.type === 'ArrayExpression'
      ? literal.elements
      : literal.properties.map((property) =>
          property.type === 'SpreadElement' ? property : property.value,
        );
  return parts
    .filter((part) => part !== null)
    .map((part) => (part.type === 'SpreadElement' ? part.argument : part));
}

function judgeParts(literal: Literal, walk: Walk): void {
  const inside: Walk = { ...walk, cover: partsCover(walk.cover), declared: false };
  for (const part of partsOf(literal)) {
    const value = unwrap(part);
    if (isRegex(value)) judgeRegex(value, inside, !inside.published, part);
    else judge(part, inside, false);
  }
}

function isNarrowedWhole(literal: Literal, walk: Walk): boolean {
  let reported = false;
  const silent: Reporter = () => undefined;
  const note: Reporter = (_node, messageId) => {
    if (messageId === 'unfrozenLiteral') reported = true;
  };
  judgeParts(literal, {
    ...walk,
    report: note,
    emit: silent,
    sink: () => silent,
    fixable: false,
    cover: 'asserted',
  });
  return !reported;
}

function localRepairs(
  literal: Literal,
  walk: Walk,
  written: ESTree.Node,
  below: number,
): readonly Repair[] | undefined {
  if (walk.typed || written !== literal) {
    return below === 0 ? [{ kind: 'freeze', node: written }] : undefined;
  }
  const narrows = walk.narrowable && isNarrowedWhole(literal, walk);
  return narrows ? [{ kind: 'const', node: written }] : undefined;
}

function judgeUnfrozen(literal: Literal, walk: Walk, written: ESTree.Node): void {
  const nested: Repair[] = [];
  let below = 0;
  const covered: Walk = {
    ...walk,
    cover: partsCover(walk.cover),
    declared: false,
    report: (node, messageId, repairs) => {
      if (messageId === 'statefulRegex' || isCollectionNamed(node)) walk.emit(node, messageId);
      else if (messageId === 'unfrozenLiteral' || messageId === 'unfrozenRegex') {
        below += 1;
        nested.push(...(repairs ?? []));
      }
    },
  };
  for (const part of partsOf(literal)) judge(part, covered, false);
  let repairs: readonly Repair[] | undefined;
  if (walk.fixable) {
    repairs = walk.exempt
      ? localRepairs(literal, walk, written, below)
      : [{ kind: 'freeze', node: written }, ...nested];
  }
  walk.report(literal, 'unfrozenLiteral', repairs);
}

function judgeFrozen(argument: ESTree.Node, walk: Walk, annotated: boolean): void {
  const node = unwrap(argument);
  const inside: Walk = {
    ...walk,
    cover: coverOf(argument, walk.cover, walk.hides),
    declared: false,
  };
  if (isCollectionNamed(node)) judgeNew(node, inside, annotated);
  else if (isRegex(node)) judgeRegex(node, inside, true);
  else if (node.type === 'ObjectExpression' || node.type === 'ArrayExpression') {
    judgeParts(node, inside);
  } else if (!['CallExpression', 'NewExpression', 'TaggedTemplateExpression'].includes(node.type)) {
    judge(node, inside, false);
  }
}

function judgeCall(node: ESTree.CallExpression, walk: Walk, annotated: boolean): void {
  const callee = builtInCallee(node.callee, walk.bound) ?? '';
  if (SYMBOL_CALLEES.includes(callee)) return;
  if (walk.fixable && walk.errorFactory && isErrorBaseCall(node)) {
    walk.report(node, 'unfrozenErrorBase', [{ kind: 'freeze', node }]);
    return;
  }
  const [argument, ...rest] = node.arguments;
  const freezes = callee === FREEZE_CALLEE && rest.length === 0;
  if (freezes && argument !== undefined && argument.type !== 'SpreadElement') {
    judgeFrozen(argument, walk, annotated);
  } else {
    walk.report(node, 'opaqueValue');
  }
}

function judgeStaticMember(member: ESTree.ClassElement, walk: Walk): void {
  if (member.type !== 'PropertyDefinition' && member.type !== 'AccessorProperty') return;
  if (!member.static || member.value === null) return;
  const fixed = member.type === 'PropertyDefinition' && member.readonly === true;
  const exempt = fixed && !walk.published;
  const report = walk.sink(exempt ? 'local' : 'published');
  const declared = declaredCover(member.typeAnnotation, walk.hides);
  judge(
    member.value,
    {
      ...walk,
      report,
      emit: report,
      exempt,
      cover: declared ?? 'none',
      declared: declared !== undefined,
      typed: declared !== undefined,
      narrowable: false,
    },
    fixed && hasReadOnlyType(member.typeAnnotation, walk.hides),
  );
}

function judgeClass(node: ESTree.Class, walk: Walk): void {
  const own = node.type === 'ClassExpression' ? node.id?.name : undefined;
  const bound = own === undefined ? walk.bound : new Set([...walk.bound, own]);
  const inside: Walk = { ...walk, bound, fixable: false };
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
  if (operands !== undefined) for (const operand of operands) judge(operand, walk, false);
  else if (!PLAIN_FORMS.includes(node.type)) walk.report(node, 'opaqueValue');
}

function judgeLiteral(literal: Literal, walk: Walk, written: ESTree.Node): void {
  if (walk.exempt && holdsValue(walk.cover)) judgeParts(literal, walk);
  else judgeUnfrozen(literal, walk, written);
}

function judge(value: ESTree.Node, walk: Walk, annotated: boolean): void {
  const node = unwrap(value);
  const cover = walk.declared ? walk.cover : coverOf(value, walk.cover, walk.hides);
  const here: Walk = { ...walk, cover, declared: false };
  const passed: Walk = { ...here, cover: operandCover(cover) };
  if (isRegex(node)) judgeRegex(node, here, here.exempt, value);
  else if (node.type === 'ObjectExpression' || node.type === 'ArrayExpression') {
    judgeLiteral(node, here, value);
  } else if (node.type === 'NewExpression') judgeNew(node, here, annotated);
  else if (node.type === 'CallExpression') judgeCall(node, passed, annotated);
  else if (node.type === 'ClassExpression') judgeClass(node, here);
  else if (node.type === 'ChainExpression') judge(node.expression, here, annotated);
  else judgeOperation(node, passed);
}

function judgeConstant(declarator: ESTree.VariableDeclarator, walk: Walk, fixed: boolean): void {
  const { id, init } = declarator;
  if (init === null) return;
  const { context, hides } = walk;
  const published = walk.isPublished(namesOf(id));
  const exempt = fixed && !published;
  const written = isWritten(declarator, context);
  const report = walk.sink(demandOf(exempt, written));
  const declared = declaredCover(id.typeAnnotation, hides);
  const fixable = !walk.bound.has(PLATFORM_OBJECT) && !written && mayWrap(declarator, context);
  judge(
    init,
    {
      ...walk,
      report,
      emit: report,
      fixable,
      published,
      exempt,
      cover: declared ?? 'none',
      declared: declared !== undefined,
      typed: declared !== undefined,
      narrowable: exempt && mayNarrow(declarator, context),
    },
    id.type === 'Identifier' && hasReadOnlyType(id.typeAnnotation, hides),
  );
}

function judgeConstants(declaration: ESTree.VariableDeclaration, walk: Walk): void {
  if (declaration.kind === 'let' || declaration.kind === 'var') return;
  const fixed = declaration.kind === 'const';
  for (const declarator of declaration.declarations) judgeConstant(declarator, walk, fixed);
}

const VALUELESS_DEFAULTS: readonly string[] = Object.freeze([
  'FunctionDeclaration',
  'TSDeclareFunction',
  'TSInterfaceDeclaration',
]);

function judgeStatement(statement: ESTree.Node, walk: Walk): void {
  const node = declarationOf(statement);
  if (node.type === 'VariableDeclaration') judgeConstants(node, walk);
  else if (node.type === 'ClassDeclaration') {
    const names = namesOf(node.id);
    const anonymous = statement.type === 'ExportDefaultDeclaration' && names.length === 0;
    const published = walk.isPublished(anonymous ? [DEFAULT_EXPORT_NAME] : names);
    judgeClass(node, { ...walk, published });
  } else if (
    statement.type === 'ExportDefaultDeclaration' &&
    !VALUELESS_DEFAULTS.includes(node.type)
  ) {
    const fixable = !walk.bound.has(PLATFORM_OBJECT) && mayWrapDefault(node, walk.context);
    const published = walk.isPublished([DEFAULT_EXPORT_NAME]);
    judge(node, { ...walk, fixable, published }, false);
  }
}

export const noModuleState: CreateOnceRule = {
  meta: {
    type: 'problem',
    fixable: 'code',
    docs: Object.freeze({ description: 'Require every module-level value to be immutable' }),
    schema: noConstantRestatement.meta?.schema ?? [],
    messages: MESSAGES,
  },
  createOnce(context) {
    return {
      Program(program): void {
        const sink = (demand: Demand): Reporter => reporterOf(context, demand);
        const emit = sink('published');
        const walk: Walk = {
          context,
          bound: reportRebindable(program, context),
          errorFactory: approvesErrorFactory(program, context),
          hides: (name) => hidesBuiltIn(name, context),
          isPublished: publicationOf(program, context),
          sink,
          report: emit,
          emit,
          fixable: false,
          published: false,
          exempt: false,
          cover: 'none',
          declared: false,
          typed: false,
          narrowable: false,
        };
        for (const statement of program.body) judgeStatement(statement, walk);
      },
    };
  },
};
