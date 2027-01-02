import type { Context, Variable } from '@oxlint/plugins';
import {
  asNode,
  descendantNodes,
  enclosing,
  identifierName,
  isRecord,
  nameOrValueOf,
  nodesOf,
  parentOf,
  rangeOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { writtenApartFromDeclaration } from '../../kit/core-callee.ts';
import { isFunctionNode } from '../../kit/core-ops.ts';
import { durationToMs } from '../../kit/duration.ts';
import { applyEdits } from '../../kit/edits.ts';
import type { Edit } from '../../kit/edits.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectMember } from '../../kit/effect-bindings.ts';
import { declaredNames, emittedNameAt, isEmittedCallee } from '../../kit/emitted-names.ts';
import { childOf, declaredVariablesAt, scopeAt, visibleVariable } from '../../kit/node-guards.ts';
import { planOptions } from '../migrate-concurrency/options.ts';
import { replaceFix, textOf } from './cache-file.ts';
import type { CacheFile } from './cache-file.ts';

const RESOLVER_MEMBERS: ReadonlySet<string> = new Set(['makeBatched', 'batchN', 'setDelay']);

const BUILT_IN_LISTS: ReadonlySet<string> = new Set(['ReadonlyArray', 'Array']);

const LOOP_KEYS: ReadonlySet<string> = new Set(['concurrency', 'discard']);

type Built = readonly [fn: NodeRecord, limits: ReadonlyMap<string, string>];

type Completion = Readonly<Record<'completion' | 'value', NodeRecord>>;

type Names = Readonly<Record<'batch' | 'run' | 'allSettled', string>>;

interface Loader {
  readonly fn: NodeRecord;
  readonly param: NodeRecord;
  readonly annotation: NodeRecord;
  readonly element: NodeRecord;
  readonly variable: Variable;
}

interface Loop extends Completion {
  readonly call: NodeRecord;
  readonly list: NodeRecord;
  readonly callback: NodeRecord;
  readonly options: string;
}

interface Body {
  readonly body: NodeRecord;
  readonly loop: Loop;
  readonly statement?: NodeRecord;
}

const startOf = (node: NodeRecord): number => rangeOf(node)[0];

const endOf = (node: NodeRecord): number => rangeOf(node)[1];

const argumentsOf = (call: NodeRecord): readonly NodeRecord[] => nodesOf(call['arguments']);

function memberOf(file: CacheFile, node: NodeRecord): EffectMember | undefined {
  const callee = node['callee'];
  if (node['type'] !== 'CallExpression' || !isRecord(callee)) return undefined;
  return resolveEffectMember(asNode(callee), file.bindings);
}

function isMember(file: CacheFile, node: NodeRecord, module: string, member: string): boolean {
  const use = memberOf(file, node);
  return use?.module === module && use.member === member;
}

function isResolverMember(use: EffectMember | undefined): use is EffectMember {
  return use?.module === 'RequestResolver' && RESOLVER_MEMBERS.has(use.member);
}

function limitText(file: CacheFile, key: string, node: NodeRecord): string | undefined {
  if (key === 'window') return durationToMs(asNode(node), file.bindings, file.sourceCode);
  const value = node['value'];
  const isCount = typeof value === 'number' && Number.isInteger(value) && value > 0;
  return node['type'] === 'Literal' && isCount ? textOf(file, node) : undefined;
}

function builtOf(
  file: CacheFile,
  call: NodeRecord,
  limits: ReadonlyMap<string, string>,
): Built | undefined {
  const use = memberOf(file, call);
  if (!isResolverMember(use)) return undefined;
  const [first, limit, extra] = argumentsOf(call);
  if (first === undefined || extra !== undefined) return undefined;
  if (use.member === 'makeBatched') return limit === undefined ? [first, limits] : undefined;
  const key = use.member === 'batchN' ? 'maxBatch' : 'window';
  if (limit === undefined || limits.has(key)) return undefined;
  const text = limitText(file, key, limit);
  return text === undefined ? undefined : builtOf(file, first, new Map(limits).set(key, text));
}

function optionsText(limits: ReadonlyMap<string, string>): string {
  const keys = ['maxBatch', 'window'].filter((key) => limits.has(key));
  const parts = keys.map((key) => `${key}: ${String(limits.get(key))}`);
  return parts.length === 0 ? '' : `, { ${parts.join(', ')} }`;
}

function variableOf(file: CacheFile, holder: NodeRecord, id: NodeRecord): Variable | undefined {
  const name = identifierName(id);
  return declaredVariablesAt(file.sourceCode, holder).find((variable) => variable.name === name);
}

function isListRead(node: NodeRecord, variable: Variable): boolean {
  const isReference = variable.references.some((reference) => {
    const identifier: unknown = reference.identifier;
    return identifier === node;
  });
  return isReference && !writtenApartFromDeclaration(variable);
}

function isPlainArrow(node: NodeRecord): boolean {
  return (
    node['type'] === 'ArrowFunctionExpression' &&
    node['async'] !== true &&
    !isRecord(node['returnType'])
  );
}

function builtInElement(file: CacheFile, type: NodeRecord): NodeRecord | undefined {
  const name = identifierName(type['typeName']);
  if (name === undefined || !BUILT_IN_LISTS.has(name)) return undefined;
  if (declaredNames(file.sourceCode).has(name)) return undefined;
  const [element, extra] = nodesOf(childOf(type, 'typeArguments')?.['params']);
  return extra === undefined ? element : undefined;
}

function elementOf(file: CacheFile, type: NodeRecord): NodeRecord | undefined {
  const isReadonly = type['type'] === 'TSTypeOperator' && type['operator'] === 'readonly';
  const list = isReadonly ? childOf(type, 'typeAnnotation') : type;
  const element =
    list?.['type'] === 'TSArrayType' ? childOf(list, 'elementType') : builtInElement(file, type);
  return element?.['type'] === 'TSTypeReference' ? element : undefined;
}

function loaderOf(file: CacheFile, fn: NodeRecord): Loader | undefined {
  const [param, extra] = nodesOf(fn['params']);
  if (!isPlainArrow(fn) || param === undefined || extra !== undefined) return undefined;
  const annotation = childOf(param, 'typeAnnotation');
  if (annotation === undefined) return undefined;
  const type = childOf(annotation, 'typeAnnotation');
  const element = type === undefined ? undefined : elementOf(file, type);
  const variable = variableOf(file, fn, param);
  if (element === undefined || variable === undefined) return undefined;
  return { fn, param, annotation, element, variable };
}

function isItemRead(file: CacheFile, callback: NodeRecord, node: NodeRecord): boolean {
  const [item] = nodesOf(callback['params']);
  const variable = item === undefined ? undefined : variableOf(file, callback, item);
  return variable !== undefined && isListRead(node, variable);
}

function completionOf(file: CacheFile, callback: NodeRecord): Completion | undefined {
  const body = childOf(callback, 'body');
  if (!isPlainArrow(callback) || body === undefined) return undefined;
  if (!isMember(file, body, 'Request', 'completeEffect')) return undefined;
  const [request, value, extra] = argumentsOf(body);
  if (request === undefined || !isItemRead(file, callback, request)) return undefined;
  if (value === undefined || value['type'] === 'SpreadElement' || extra !== undefined) {
    return undefined;
  }
  return { completion: body, value };
}

function isLoopKey(property: NodeRecord): boolean {
  if (property['type'] !== 'Property' || property['computed'] === true) return false;
  return LOOP_KEYS.has(nameOrValueOf(property['key']) ?? '');
}

function loopOptions(file: CacheFile, options: NodeRecord | undefined): string | undefined {
  if (options !== undefined && !nodesOf(options['properties']).every(isLoopKey)) return undefined;
  const planned = planOptions(file.sourceCode, options);
  return planned.kind === 'ok' ? planned.text : undefined;
}

function loopOf(file: CacheFile, node: NodeRecord, loader: Loader): Loop | undefined {
  if (!isMember(file, node, 'Effect', 'forEach')) return undefined;
  const [list, callback, given, extra] = argumentsOf(node);
  if (list === undefined || callback === undefined || extra !== undefined) return undefined;
  if (!isListRead(list, loader.variable)) return undefined;
  const completion = completionOf(file, callback);
  const options = loopOptions(file, given);
  if (completion === undefined || options === undefined) return undefined;
  return { ...completion, call: node, list, callback, options };
}

function isPlainGenerator(fn: NodeRecord): boolean {
  if (fn['type'] !== 'FunctionExpression' || fn['generator'] !== true) return false;
  if (fn['async'] === true || isRecord(fn['returnType'])) return false;
  return !descendantNodes(fn).some(
    (node) => node['type'] === 'ReturnStatement' && enclosing(node, isFunctionNode) === fn,
  );
}

function delegatedOf(statement: NodeRecord): NodeRecord | undefined {
  if (statement['type'] !== 'ExpressionStatement') return undefined;
  const expression = childOf(statement, 'expression');
  if (expression?.['type'] !== 'YieldExpression' || expression['delegate'] !== true) {
    return undefined;
  }
  return childOf(expression, 'argument');
}

function generatorBody(file: CacheFile, body: NodeRecord, loader: Loader): Body | undefined {
  if (!isMember(file, body, 'Effect', 'gen')) return undefined;
  const [generator, extra] = argumentsOf(body);
  if (generator === undefined || extra !== undefined || !isPlainGenerator(generator)) {
    return undefined;
  }
  const statement = nodesOf(childOf(generator, 'body')?.['body']).at(-1);
  if (statement === undefined) return undefined;
  const delegated = delegatedOf(statement);
  const loop = delegated === undefined ? undefined : loopOf(file, delegated, loader);
  return loop === undefined ? undefined : { body, loop, statement };
}

function bodyOf(file: CacheFile, loader: Loader): Body | undefined {
  const body = childOf(loader.fn, 'body');
  if (body === undefined) return undefined;
  const loop = loopOf(file, body, loader);
  return loop === undefined ? generatorBody(file, body, loader) : { body, loop };
}

function hasOneCompletion(file: CacheFile, fn: NodeRecord): boolean {
  const nodes = descendantNodes(fn);
  const calls = nodes.filter((node) => memberOf(file, node)?.module === 'Request');
  return calls.length === 1 && !nodes.some((node) => identifierName(node) === 'context');
}

function namesOf(
  file: CacheFile,
  call: NodeRecord,
  loader: Loader,
  found: Body,
): Names | undefined {
  const { sourceCode } = file;
  const batch = emittedNameAt(sourceCode, 'batch', call, call);
  const run = emittedNameAt(sourceCode, 'run', found.body, loader.fn);
  const allSettled = emittedNameAt(sourceCode, 'allSettled', found.loop.call, loader.fn);
  if (batch === undefined || run === undefined || allSettled === undefined) return undefined;
  return { batch, run, allSettled };
}

function bracketsOf(file: CacheFile, value: NodeRecord): readonly [string, string] {
  const isNeeded = value['type'] === 'SequenceExpression' || textOf(file, value).startsWith('{');
  return isNeeded ? ['(', ')'] : ['', ''];
}

function bodyEdits(file: CacheFile, loader: Loader, found: Body, names: Names): readonly Edit[] {
  const { param, annotation, element } = loader;
  const { call, list, callback, completion, value, options } = found.loop;
  const { body, statement } = found;
  const isDirect = statement === undefined;
  const wrapped: readonly Edit[] = isDirect
    ? []
    : [
        { range: [startOf(body), startOf(body)], text: `${names.run}(` },
        { range: [startOf(statement), startOf(statement)], text: 'return ' },
        { range: [endOf(body), endOf(body)], text: ', {}, context)' },
      ];
  const [open, close] = bracketsOf(file, value);
  const head = `${names.allSettled}(`;
  const tail = `), ${options})`;
  const parameters = `${String(identifierName(param))}: readonly ${textOf(file, element)}[], context`;
  return [
    { range: [startOf(param), endOf(annotation)], text: parameters },
    { range: [startOf(call), startOf(list)], text: isDirect ? `${names.run}(${head}` : head },
    { range: [endOf(list), startOf(callback)], text: '.map(' },
    { range: [startOf(completion), startOf(value)], text: open },
    { range: [endOf(value), endOf(completion)], text: close },
    { range: [endOf(callback), endOf(call)], text: isDirect ? `${tail}, {}, context)` : tail },
    ...wrapped,
  ];
}

function constName(call: NodeRecord): NodeRecord | undefined {
  const declarator = parentOf(call);
  if (declarator?.['type'] !== 'VariableDeclarator' || declarator['init'] !== call) {
    return undefined;
  }
  const id = childOf(declarator, 'id');
  if (id?.['type'] !== 'Identifier' || isRecord(id['typeAnnotation'])) return undefined;
  return parentOf(declarator)?.['kind'] === 'const' ? id : undefined;
}

function isKnownUse(file: CacheFile, identifier: NodeRecord): boolean {
  const parent = parentOf(identifier);
  if (parent?.['type'] === 'ExportSpecifier') return parent['local'] === identifier;
  if (parent?.['type'] !== 'CallExpression') return false;
  if (parent['callee'] === identifier) return true;
  const given = argumentsOf(parent);
  return (
    given.length === 2 && given[1] === identifier && isMember(file, parent, 'Effect', 'request')
  );
}

function hasOnlyKnownUses(file: CacheFile, id: NodeRecord): boolean {
  const declarator = parentOf(id);
  const variable = declarator === undefined ? undefined : variableOf(file, declarator, id);
  if (variable === undefined) return false;
  return variable.references.every((reference) => {
    const identifier: unknown = reference.identifier;
    return identifier === id || (isRecord(identifier) && isKnownUse(file, identifier));
  });
}

function resolverText(file: CacheFile, call: NodeRecord): string | undefined {
  const id = constName(call);
  const built = builtOf(file, call, new Map());
  if (id === undefined || built === undefined || !hasOnlyKnownUses(file, id)) return undefined;
  const [fn, limits] = built;
  const loader = loaderOf(file, fn);
  if (loader === undefined || !hasOneCompletion(file, loader.fn)) return undefined;
  const found = bodyOf(file, loader);
  const names = found === undefined ? undefined : namesOf(file, call, loader, found);
  if (found === undefined || names === undefined) return undefined;
  const edits = bodyEdits(file, loader, found, names);
  const written = applyEdits(file.sourceCode, rangeOf(loader.fn), edits);
  return `${names.batch}(${written}${optionsText(limits)})`;
}

function constInit(file: CacheFile, identifier: NodeRecord): NodeRecord | undefined {
  const name = identifierName(identifier);
  if (name === undefined) return undefined;
  const variable = visibleVariable(scopeAt(file.sourceCode, identifier), name);
  const definition = variable?.defs.find((entry) => entry.type === 'Variable');
  const declarator: unknown = definition?.node;
  if (!isRecord(declarator) || identifierName(declarator['id']) !== name) return undefined;
  return parentOf(declarator)?.['kind'] === 'const' ? childOf(declarator, 'init') : undefined;
}

function isBatched(file: CacheFile, identifier: NodeRecord): boolean {
  const init = constInit(file, identifier);
  if (init?.['type'] !== 'CallExpression') return false;
  return (
    isEmittedCallee(file.sourceCode, init['callee'], 'batch') ||
    resolverText(file, init) !== undefined
  );
}

function requestText(file: CacheFile, call: NodeRecord): string | undefined {
  const [request, resolver, extra] = argumentsOf(call);
  if (request === undefined || resolver === undefined || extra !== undefined) return undefined;
  if (request['type'] === 'SpreadElement' || !isBatched(file, resolver)) return undefined;
  const written = textOf(file, request);
  const argument = request['type'] === 'SequenceExpression' ? `(${written})` : written;
  return `${textOf(file, resolver)}(${argument})`;
}

function report(
  context: Context,
  node: NodeRecord,
  text: string | undefined,
  messageIds: readonly [string, string],
): void {
  const [rewritten, fallback] = messageIds;
  if (text === undefined) context.report({ node: asNode(node), messageId: fallback });
  else {
    context.report({ node: asNode(node), messageId: rewritten, fix: replaceFix(node, text) });
  }
}

export function checkResolverUse(
  context: Context,
  file: CacheFile,
  node: NodeRecord,
  use: EffectMember,
): void {
  if (use.module === 'Effect' && use.member === 'request') {
    report(context, node, requestText(file, node), ['autoBatchCall', 'fallbackRequestCall']);
    return;
  }
  const isCompletion = use.module === 'Request' && use.member === 'completeEffect';
  if (!isCompletion && !isResolverMember(use)) return;
  const outer = enclosing(node, (ancestor) => isResolverMember(memberOf(file, ancestor)));
  if (outer !== undefined) return;
  report(context, node, resolverText(file, node), ['autoBatch', 'fallbackResolver']);
}
