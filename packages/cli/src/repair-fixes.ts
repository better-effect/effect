import { posix } from 'node:path';
import { KNOWN_NAMES, callSpecOf } from '@better-effect/lint';
import type { CoreCallee } from '@better-effect/lint';
import ts from 'typescript';
import { coreCalleeOfFile, estreeView } from './repair-estree.ts';
import type { ImportExtension, ImportStyle, TsDiagnostic } from './types.ts';

/** One text replacement of a source file, in offsets of the original text. */
export interface TextEdit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** What a fix pass did to one file. */
export interface FileFix {
  /** New text, or `undefined` when nothing changed. */
  readonly text: string | undefined;
  /** Lines (1-based) of the classify functions that were rewritten to `UnknownFailure`. */
  readonly unknownLines: readonly number[];
}

const MESSAGE_ERROR = Object.freeze(/use: error not declared: /);
const MESSAGE_DEP = Object.freeze(/use: dep not declared: /);

const TAG_IN_MESSAGE = Object.freeze(/use: error not declared: ([^"]+)"/);
const PLAIN_NAME = Object.freeze(/^[A-Za-z_$][\w$]*$/);
/**
 * Names `@better-effect/core` exports, read from lint's table of names its fixers may import: the table migrate-imports
 * reads for the specs the codemod writes, so a name `callSpecOf` starts to spell is imported here too.
 */
const CORE_NAMES: ReadonlySet<string> = new Set(
  KNOWN_NAMES.filter((known) => known.from === '@better-effect/core').map((known) => known.name),
);

/** `needs` are the core types the added text refers to (so their import is added), empty for a plain tag name. */
type Addition = {
  readonly kind: 'errors' | 'deps';
  readonly type: string;
  readonly needs: readonly string[];
};

/** One file under repair and its resolver of core callees. */
interface SpecReader {
  readonly file: ts.SourceFile;
  readonly coreOf: CoreCallee;
}

/** Walks from `node` to the root and returns the first ancestor (or the node itself) that satisfies `test`. */
function closest(node: ts.Node, test: (candidate: ts.Node) => boolean): ts.Node | undefined {
  for (let at: ts.Node = node; ; at = at.parent) {
    if (test(at)) return at;
    if (ts.isSourceFile(at)) return undefined;
  }
}

/** Deepest node of `file` that contains `position`. */
function nodeAt(file: ts.SourceFile, position: number): ts.Node {
  let found: ts.Node = file;
  const visit = (node: ts.Node): void => {
    if (position >= node.getStart(file) && position < node.getEnd()) {
      found = node;
      ts.forEachChild(node, visit);
    }
  };
  ts.forEachChild(file, visit);
  return found;
}

function isNamedCall(node: ts.Node, name: string): node is ts.CallExpression {
  return (
    ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name
  );
}

/** Local name a binding element `{ use }` / `{ use: use2 }` gives to `use`, if it destructures `use`. */
function useLocalOf(element: ts.BindingElement): string | undefined {
  const key = element.propertyName ?? element.name;
  const isUse = ts.isIdentifier(key) && key.text === 'use';
  return isUse && ts.isIdentifier(element.name) ? element.name.text : undefined;
}

/** Local name that the context parameter of the function `at` binds to `use` (`{ use }` or `{ use: use2 }`), if any. */
function contextUseLocal(at: ts.Node): string | undefined {
  if (!ts.isArrowFunction(at) && !ts.isFunctionExpression(at)) return undefined;
  const param = at.parameters[0]?.name;
  if (param === undefined || !ts.isObjectBindingPattern(param)) return undefined;
  return param.elements.map(useLocalOf).find((name) => name !== undefined);
}

/** True for a call of the op context member `use`: named `use`, or the local an enclosing context parameter binds it to (T-1391). */
function isUseCall(node: ts.Node): node is ts.CallExpression {
  if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return false;
  const name = node.expression.text;
  if (name === 'use') return true;
  for (let at: ts.Node = node.parent; !ts.isSourceFile(at); at = at.parent) {
    if (contextUseLocal(at) === name) return true;
  }
  return false;
}

/** The `use(arg)` call whose argument contains `position`, with that argument. */
function useCallAt(
  file: ts.SourceFile,
  position: number,
): { readonly call: ts.CallExpression; readonly arg: ts.Expression } | undefined {
  const call = closest(nodeAt(file, position), (node) => {
    if (!isUseCall(node)) return false;
    const first = node.arguments[0];
    return first !== undefined && position >= first.getStart(file) && position < first.getEnd();
  });
  if (call === undefined || !ts.isCallExpression(call)) return undefined;
  const arg = call.arguments[0];
  return arg === undefined ? undefined : { call, arg };
}

/** The `op<Spec>()` builder call when `at` is a function passed directly as the body of `op<Spec>()(body)`. */
function opBuilderOf(at: ts.Node): ts.CallExpression | undefined {
  if (!ts.isArrowFunction(at) && !ts.isFunctionExpression(at)) return undefined;
  const outer = at.parent;
  if (!ts.isCallExpression(outer) || !isNamedCall(outer.expression, 'op')) return undefined;
  if (!outer.arguments.includes(at)) return undefined;
  return outer.expression;
}

/** `op<Spec>()(body)` that directly encloses `node`: the `op` identifier call and its optional spec literal. */
function enclosingOp(
  node: ts.Node,
):
  | { readonly builder: ts.CallExpression; readonly spec: ts.TypeLiteralNode | undefined }
  | undefined {
  for (let at: ts.Node = node.parent; !ts.isSourceFile(at); at = at.parent) {
    const builder = opBuilderOf(at);
    if (builder === undefined) continue;
    const spec = builder.typeArguments?.[0];
    return { builder, spec: spec !== undefined && ts.isTypeLiteralNode(spec) ? spec : undefined };
  }
  return undefined;
}

/**
 * Type text that names the failure or deps of the argument of `use`, or `undefined` for a shape we do not read. The
 * answer is the one the migrate rules give (`callSpecOf` of `@better-effect/lint`): a call of a path is
 * `ReturnType<typeof f>`, a generic core combinator is read through its operands (`all(xs.map((x) => f(x)))`,
 * `provide(f(a), { db })`, `recover(f(a), handlers)` for deps), and one whose result the syntax cannot state gets no
 * entry: `ReturnType<typeof all>` erases the type arguments, so it would declare nothing and hide the diagnostic.
 */
function typeOfArgument(
  arg: ts.Expression,
  kind: Addition['kind'],
  reader: SpecReader,
): string | undefined {
  const view = estreeView(arg, reader.file);
  const spec = callSpecOf(view.node, reader.coreOf, view.text);
  const type = kind === 'errors' ? spec?.error : spec?.deps;
  if (type === undefined || type === '') return undefined;
  return inScopeAtSpec(type, arg) ? type : undefined;
}

/** True when every name `type` reads with `typeof` is in scope at the op spec: bound neither inside `arg` nor in the op body. */
function inScopeAtSpec(type: string, arg: ts.Expression): boolean {
  const typeofRoot = /typeof ([A-Za-z_$][\w$]*)/g;
  const inner = namesBoundIn(arg);
  for (const [, root] of type.matchAll(typeofRoot)) {
    if (root === undefined || inner.has(root) || isLocalToOp(root, arg)) return false;
  }
  return true;
}

/** Parameter and variable names bound anywhere inside `node` (the `x` of `xs.map((x) => x.load())`). */
function namesBoundIn(node: ts.Node): ReadonlySet<string> {
  const names = new Set<string>();
  const visit = (at: ts.Node): void => {
    if (ts.isParameter(at) || ts.isVariableDeclaration(at)) addBoundNames(at.name, names);
    ts.forEachChild(at, visit);
  };
  visit(node);
  return names;
}

function addBoundNames(binding: ts.BindingName, names: Set<string>): void {
  if (ts.isIdentifier(binding)) {
    names.add(binding.text);
    return;
  }
  for (const element of binding.elements) {
    if (!ts.isOmittedExpression(element)) addBoundNames(element.name, names);
  }
}

/**
 * Core names `type` uses as types (`Op<...>`, `ReturnedDeps<q>`, `... | TimeoutLimitError`), so their import can be added. A
 * TypeScript built-in (`Exclude`, `ReturnType`) is not a core name, and a name read only through `typeof` is a value
 * already in scope, so neither is imported.
 */
function coreTypesIn(type: string): readonly string[] {
  const names = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (
      ts.isTypeReferenceNode(node) &&
      ts.isIdentifier(node.typeName) &&
      CORE_NAMES.has(node.typeName.text)
    )
      names.add(node.typeName.text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('spec.ts', `type Spec = ${type};`, ts.ScriptTarget.Latest));
  return [...names];
}

/** Names declared at the top of `file` or imported into it: the only names valid at an op spec. */
function moduleNames(file: ts.SourceFile): ReadonlySet<string> {
  const names = new Set(importedNames(file));
  for (const statement of file.statements) {
    if (
      (ts.isClassDeclaration(statement) ||
        ts.isInterfaceDeclaration(statement) ||
        ts.isTypeAliasDeclaration(statement) ||
        ts.isEnumDeclaration(statement)) &&
      statement.name !== undefined
    )
      names.add(statement.name.text);
  }
  return names;
}

/**
 * Fallback for an argument whose type cannot be named with `typeof` (an inline call, a ternary): the tag(s) the
 * diagnostic itself names, accepted only when each is a plain name declared or imported in the file.
 */
function tagsOfMessage(message: string, file: ts.SourceFile): readonly string[] | undefined {
  const text = TAG_IN_MESSAGE.exec(message)?.[1];
  if (text === undefined) return undefined;
  const tags = text.split('|').map((tag) => tag.trim());
  const known = moduleNames(file);
  return tags.every((tag) => PLAIN_NAME.test(tag) && known.has(tag)) ? tags : undefined;
}

/** True when a block declares `name` with a variable statement. */
function blockDeclares(block: ts.Block, name: string): boolean {
  return block.statements.some(
    (statement) =>
      ts.isVariableStatement(statement) &&
      statement.declarationList.declarations.some((d) => bindsName(d.name, name)),
  );
}

/** For one ancestor of the use: `true` bound here, `false` the op body ends here unbound, `undefined` keep walking. */
function scopeVerdict(at: ts.Node, name: string): boolean | undefined {
  if (ts.isArrowFunction(at) || ts.isFunctionExpression(at)) {
    if (at.parameters.some((p) => bindsName(p.name, name))) return true;
    const outer = at.parent;
    if (ts.isCallExpression(outer) && isNamedCall(outer.expression, 'op')) return false;
  }
  return ts.isBlock(at) && blockDeclares(at, name) ? true : undefined;
}

/** True when `root` is bound inside the op body around `from` (a local or parameter), so it is out of scope at the op spec. */
function isLocalToOp(root: string, from: ts.Node): boolean {
  for (let at: ts.Node = from.parent; !ts.isSourceFile(at); at = at.parent) {
    const verdict = scopeVerdict(at, root);
    if (verdict !== undefined) return verdict;
  }
  return false;
}

function bindsName(binding: ts.BindingName, name: string): boolean {
  if (ts.isIdentifier(binding)) return binding.text === name;
  return binding.elements.some(
    (element) => !ts.isOmittedExpression(element) && bindsName(element.name, name),
  );
}

function memberOf(spec: ts.TypeLiteralNode, name: string): ts.PropertySignature | undefined {
  return spec.members.find(
    (member): member is ts.PropertySignature =>
      ts.isPropertySignature(member) && member.name.getText() === name,
  );
}

function importedNames(file: ts.SourceFile): ReadonlySet<string> {
  const names = new Set<string>();
  for (const statement of file.statements) {
    const bindings = ts.isImportDeclaration(statement)
      ? statement.importClause?.namedBindings
      : undefined;
    if (bindings !== undefined && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) names.add(element.name.text);
    }
  }
  return names;
}

/**
 * Edit that adds one import statement on the line of the last import (or the first line), never a new line,
 * so the line numbers of every other diagnostic stay valid; a formatter regroups it later.
 */
function importEdit(file: ts.SourceFile, line: string): TextEdit {
  const imports = file.statements.filter(ts.isImportDeclaration);
  const last = imports[imports.length - 1];
  return last === undefined
    ? { start: 0, end: 0, text: `${line} ` }
    : { start: last.getEnd(), end: last.getEnd(), text: ` ${line}` };
}

function extensionOf(path: string, extension: ImportExtension): string {
  return `${path.slice(0, path.length - posix.extname(path).length)}${extension}`;
}

/** Relative specifier from a project-relative file to a project-relative module path. */
export function relativeSpecifier(
  from: string,
  target: string,
  extension: ImportExtension,
): string {
  const relative = posix.relative(posix.dirname(from), target);
  return extensionOf(/^\.\.?\//.test(relative) ? relative : `./${relative}`, extension);
}

/** The `kind` member of the type literal in `spec`, when `spec` holds `type S = { ... }`. */
function specMember(spec: ts.SourceFile, kind: Addition['kind']): ts.PropertySignature | undefined {
  const literal = spec.statements[0];
  const typeNode =
    literal !== undefined && ts.isTypeAliasDeclaration(literal) ? literal.type : undefined;
  return typeNode !== undefined && ts.isTypeLiteralNode(typeNode)
    ? memberOf(typeNode, kind)
    : undefined;
}

/** Spec text with the member `kind` set to `next`: replaced in place, or added to the literal, or a new literal. */
function withMember(
  text: string | undefined,
  spec: ts.SourceFile | undefined,
  type: ts.TypeNode | undefined,
  kind: Addition['kind'],
  next: string,
): string {
  if (type !== undefined && text !== undefined && spec !== undefined) {
    const offset = 'type S = '.length;
    return `${text.slice(0, type.getStart(spec) - offset)}${next}${text.slice(type.getEnd() - offset)}`;
  }
  if (text === undefined) return `{ ${kind}: ${next} }`;
  return `${text.slice(0, text.lastIndexOf('}')).trimEnd()}; ${kind}: ${next} }`;
}

/** The existing member type (unless it is empty) followed by the fresh types, joined as a union or an intersection. */
function joinTypes(
  existing: string | undefined,
  fresh: readonly string[],
  kind: Addition['kind'],
): string {
  const empty = existing === undefined || existing === 'never' || existing === '{}';
  return [...(empty ? [] : [existing]), ...fresh].join(kind === 'errors' ? ' | ' : ' & ');
}

/** Spec text widened by `types` for one member; `undefined` when every type is already named there. */
function widenSpecText(
  text: string | undefined,
  kind: Addition['kind'],
  types: readonly string[],
): string | undefined {
  const spec =
    text === undefined
      ? undefined
      : ts.createSourceFile('spec.ts', `type S = ${text};`, ts.ScriptTarget.Latest, true);
  const current = spec === undefined ? undefined : specMember(spec, kind);
  const existing = current?.type?.getText(spec);
  const fresh = types.filter((type) => existing === undefined || !existing.includes(type));
  if (fresh.length === 0) return undefined;
  return withMember(text, spec, current?.type, kind, joinTypes(existing, fresh, kind));
}

/** Edit that replaces the spec literal, or inserts `<text>` after the `op` identifier when there is none. */
function specReplacement(
  file: ts.SourceFile,
  target: { readonly builder: ts.CallExpression; readonly spec: ts.TypeLiteralNode | undefined },
  text: string,
): TextEdit {
  if (target.spec !== undefined) {
    return { start: target.spec.getStart(file), end: target.spec.getEnd(), text };
  }
  const at = target.builder.expression.getEnd();
  return { start: at, end: at, text: `<${text}>` };
}

/** Edit of one op spec: adds the failure and deps types named by the diagnostics. */
function specEdit(
  file: ts.SourceFile,
  target: { readonly builder: ts.CallExpression; readonly spec: ts.TypeLiteralNode | undefined },
  additions: readonly Addition[],
): TextEdit | undefined {
  let text = target.spec?.getText(file);
  let changed = false;
  for (const kind of ['errors', 'deps'] as const) {
    const types = [...new Set(additions.filter((a) => a.kind === kind).map((a) => a.type))];
    if (types.length === 0) continue;
    const widened = widenSpecText(text, kind, types);
    if (widened === undefined) continue;
    text = widened;
    changed = true;
  }
  return !changed || text === undefined ? undefined : specReplacement(file, target, text);
}

function applyEdits(source: string, edits: readonly TextEdit[]): string {
  return [...edits]
    .sort((a, b) => b.start - a.start)
    .reduce(
      (text, edit) => `${text.slice(0, edit.start)}${edit.text}${text.slice(edit.end)}`,
      source,
    );
}

export interface FixContext {
  readonly file: string;
  readonly importStyle: ImportStyle;
  readonly extension: ImportExtension;
}

type OpTarget = NonNullable<ReturnType<typeof enclosingOp>>;

function diagnosticKind(message: string): Addition['kind'] | undefined {
  if (MESSAGE_ERROR.test(message)) return 'errors';
  return MESSAGE_DEP.test(message) ? 'deps' : undefined;
}

/** What to add for one diagnostic: the operand type of the argument, else the tags of the message (errors only). */
function additionsFor(
  kind: Addition['kind'],
  arg: ts.Expression,
  message: string,
  reader: SpecReader,
): readonly Addition[] {
  const type = typeOfArgument(arg, kind, reader);
  if (type !== undefined) return [{ kind, type, needs: coreTypesIn(type) }];
  if (kind !== 'errors') return [];
  return (tagsOfMessage(message, reader.file) ?? []).map((tag) => ({ kind, type: tag, needs: [] }));
}

/** The op and the additions one diagnostic asks for; `undefined` when it names nothing we can widen. */
function additionOf(
  reader: SpecReader,
  diagnostic: TsDiagnostic,
): { readonly target: OpTarget; readonly found: readonly Addition[] } | undefined {
  const kind = diagnosticKind(diagnostic.message);
  if (kind === undefined) return undefined;
  const { file } = reader;
  const position = file.getPositionOfLineAndCharacter(diagnostic.line - 1, diagnostic.column - 1);
  const used = useCallAt(file, position);
  const target = used === undefined ? undefined : enclosingOp(used.call);
  if (target === undefined || used === undefined) return undefined;
  const found = additionsFor(kind, used.arg, diagnostic.message, reader);
  return found.length === 0 ? undefined : { target, found };
}

/** Additions per op builder, in the order the diagnostics name them. */
function collectAdditions(
  reader: SpecReader,
  diagnostics: readonly TsDiagnostic[],
): Map<ts.CallExpression, { target: OpTarget; additions: Addition[] }> {
  const bySpec = new Map<ts.CallExpression, { target: OpTarget; additions: Addition[] }>();
  for (const diagnostic of diagnostics) {
    const addition = additionOf(reader, diagnostic);
    if (addition === undefined) continue;
    const { target, found } = addition;
    const entry = bySpec.get(target.builder) ?? { target, additions: [] };
    entry.additions.push(...found);
    bySpec.set(target.builder, entry);
  }
  return bySpec;
}

/** Widens op specs named by `use: ... not declared` diagnostics; returns the new text or `undefined` when no fix applies. */
export function fixSpecs(
  source: string,
  diagnostics: readonly TsDiagnostic[],
  context: FixContext,
): string | undefined {
  const file = ts.createSourceFile(context.file, source, ts.ScriptTarget.Latest, true);
  const reader: SpecReader = { file, coreOf: coreCalleeOfFile(file) };
  const edits: TextEdit[] = [];
  const wanted = new Set<string>();
  for (const { target, additions } of collectAdditions(reader, diagnostics).values()) {
    const edit = specEdit(file, target, additions);
    if (edit === undefined) continue;
    edits.push(edit);
    for (const name of additions.flatMap((addition) => addition.needs)) wanted.add(name);
  }
  if (edits.length === 0) return undefined;
  const have = moduleNames(file);
  const source$ = context.importStyle === 'kit' ? '@better-effect/kit' : '@better-effect/core';
  const missing = [...wanted].filter((name) => !have.has(name)).sort();
  if (missing.length > 0)
    edits.push(importEdit(file, `import type { ${missing.join(', ')} } from '${source$}';`));
  return applyEdits(source, edits);
}

/** The `classify` arrow (argument of an `airlock` call) that contains `position`. */
function classifyArrowAt(file: ts.SourceFile, position: number): ts.ArrowFunction | undefined {
  const arrow = closest(nodeAt(file, position), (node) => {
    if (!ts.isArrowFunction(node)) return false;
    const property = node.parent;
    if (!ts.isPropertyAssignment(property) || property.name.getText(file) !== 'classify')
      return false;
    const literal = property.parent;
    const call = ts.isObjectLiteralExpression(literal) ? literal.parent : undefined;
    return call !== undefined && isNamedCall(call, 'airlock');
  });
  return arrow !== undefined && ts.isArrowFunction(arrow) ? arrow : undefined;
}

/** Classify arrows that a diagnostic at `unknown` points into, once each. */
function unknownClassifyArrows(
  file: ts.SourceFile,
  diagnostics: readonly TsDiagnostic[],
): ReadonlyMap<number, ts.ArrowFunction> {
  const arrows = new Map<number, ts.ArrowFunction>();
  for (const diagnostic of diagnostics) {
    if (!diagnostic.message.includes("'unknown'")) continue;
    const position = file.getPositionOfLineAndCharacter(diagnostic.line - 1, diagnostic.column - 1);
    const arrow = classifyArrowAt(file, position);
    if (arrow !== undefined) arrows.set(arrow.getStart(file), arrow);
  }
  return arrows;
}

/** Edit that replaces the arrow body with `new UnknownFailure(...)`; `undefined` when the parameter is not a plain name. */
function unknownBodyEdit(arrow: ts.ArrowFunction, file: ts.SourceFile): TextEdit | undefined {
  const parameter = arrow.parameters[0];
  if (parameter === undefined || !ts.isIdentifier(parameter.name)) return undefined;
  const name = parameter.name.text;
  const fields = name === 'cause' ? 'cause' : `cause: ${name}`;
  return {
    start: arrow.body.getStart(file),
    end: arrow.body.getEnd(),
    text: `new UnknownFailure({ ${fields} })`,
  };
}

/** Rewrites classify arrows whose result is `unknown` per the diagnostics to `new UnknownFailure({ cause })`. */
export function fixUnknownFailure(
  source: string,
  diagnostics: readonly TsDiagnostic[],
  context: FixContext,
): FileFix {
  const file = ts.createSourceFile(context.file, source, ts.ScriptTarget.Latest, true);
  const edits: TextEdit[] = [];
  const lines: number[] = [];
  for (const arrow of unknownClassifyArrows(file, diagnostics).values()) {
    const edit = unknownBodyEdit(arrow, file);
    if (edit === undefined) continue;
    edits.push(edit);
    lines.push(file.getLineAndCharacterOfPosition(arrow.getStart(file)).line + 1);
  }
  if (edits.length === 0) return { text: undefined, unknownLines: [] };
  if (!importedNames(file).has('UnknownFailure')) {
    const specifier = relativeSpecifier(context.file, 'airlocks/unknown.ts', context.extension);
    edits.push(importEdit(file, `import { UnknownFailure } from '${specifier}';`));
  }
  return { text: applyEdits(source, edits), unknownLines: lines.sort((a, b) => a - b) };
}
