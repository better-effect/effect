import type { ArrowFunction, Node, SourceFile } from 'typescript';
import {
  ScriptTarget,
  createSourceFile,
  forEachChild,
  isArrowFunction,
  isCallExpression,
  isIdentifier,
  isObjectLiteralExpression,
  isPropertyAssignment,
  isSourceFile,
} from 'typescript';
import { helperNamesIn } from './no-retry-helper.ts';
import { applyEdits, importEdit, importedNames, relativeSpecifier } from './repair-spec-text.ts';
import type { TextEdit } from './repair-spec-text.ts';
import { isNamedCall } from './repair-type-names.ts';
import type { ImportExtension, ImportStyle, TsDiagnostic } from './types.ts';

export interface FileFix {
  readonly text: string | undefined;
  readonly unknownLines: readonly number[];
}

export interface FixContext {
  readonly file: string;
  readonly importStyle: ImportStyle;
  readonly extension: ImportExtension;
}

function closest(node: Node, test: (candidate: Node) => boolean): Node | undefined {
  for (let at: Node = node; ; at = at.parent) {
    if (test(at)) return at;
    if (isSourceFile(at)) return undefined;
  }
}

function nodeAt(file: SourceFile, position: number): Node {
  let found: Node = file;
  const visit = (node: Node): void => {
    if (position >= node.getStart(file) && position < node.getEnd()) {
      found = node;
      forEachChild(node, visit);
    }
  };
  forEachChild(file, visit);
  return found;
}

function isHelperClassifier(arrow: ArrowFunction, helpers: ReadonlySet<string>): boolean {
  const call = arrow.parent;
  if (!isCallExpression(call) || !isIdentifier(call.expression)) return false;
  return call.arguments[0] === arrow && helpers.has(call.expression.text);
}

function classifyArrowAt(
  file: SourceFile,
  position: number,
  helpers: ReadonlySet<string>,
): ArrowFunction | undefined {
  const arrow = closest(nodeAt(file, position), (node) => {
    if (!isArrowFunction(node)) return false;
    if (isHelperClassifier(node, helpers)) return true;
    const property = node.parent;
    if (!isPropertyAssignment(property) || property.name.getText(file) !== 'classify') return false;
    const literal = property.parent;
    const call = isObjectLiteralExpression(literal) ? literal.parent : undefined;
    return call !== undefined && isNamedCall(call, 'airlock');
  });
  return arrow !== undefined && isArrowFunction(arrow) ? arrow : undefined;
}

function unknownClassifyArrows(
  file: SourceFile,
  diagnostics: readonly TsDiagnostic[],
): ReadonlyMap<number, ArrowFunction> {
  const arrows = new Map<number, ArrowFunction>();
  const helpers = helperNamesIn(file);
  for (const diagnostic of diagnostics) {
    if (!diagnostic.message.includes("'unknown'")) continue;
    const position = file.getPositionOfLineAndCharacter(diagnostic.line - 1, diagnostic.column - 1);
    const arrow = classifyArrowAt(file, position, helpers);
    if (arrow !== undefined) arrows.set(arrow.getStart(file), arrow);
  }
  return arrows;
}

function unknownBodyEdit(arrow: ArrowFunction, file: SourceFile): TextEdit | undefined {
  const parameter = arrow.parameters[0];
  if (parameter === undefined || !isIdentifier(parameter.name)) return undefined;
  const name = parameter.name.text;
  const fields = name === 'cause' ? 'cause' : `cause: ${name}`;
  return {
    start: arrow.body.getStart(file),
    end: arrow.body.getEnd(),
    text: `new UnknownFailure({ ${fields} })`,
  };
}

export function fixUnknownFailure(
  source: string,
  diagnostics: readonly TsDiagnostic[],
  context: FixContext,
): FileFix {
  const file = createSourceFile(context.file, source, ScriptTarget.Latest, true);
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
  return { text: applyEdits(source, edits), unknownLines: lines.toSorted((a, b) => a - b) };
}
