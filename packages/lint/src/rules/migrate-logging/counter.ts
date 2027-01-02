import {
  asNode,
  isRecord,
  keyTextOf,
  nameOrValueOf,
  nodesOf,
  parentOf,
  rangeOf,
  stringTextOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { nearestPackageName } from '../../airlocks/package-name.ts';
import { isInsideEffectGenerator } from '../../kit/effect-bindings.ts';
import { importDeclarations } from '../../kit/imports.ts';
import { declaredVariablesAt, scopeAt, visibleVariable } from '../../kit/node-guards.ts';
import { someOutsideFunctions } from '../../kit/scan.ts';
import {
  freshName,
  resolvedCallMember,
  unwrapGateValue,
} from '../migrate-concurrency/gate-bindings.ts';
import type { GateEnv } from '../migrate-concurrency/gate-bindings.ts';
import {
  awaitedUseOf,
  editsOverlap,
  isExported,
  isPlainConstHolder,
  preserveComments,
  sameNode,
  sameRange,
  variableHolder,
} from '../migrate-concurrency/gate.ts';
import type { GateEdit } from '../migrate-concurrency/gate.ts';
import { isMergeTarget } from '../migrate-imports/plan.ts';
import { importedName, lineEnding, specifiersOf } from '../migrate-imports/support.ts';
import {
  COMMA,
  COMPUTED_OPTIONS,
  isComma,
  losesCall,
  methodOf,
  optionsOf,
  putTag,
  tagsOf,
  TWICE,
} from './counter-options.ts';
import type { CounterMethod, CounterOptions, Refusal, Tags } from './counter-options.ts';

export interface CounterEnv extends GateEnv {
  readonly filename: string;
}

export type CounterPlan =
  | { readonly kind: 'auto'; readonly method: CounterMethod; readonly edits: readonly GateEdit[] }
  | { readonly kind: 'pending' }
  | {
      readonly kind: 'manual';
      readonly name: string;
      readonly reason: string;
      readonly method: CounterMethod | undefined;
    }
  | { readonly kind: 'stray'; readonly name: string };

type Stop = { readonly isPending: true } | Refusal;

type Operation = { readonly edits: readonly GateEdit[] } | Stop;

interface Made {
  readonly method: CounterMethod;
  readonly edits: readonly GateEdit[];
}

const API = '@opentelemetry/api';
const UPDATES: ReadonlySet<string> = new Set(['update', 'modify']);
const STRAYS: ReadonlySet<string> = new Set([...UPDATES, 'withAttributes']);
const ACTIONS: ReadonlySet<string> = new Set([
  'AssignmentExpression',
  'AwaitExpression',
  'CallExpression',
  'NewExpression',
  'TaggedTemplateExpression',
  'UpdateExpression',
]);
const PLAIN_NAME = Object.freeze(/^[\w@/.~-]+$/u);

const AS_VALUE = 'it is used as a value';
const ORDER = 'its attributes run before its amount, and `add` takes the amount first';
const UNREADABLE = 'the nearest `package.json` cannot be read as JSON, so its meter has no name';

function metricMember(env: GateEnv, node: NodeRecord | undefined): string | undefined {
  if (node?.['type'] !== 'CallExpression') return undefined;
  const member = resolvedCallMember(node, env.bindings);
  return member?.module === 'Metric' ? member.member : undefined;
}

function pipedReceiver(call: NodeRecord): NodeRecord | undefined {
  const parent = parentOf(call);
  const callee = parent?.['callee'];
  if (parent?.['type'] !== 'CallExpression' || !isRecord(callee)) return undefined;
  const isFunction = callee['name'] === 'pipe';
  const isMethod = nameOrValueOf(callee['property']) === 'pipe';
  const subject = isFunction ? nodesOf(parent['arguments'])[0] : callee['object'];
  return (isFunction || isMethod) && isRecord(subject) && subject !== call ? subject : undefined;
}

function metricOperand(call: NodeRecord): NodeRecord | undefined {
  const parent = parentOf(call);
  if (parent?.['type'] === 'CallExpression' && parent['callee'] === call) {
    const args = nodesOf(parent['arguments']);
    return args.length === 1 ? args[0] : undefined;
  }
  const args = nodesOf(call['arguments']);
  return args.length === 1 ? (pipedReceiver(call) ?? args[0]) : args[0];
}

type Binding = NonNullable<ReturnType<typeof visibleVariable>>;

function readValue(env: GateEnv, node: NodeRecord, seen: Set<Binding>): NodeRecord | undefined {
  const value = unwrapGateValue(node);
  if (value['type'] === 'Identifier') return readBinding(env, value, seen);
  return value['type'] === 'MemberExpression' ? readMember(env, value, seen) : value;
}
function readMember(env: GateEnv, node: NodeRecord, seen: Set<Binding>): NodeRecord | undefined {
  const key = memberKey(node);
  const object = node['object'];
  if (key === undefined || !isRecord(object)) return undefined;
  const owner = readValue(env, object, seen);
  if (owner === undefined || metricMember(env, owner) !== undefined) return undefined;
  const found = fieldsOf(owner).find((item) => keyTextOf(item) === key);
  const field = found?.['value'];
  return isRecord(field) ? readValue(env, field, seen) : undefined;
}
function memberKey(member: NodeRecord): string | undefined {
  const property = member['property'];
  if (!isRecord(property) || property['type'] === 'PrivateIdentifier') return undefined;
  return member['computed'] === true ? stringTextOf(property) : nameOrValueOf(property);
}
function readBinding(env: GateEnv, node: NodeRecord, seen: Set<Binding>): NodeRecord | undefined {
  const variable = visibleVariable(scopeAt(env.sourceCode, node), String(node['name']));
  if (variable === undefined || seen.has(variable)) return undefined;
  seen.add(variable);
  const init = variable.defs.map((definition) => definedValue(definition.node)).find(isRecord);
  return init === undefined ? undefined : readValue(env, init, seen);
}

function definedValue(node: unknown): NodeRecord | undefined {
  if (!isRecord(node)) return undefined;
  const init = node['init'];
  if (node['type'] === 'VariableDeclarator') return isRecord(init) ? init : undefined;
  const type = node['type'];
  return type === 'ClassDeclaration' || type === 'ClassExpression' ? node : undefined;
}

function fieldsOf(owner: NodeRecord): readonly NodeRecord[] {
  if (owner['type'] === 'ObjectExpression') return nodesOf(owner['properties']);
  const body = owner['body'];
  const isClass = owner['type'] === 'ClassDeclaration' || owner['type'] === 'ClassExpression';
  if (!isRecord(body) || !isClass) return [];
  return nodesOf(body['body']).filter((item) => item['static'] === true);
}

export function isOwnedMetricCall(env: GateEnv, call: NodeRecord): boolean {
  if (metricMember(env, call) === undefined) return false;
  const argument = metricOperand(call);
  if (argument === undefined) return false;
  const given = readValue(env, argument, new Set<Binding>());
  return given !== undefined && metricMember(env, given) !== undefined;
}

interface TaggedCounter {
  readonly node: NodeRecord;
  readonly tags: Tags;
}

function taggedCounter(env: GateEnv, identifier: NodeRecord, base: Tags): TaggedCounter | Refusal {
  const tags = new Map(base);
  let node = identifier;
  for (;;) {
    const call = parentOf(node);
    if (call === undefined || metricMember(env, call) !== 'withAttributes') return { node, tags };
    const [counter, added] = nodesOf(call['arguments']);
    if (counter === undefined || !sameNode(counter, node)) return { reason: AS_VALUE };
    const own = tagsOf(added);
    if ('reason' in own) return own;
    for (const [key, property] of own) {
      if (losesCall(tags, key)) return { reason: TWICE };
      putTag(tags, key, property);
    }
    node = call;
  }
}

function updateAmount(call: NodeRecord, counter: NodeRecord): NodeRecord | undefined {
  const [subject, amount, ...rest] = nodesOf(call['arguments']);
  const isPlain = subject !== undefined && sameNode(subject, counter) && rest.length === 0;
  return isPlain && amount?.['type'] !== 'SpreadElement' ? amount : undefined;
}

function useOperation(env: GateEnv, identifier: NodeRecord, name: string, base: Tags): Operation {
  const tagged = taggedCounter(env, identifier, base);
  if ('reason' in tagged) return tagged;
  const call = parentOf(tagged.node);
  const member = metricMember(env, call);
  if (call === undefined || member === undefined) return { reason: AS_VALUE };
  if (!UPDATES.has(member)) return { reason: `\`Metric.${member}\` has no automatic rewrite` };
  const amount = updateAmount(call, tagged.node);
  if (amount === undefined) return { reason: AS_VALUE };
  if (isInsideEffectGenerator(asNode(call), env.bindings)) return { isPending: true };
  return addOperation(env, { call, member, amount, name, tags: tagged.tags });
}

interface Update {
  readonly call: NodeRecord;
  readonly member: string;
  readonly amount: NodeRecord;
  readonly name: string;
  readonly tags: Tags;
}

function changesOrder(amount: NodeRecord, tags: Tags): boolean {
  if (amount['type'] === 'Literal') return false;
  const values = [...tags.values()]
    .map((property) => property['value'])
    .filter((value) => isRecord(value))
    .filter((value) => value['type'] !== 'Literal');
  const nodes = [amount, ...values];
  return (
    values.length > 0 &&
    nodes.some((node) => someOutsideFunctions(node, (inner) => ACTIONS.has(String(inner['type']))))
  );
}

function tagText(env: GateEnv, property: NodeRecord): string {
  const key = property['key'];
  const value = property['value'];
  const text = (node: NodeRecord): string => env.sourceCode.getText(asNode(node));
  const isConstant = stringTextOf(value) !== undefined;
  return isConstant && isRecord(key) && isRecord(value)
    ? `${text(key)}: ${text(value)}`
    : text(property);
}

function addOperation(env: GateEnv, update: Update): Operation {
  const wrapped = awaitedUseOf(env, update.call);
  if (wrapped === undefined) {
    return {
      reason: `\`Metric.${update.member}\` needs the \`await use(...)\` of an op body around it`,
    };
  }
  if (parentOf(wrapped.awaited)?.['type'] !== 'ExpressionStatement') {
    return { reason: `the result of \`Metric.${update.member}\` is read` };
  }
  if (isComma(update.amount)) return { reason: COMMA };
  if (changesOrder(update.amount, update.tags)) return { reason: ORDER };
  const [start, end] = wrapped.range;
  const [amountStart, amountEnd] = rangeOf(update.amount);
  const tags = [...update.tags.values()].map((property) => tagText(env, property)).join(', ');
  return {
    edits: [
      replaced(env, [start, amountStart], `${update.name}.add(`),
      replaced(env, [amountEnd, end], tags === '' ? ')' : `, { ${tags} })`),
    ],
  };
}

function replaced(env: GateEnv, range: readonly [number, number], text: string): GateEdit {
  return { range, text: preserveComments(env, range, text) };
}

function quoted(name: string): string {
  return PLAIN_NAME.test(name) ? `'${name}'` : JSON.stringify(name);
}

function makerOperation(
  env: CounterEnv,
  call: NodeRecord,
  options: CounterOptions,
  uses: readonly GateEdit[],
): Made | Refusal {
  const [metricName] = nodesOf(call['arguments']);
  if (metricName === undefined || metricName['type'] === 'SpreadElement') {
    return { reason: 'its arguments are spread' };
  }
  if (isComma(metricName)) return { reason: COMMA };
  const method = methodOf(call);
  if (method === undefined) return { reason: COMPUTED_OPTIONS };
  const meter = nearestPackageName(env.filename);
  if (meter.kind !== 'ok') return { reason: UNREADABLE };
  if (meter.value === undefined || meter.value === '') {
    return { reason: 'no `package.json` near it gives a name for the meter' };
  }
  const imported = metricsImport(env, call);
  if (imported === undefined) return { reason: 'its file has no import' };
  const [start, end] = rangeOf(call);
  const [nameStart, nameEnd] = rangeOf(metricName);
  const { description } = options;
  const rest = description === undefined ? ')' : `, { description: ${description} })`;
  const maker = `${imported.local}.getMeter(${quoted(meter.value)}).${method}(`;
  return {
    method,
    edits: [
      ...imported.edits,
      replaced(env, [start, nameStart], maker),
      replaced(env, [nameEnd, end], rest),
      ...uses,
    ],
  };
}

interface MetricsImport {
  readonly local: string;
  readonly edits: readonly GateEdit[];
}

function visibleMetricsLocal(
  env: GateEnv,
  call: NodeRecord,
  declarations: readonly NodeRecord[],
): string | undefined {
  const scope = scopeAt(env.sourceCode, call);
  return declarations
    .filter((statement) => isMergeTarget(statement, [API], 'value'))
    .flatMap((statement) => specifiersOf(statement))
    .filter((specifier) => specifier['importKind'] !== 'type')
    .filter((specifier) => importedName(specifier) === 'metrics')
    .flatMap((specifier) => nameOrValueOf(specifier['local']) ?? [])
    .find((local) =>
      visibleVariable(scope, local)?.defs.some((definition) => definition.type === 'ImportBinding'),
    );
}

function metricsImport(env: GateEnv, call: NodeRecord): MetricsImport | undefined {
  const declarations = importDeclarations(env.sourceCode.ast);
  const visible = visibleMetricsLocal(env, call, declarations);
  if (visible !== undefined) return { local: visible, edits: [] };
  const last = declarations.at(-1);
  if (last === undefined) return undefined;
  const local = freshName(env.sourceCode, (attempt) => {
    if (attempt === 0) return 'metrics';
    return attempt === 1 ? 'otelMetrics' : `otelMetrics${String(attempt)}`;
  });
  const specifier = local === 'metrics' ? local : `metrics as ${local}`;
  const target = declarations.find((statement) => isMergeTarget(statement, [API], 'value'));
  const named = target === undefined ? undefined : specifiersOf(target).at(-1);
  const [, end] = rangeOf(named ?? last);
  const text =
    named === undefined
      ? `${lineEnding(env.sourceCode.text)}import { ${specifier} } from '${API}';`
      : `, ${specifier}`;
  return { local, edits: [{ range: [end, end], text }] };
}

function usesOperation(env: GateEnv, holder: NodeRecord, name: string, base: Tags): Operation {
  const variable = declaredVariablesAt(env.sourceCode, holder).find((entry) => entry.name === name);
  const edits: GateEdit[] = [];
  let isPending = false;
  for (const { identifier } of variable?.references ?? []) {
    if (!isRecord(identifier) || sameRange(identifier, holder['id'])) continue;
    const operation = useOperation(env, identifier, name, base);
    if ('reason' in operation) return operation;
    if ('isPending' in operation) isPending = true;
    else edits.push(...operation.edits);
  }
  return isPending ? { isPending: true } : { edits };
}

function heldOperation(
  env: CounterEnv,
  call: NodeRecord,
  holder: NodeRecord | undefined,
  name: string,
): Made | Stop {
  if (!isPlainConstHolder(holder, holder?.['id'])) return { reason: 'no plain `const` holds it' };
  const declaration = parentOf(holder);
  if (declaration === undefined || isExported(declaration)) return { reason: 'it is exported' };
  const args = nodesOf(call['arguments']);
  const options = args.length > 2 ? { reason: COMPUTED_OPTIONS } : optionsOf(env, args[1]);
  if ('reason' in options) return options;
  const uses = usesOperation(env, holder, name, options.tags);
  if (!('edits' in uses)) return uses;
  if (editsOverlap(uses.edits, rangeOf(call))) return { reason: 'a use is nested in another use' };
  return makerOperation(env, call, options, uses.edits);
}

function counterPlan(env: CounterEnv, call: NodeRecord): CounterPlan {
  if (isInsideEffectGenerator(asNode(call), env.bindings)) return { kind: 'pending' };
  const holder = variableHolder(call);
  const name = nameOrValueOf(holder?.['id']) ?? 'counter';
  const operation = heldOperation(env, call, holder, name);
  if ('reason' in operation) return { kind: 'manual', name, method: methodOf(call), ...operation };
  return 'isPending' in operation ? { kind: 'pending' } : { kind: 'auto', ...operation };
}

export function planCounter(env: CounterEnv, call: NodeRecord): CounterPlan | undefined {
  const member = metricMember(env, call);
  if (member === 'counter') return counterPlan(env, call);
  if (member === undefined || !STRAYS.has(member) || isOwnedMetricCall(env, call)) return undefined;
  const name = nameOrValueOf(metricOperand(call)) ?? 'metric';
  return { kind: 'stray', name };
}
