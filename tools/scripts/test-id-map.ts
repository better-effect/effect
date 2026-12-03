// The test-id map of DL-69: every test names the rule id it proves in its title, and the map is built from
// the spec sources on every run. A mention proves only when a test that is registered and runs stands
// behind it, judged from the syntax of one file.
import path from 'node:path';
import ts from 'typescript';

/** One place where a spec file names a rule id, and whether a test that runs stands behind it. */
export interface TestIdMention {
  readonly id: string;
  readonly file: string;
  readonly line: number;
  readonly kind: 'title' | 'harness';
  readonly proves: boolean;
}

/** The callees whose first argument is a test title. */
export const TITLE_CALLEES: readonly string[] = ['it', 'test', 'describe'];

/** The title callee that registers a suite and not a single test. */
export const SUITE_CALLEE = 'describe';

/** The module the title callees must be imported from. */
export const RUNNER_MODULE = '@rstest/core';

/** The rule harness: it registers the tests of one rule from its case arrays. */
export const HARNESS_CALLEE = 'runRuleCases';

/** The only module the harness callee is accepted from, relative to the repository root. */
export const HARNESS_PATH = 'packages/lint/test/harness.ts';

/** The modifiers a registration may carry and still prove. */
export const REGISTER_MODIFIERS: readonly string[] = ['only', 'concurrent'];

/** The modifier that focuses a registration, so that the runner skips its unfocused siblings. */
export const FOCUS_MODIFIER = 'only';

/** The hosts the harness registers tests for. */
export const ACTIVE_HOSTS: readonly string[] = ['eslint', 'oxlint'];

/** The host the harness leaves out for typed cases. */
export const UNTYPED_ONLY_HOST = 'oxlint';

/** The keys of the harness cases argument that register one test per entry. */
export const CASE_KEYS: readonly string[] = ['valid', 'invalid'];

/** What a rule id looks like. */
export const RULE_ID_PATTERN: RegExp = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

const BRACKETED = /\[([^\]\s]+)\]/g;

/** The value of a property that the syntax of the file does not settle. */
const UNKNOWN = 'unknown';

/** The last value of one property: an expression, `UNKNOWN`, or undefined when nothing sets it. */
type PropertyValue = ts.Expression | typeof UNKNOWN | undefined;

interface Callee {
  readonly root: string;
  readonly modifiers: readonly string[];
}

/** The top-level names of one file that a call may refer to; no other declaration can hide one. */
interface Names {
  readonly constants: ReadonlyMap<string, ts.Expression>;
  readonly functions: ReadonlySet<string>;
}

/** What the registration passes know about one file. */
interface Facts extends Names {
  /** The recognized callees that are value imports of the right module and declared nowhere else. */
  readonly bound: ReadonlySet<string>;
  /** Per suite call of focus discovery: some registration below it is focused. */
  readonly focusBelow: Map<ts.CallExpression, boolean>;
  /** The focused calls that focus discovery has seen. */
  readonly focused: Set<ts.CallExpression>;
  readonly proving: Set<ts.CallExpression>;
}

function nodesOf(root: ts.Node): readonly ts.Node[] {
  const found: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    found.push(node);
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(root, visit);
  return found;
}

function calleeOf(call: ts.CallExpression): Callee | undefined {
  const modifiers: string[] = [];
  let target: ts.Expression = call.expression;
  while (ts.isPropertyAccessExpression(target)) {
    modifiers.unshift(target.name.text);
    target = target.expression;
  }
  return ts.isIdentifier(target) ? { root: target.text, modifiers } : undefined;
}

function unwrap(node: ts.Expression): ts.Expression {
  let inner = node;
  while (
    ts.isAsExpression(inner) ||
    ts.isSatisfiesExpression(inner) ||
    ts.isParenthesizedExpression(inner) ||
    ts.isNonNullExpression(inner) ||
    ts.isTypeAssertionExpression(inner)
  ) {
    inner = inner.expression;
  }
  return inner;
}

/** The initializer of a top-level constant that the node names, else the node itself, without casts. */
function resolveLocal(node: ts.Expression, names: Names): ts.Expression {
  const inner = unwrap(node);
  return ts.isIdentifier(inner) ? (names.constants.get(inner.text) ?? inner) : inner;
}

function constantsOf(statement: ts.Statement): readonly (readonly [string, ts.Expression])[] {
  if (!ts.isVariableStatement(statement)) return [];
  if ((statement.declarationList.flags & ts.NodeFlags.Const) === 0) return [];
  return statement.declarationList.declarations.flatMap(({ name, initializer }) =>
    ts.isIdentifier(name) && initializer !== undefined
      ? [[name.text, unwrap(initializer)] as const]
      : [],
  );
}

function isHarnessModule(specifier: string, file: string): boolean {
  return (
    specifier.startsWith('.') &&
    path.posix.join(path.posix.dirname(file), specifier) === HARNESS_PATH
  );
}

interface NamedImport {
  readonly specifier: string;
  readonly typeOnly: boolean;
  readonly elements: readonly ts.ImportSpecifier[];
}

/** The named specifiers of an import declaration; undefined for every other statement. */
function namedImportOf(statement: ts.Statement): NamedImport | undefined {
  if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
    return undefined;
  }
  const clause = statement.importClause;
  const bindings = clause?.namedBindings;
  if (bindings === undefined || !ts.isNamedImports(bindings)) return undefined;
  return {
    specifier: statement.moduleSpecifier.text,
    typeOnly: clause?.phaseModifier === ts.SyntaxKind.TypeKeyword,
    elements: bindings.elements,
  };
}

/** The recognized names one statement imports as values, without an alias. */
function importedCallees(statement: ts.Statement, file: string): readonly string[] {
  const found = namedImportOf(statement);
  if (found === undefined || found.typeOnly) return [];
  const accepts = (name: string): boolean =>
    name === HARNESS_CALLEE
      ? isHarnessModule(found.specifier, file)
      : found.specifier === RUNNER_MODULE && TITLE_CALLEES.includes(name);
  return found.elements
    .filter((element) => !element.isTypeOnly && element.propertyName === undefined)
    .map((element) => element.name.text)
    .filter(accepts);
}

function valueDeclarationName(node: ts.Node): ts.Node | undefined {
  if (ts.isVariableDeclaration(node) || ts.isParameter(node)) return node.name;
  return ts.isBindingElement(node) ? node.name : undefined;
}

function scopeDeclarationName(node: ts.Node): ts.Node | undefined {
  if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) return node.name;
  return ts.isClassDeclaration(node) || ts.isClassExpression(node) ? node.name : undefined;
}

function importBindingName(node: ts.Node): ts.Node | undefined {
  if (ts.isImportSpecifier(node) || ts.isImportClause(node)) return node.name;
  return ts.isNamespaceImport(node) || ts.isImportEqualsDeclaration(node) ? node.name : undefined;
}

function declaredName(node: ts.Node): string | undefined {
  const name = valueDeclarationName(node) ?? scopeDeclarationName(node) ?? importBindingName(node);
  return name !== undefined && ts.isIdentifier(name) ? name.text : undefined;
}

/**
 * The names the file declares more than once, at any depth. A function declaration without a body is
 * erased, so it does not count.
 */
function repeatedNames(nodes: readonly ts.Node[]): ReadonlySet<string> {
  const names = nodes
    .filter((node) => !ts.isFunctionDeclaration(node) || node.body !== undefined)
    .flatMap((node) => declaredName(node) ?? []);
  return new Set(names.filter((name, index) => names.indexOf(name) !== index));
}

/** Stricter than scope resolution too: a name declared twice may be hidden, so it resolves to nothing. */
function namesOf(sourceFile: ts.SourceFile, nodes: readonly ts.Node[]): Names {
  const repeated = repeatedNames(nodes);
  const constants = sourceFile.statements.flatMap(constantsOf);
  const functions = sourceFile.statements.flatMap((statement) =>
    ts.isFunctionDeclaration(statement) && statement.body !== undefined
      ? (statement.name?.text ?? [])
      : [],
  );
  return {
    constants: new Map(constants.filter(([name]) => !repeated.has(name))),
    functions: new Set(functions.filter((name) => !repeated.has(name))),
  };
}

/** A stricter check than scope resolution: the name is imported once and declared nowhere else. */
function boundCallees(
  sourceFile: ts.SourceFile,
  file: string,
  nodes: readonly ts.Node[],
): ReadonlySet<string> {
  const imported = sourceFile.statements.flatMap((statement) => importedCallees(statement, file));
  const declared = nodes.map(declaredName);
  return new Set(
    imported.filter((name) => declared.filter((other) => other === name).length === 1),
  );
}

/** The calls that stand as statements of their own: only these can register. */
function statementCalls(statements: readonly ts.Statement[]): readonly ts.CallExpression[] {
  return statements.flatMap((statement) =>
    ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression)
      ? [statement.expression]
      : [],
  );
}

/** The registration statements of the inline callback of a suite. */
function suiteCalls(call: ts.CallExpression): readonly ts.CallExpression[] {
  const callback = call.arguments[1];
  if (callback === undefined) return [];
  if (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback)) return [];
  if (ts.isBlock(callback.body)) return statementCalls(callback.body.statements);
  return ts.isCallExpression(callback.body) ? [callback.body] : [];
}

/** Focus discovery: walks every bound suite, skipped ones too, and tells whether a focus is among the calls. */
function discoverFocus(calls: readonly ts.CallExpression[], facts: Facts): boolean {
  let found = false;
  for (const call of calls) {
    const callee = calleeOf(call);
    if (callee === undefined || !facts.bound.has(callee.root)) continue;
    if (!TITLE_CALLEES.includes(callee.root)) continue;
    if (callee.modifiers.includes(FOCUS_MODIFIER)) {
      facts.focused.add(call);
      found = true;
    }
    if (callee.root !== SUITE_CALLEE) continue;
    const below = discoverFocus(suiteCalls(call), facts);
    facts.focusBelow.set(call, below);
    found = found || below;
  }
  return found;
}

/** The object and the name of a member access whose name the source spells out. */
function staticMember(
  node: ts.Node,
): { readonly object: ts.Expression; readonly name: string } | undefined {
  if (ts.isPropertyAccessExpression(node)) {
    return { object: node.expression, name: node.name.text };
  }
  if (!ts.isElementAccessExpression(node)) return undefined;
  const key = unwrap(node.argumentExpression);
  return ts.isStringLiteralLike(key) ? { object: node.expression, name: key.text } : undefined;
}

/** The identifier that a chain of static member accesses starts at. */
function rootOf(node: ts.Expression): ts.Identifier | undefined {
  const inner = unwrap(node);
  if (ts.isIdentifier(inner)) return inner;
  const member = staticMember(inner);
  return member === undefined ? undefined : rootOf(member.object);
}

/** The value declarations of the file by name. */
type Bindings = ReadonlyMap<string, readonly ts.Node[]>;

function bindingsOf(nodes: readonly ts.Node[]): Bindings {
  const bindings = new Map<string, ts.Node[]>();
  for (const node of nodes) {
    const name = declaredName(node);
    if (name !== undefined) bindings.set(name, [...(bindings.get(name) ?? []), node]);
  }
  return bindings;
}

function isScope(node: ts.Node): boolean {
  if (ts.isSourceFile(node) || ts.isBlock(node) || ts.isModuleBlock(node)) return true;
  if (ts.isCaseBlock(node) || ts.isCatchClause(node) || ts.isFunctionLike(node)) return true;
  return ts.isForStatement(node) || ts.isForOfStatement(node) || ts.isForInStatement(node);
}

/** The node whose text the declared name is visible in; a function or class expression names itself. */
function scopeOf(declaration: ts.Node): ts.Node | undefined {
  if (ts.isFunctionExpression(declaration) || ts.isClassExpression(declaration)) {
    return declaration;
  }
  return ts.findAncestor(declaration.parent, isScope);
}

/** The nearest declaration that the identifier refers to where it stands; undefined for a global. */
function bindingOf(use: ts.Identifier, bindings: Bindings): ts.Node | undefined {
  const declarations = bindings.get(use.text) ?? [];
  const declares = (scope: ts.Node): boolean =>
    declarations.some((declaration) => scopeOf(declaration) === scope);
  const scope = ts.findAncestor(use, declares);
  return declarations.find((declaration) => scopeOf(declaration) === scope);
}

function isRunnerImport(declaration: ts.Node): boolean {
  if (!ts.isImportSpecifier(declaration) && !ts.isNamespaceImport(declaration)) return false;
  const from = ts.findAncestor(declaration, ts.isImportDeclaration)?.moduleSpecifier;
  return from !== undefined && ts.isStringLiteral(from) && from.text === RUNNER_MODULE;
}

/** The expression that a variable, or a name destructured from it, takes its value from. */
function valueSource(declaration: ts.Node): ts.Expression | undefined {
  let node = declaration;
  while (ts.isBindingElement(node)) node = node.parent.parent;
  return ts.isVariableDeclaration(node) ? node.initializer : undefined;
}

/**
 * True when the identifier means the runner or a part of it where it stands: a value import of the
 * runner module, a local variable taken from one, or an undeclared title callee (a global).
 */
function meansRunner(use: ts.Identifier, bindings: Bindings, seen: ReadonlySet<ts.Node>): boolean {
  const declaration = bindingOf(use, bindings);
  if (declaration === undefined) return TITLE_CALLEES.includes(use.text);
  if (isRunnerImport(declaration)) return true;
  const source = seen.has(declaration) ? undefined : valueSource(declaration);
  const root = source === undefined ? undefined : rootOf(source);
  return root !== undefined && meansRunner(root, bindings, new Set([...seen, declaration]));
}

/** The text of a property name that the source spells out. */
function nameText(name: ts.Node): string | undefined {
  if (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) return name.text;
  if (!ts.isComputedPropertyName(name)) return undefined;
  const key = unwrap(name.expression);
  return ts.isStringLiteralLike(key) ? key.text : undefined;
}

/** The expression that `node` takes the focus modifier from, by a member access or by destructuring. */
function focusSource(node: ts.Node): ts.Expression | undefined {
  const member = staticMember(node);
  if (member !== undefined) return member.name === FOCUS_MODIFIER ? member.object : undefined;
  if (!ts.isBindingElement(node) || !ts.isObjectBindingPattern(node.parent)) return undefined;
  const taken = nameText(node.propertyName ?? node.name);
  return taken === FOCUS_MODIFIER ? valueSource(node) : undefined;
}

/** The member accesses along the callee of a call. */
function calleeLinks(call: ts.CallExpression): readonly ts.Node[] {
  const links: ts.Node[] = [];
  let target: ts.Expression = call.expression;
  while (ts.isPropertyAccessExpression(target)) {
    links.push(target);
    target = target.expression;
  }
  return links;
}

/**
 * A reference to the focus API outside the focused calls that discovery saw (in a branch, a helper, a
 * test body, under a local name, a namespace, a bracket key or a destructuring) may skip any test of
 * the file, so the file then proves nothing (Q119, DL-199).
 */
function hasUnseenFocus(nodes: readonly ts.Node[], facts: Facts): boolean {
  const bindings = bindingsOf(nodes);
  const seen = new Set([...facts.focused].flatMap(calleeLinks));
  return nodes.some((node) => {
    const source = seen.has(node) ? undefined : focusSource(node);
    const root = source === undefined ? undefined : rootOf(source);
    return root !== undefined && meansRunner(root, bindings, new Set());
  });
}

function isFunctionBody(node: ts.Expression | undefined, names: Names): boolean {
  if (node === undefined) return false;
  if (ts.isIdentifier(node) && names.functions.has(node.text)) return true;
  const body = resolveLocal(node, names);
  return ts.isArrowFunction(body) || ts.isFunctionExpression(body);
}

/** True for an array literal with an element of its own, or with a spread of such an array. */
function isNonEmptyArray(node: ts.Expression, names: Names, seen: ReadonlySet<string>): boolean {
  const inner = unwrap(node);
  if (ts.isIdentifier(inner)) {
    const value = names.constants.get(inner.text);
    if (value === undefined || seen.has(inner.text)) return false;
    return isNonEmptyArray(value, names, new Set([...seen, inner.text]));
  }
  if (!ts.isArrayLiteralExpression(inner)) return false;
  return inner.elements.some(
    (element) => !ts.isSpreadElement(element) || isNonEmptyArray(element.expression, names, seen),
  );
}

/** What one member of an object literal leaves under `key`; undefined when it leaves the key alone. */
function memberValue(
  member: ts.ObjectLiteralElementLike,
  key: string,
  names: Names,
  seen: ReadonlySet<ts.Node>,
): PropertyValue {
  if (ts.isSpreadAssignment(member)) return propertyOf(member.expression, key, names, seen);
  const { name } = member;
  const text = ts.isComputedPropertyName(name) ? undefined : name.text;
  if (text !== undefined && text !== key) return undefined;
  if (ts.isShorthandPropertyAssignment(member)) return member.name;
  return text === key && ts.isPropertyAssignment(member) ? member.initializer : UNKNOWN;
}

/** The value `key` ends up with in the object literal that the node resolves to: the last one wins. */
function propertyOf(
  node: ts.Expression | undefined,
  key: string,
  names: Names,
  seen: ReadonlySet<ts.Node> = new Set(),
): PropertyValue {
  if (node === undefined) return undefined;
  const object = resolveLocal(node, names);
  if (!ts.isObjectLiteralExpression(object) || seen.has(object)) return UNKNOWN;
  const inside = new Set([...seen, object]);
  for (const member of [...object.properties].reverse()) {
    const value = memberValue(member, key, names, inside);
    if (value !== undefined) return value;
  }
  return undefined;
}

/** True when `typed` is left out or is `false`; every other value may turn it on. */
function isUntyped(typed: PropertyValue, names: Names): boolean {
  if (typed === undefined) return true;
  return typed !== UNKNOWN && resolveLocal(typed, names).kind === ts.SyntaxKind.FalseKeyword;
}

function hasActiveHost(options: ts.Expression | undefined, names: Names): boolean {
  const hosts = propertyOf(options, 'hosts', names);
  if (hosts === undefined || hosts === UNKNOWN) return false;
  const list = resolveLocal(hosts, names);
  if (!ts.isArrayLiteralExpression(list)) return false;
  const untyped = isUntyped(propertyOf(options, 'typed', names), names);
  return list.elements.some(
    (host) =>
      ts.isStringLiteral(host) &&
      ACTIVE_HOSTS.includes(host.text) &&
      (untyped || host.text !== UNTYPED_ONLY_HOST),
  );
}

/** The rule id a harness call names: its first argument as a literal that is exactly an id. */
function harnessId(call: ts.CallExpression): string | undefined {
  const label = call.arguments[0];
  if (label === undefined || !ts.isStringLiteral(label)) return undefined;
  return RULE_ID_PATTERN.test(label.text) ? label.text : undefined;
}

function harnessProves(call: ts.CallExpression, names: Names): boolean {
  const [, , cases, options] = call.arguments;
  if (harnessId(call) === undefined || !hasActiveHost(options, names)) return false;
  return CASE_KEYS.some((key) => {
    const entries = propertyOf(cases, key, names);
    if (entries === undefined || entries === UNKNOWN) return false;
    return isNonEmptyArray(entries, names, new Set());
  });
}

/** The callee of a call in a supported registration form: bound, with supported modifiers only. */
function supportedCallee(call: ts.CallExpression, facts: Facts): Callee | undefined {
  const callee = calleeOf(call);
  if (callee === undefined || !facts.bound.has(callee.root)) return undefined;
  const supported = callee.modifiers.every((modifier) => REGISTER_MODIFIERS.includes(modifier));
  return supported ? callee : undefined;
}

/** A suite runs a test when it is not skipped by focus and its own list registers one. */
function suiteRegisters(
  call: ts.CallExpression,
  focused: boolean,
  focusMode: boolean,
  facts: Facts,
): boolean {
  const below = facts.focusBelow.get(call) === true;
  if (focusMode && !focused && !below) return false;
  return registerAll(suiteCalls(call), focused ? below : focusMode, facts);
}

/** Whether this registration statement runs a test, in a list that does or does not run in focus mode. */
function registers(call: ts.CallExpression, focusMode: boolean, facts: Facts): boolean {
  const callee = supportedCallee(call, facts);
  if (callee === undefined) return false;
  if (callee.root === HARNESS_CALLEE) return !focusMode && harnessProves(call, facts);
  const focused = callee.modifiers.includes(FOCUS_MODIFIER);
  if (callee.root === SUITE_CALLEE) return suiteRegisters(call, focused, focusMode, facts);
  return (focused || !focusMode) && isFunctionBody(call.arguments[1], facts);
}

/** Records every proving call of one registration context; true when there is at least one. */
function registerAll(
  calls: readonly ts.CallExpression[],
  focusMode: boolean,
  facts: Facts,
): boolean {
  const proved = calls.filter((call) => registers(call, focusMode, facts));
  for (const call of proved) facts.proving.add(call);
  return proved.length > 0;
}

function provingCalls(
  sourceFile: ts.SourceFile,
  file: string,
  nodes: readonly ts.Node[],
): ReadonlySet<ts.CallExpression> {
  const facts: Facts = {
    ...namesOf(sourceFile, nodes),
    bound: boundCallees(sourceFile, file, nodes),
    focusBelow: new Map(),
    focused: new Set(),
    proving: new Set(),
  };
  const top = statementCalls(sourceFile.statements);
  const focusMode = discoverFocus(top, facts);
  if (hasUnseenFocus(nodes, facts)) return new Set();
  registerAll(top, focusMode, facts);
  return facts.proving;
}

/** The text of a title argument; the parts around an interpolation never join into one bracket. */
function titleText(node: ts.Expression): string {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (!ts.isTemplateExpression(node)) return '';
  return [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join('\n');
}

function titleIds(node: ts.Expression): readonly string[] {
  return Array.from(titleText(node).matchAll(BRACKETED), (match) => String(match[1])).filter((id) =>
    RULE_ID_PATTERN.test(id),
  );
}

/** The rule ids one call names, as a title or as a harness label. */
function namedBy(
  call: ts.CallExpression,
): { readonly kind: TestIdMention['kind']; readonly ids: readonly string[] } | undefined {
  const root = calleeOf(call)?.root;
  if (root === HARNESS_CALLEE) {
    const id = harnessId(call);
    return { kind: 'harness', ids: id === undefined ? [] : [id] };
  }
  const title = call.arguments[0];
  if (root === undefined || title === undefined || !TITLE_CALLEES.includes(root)) return undefined;
  return { kind: 'title', ids: titleIds(title) };
}

/** The rule-id mentions of one spec file; `file` is its repository-relative POSIX path. */
export function scanTestIds(source: string, file: string): readonly TestIdMention[] {
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const nodes = nodesOf(sourceFile);
  const proving = provingCalls(sourceFile, file, nodes);
  return nodes.filter(ts.isCallExpression).flatMap((call) => {
    const named = namedBy(call);
    const first = call.arguments[0];
    if (named === undefined || first === undefined) return [];
    const line = sourceFile.getLineAndCharacterOfPosition(first.getStart(sourceFile)).line + 1;
    const proves = proving.has(call);
    return named.ids.map((id) => ({ id, file, line, kind: named.kind, proves }));
  });
}
