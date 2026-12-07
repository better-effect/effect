import ts from 'typescript';

export type ErasedOpShape = 'runnable' | 'holding';

export interface ErasedOpSpelling {
  readonly file: string;
  readonly line: number;
  readonly shape: ErasedOpShape;
}

export const OP_TYPE_NAME = 'Op';

export const ALIAS_FILE = 'kernel/src/types.ts';

export const ALIAS_SHAPES: ReadonlyMap<string, ErasedOpShape> = new Map([
  ['AnyOp', 'holding'],
  ['RunnableOp', 'runnable'],
]);

const RUNNABLE_KINDS: readonly ts.SyntaxKind[] = [
  ts.SyntaxKind.UnknownKeyword,
  ts.SyntaxKind.UnknownKeyword,
  ts.SyntaxKind.UnknownKeyword,
];

const HOLDING_KINDS: readonly ts.SyntaxKind[] = [
  ts.SyntaxKind.UnknownKeyword,
  ts.SyntaxKind.UnknownKeyword,
  ts.SyntaxKind.NeverKeyword,
];

const sameKinds = (left: readonly ts.SyntaxKind[], right: readonly ts.SyntaxKind[]): boolean =>
  left.length === right.length && left.every((kind, index) => kind === right[index]);

function shapeOf(node: ts.TypeReferenceNode): ErasedOpShape | undefined {
  if (!ts.isIdentifier(node.typeName) || node.typeName.text !== OP_TYPE_NAME) return undefined;
  const kinds = (node.typeArguments ?? []).map((argument) => argument.kind);
  if (sameKinds(kinds, RUNNABLE_KINDS)) return 'runnable';
  return sameKinds(kinds, HOLDING_KINDS) ? 'holding' : undefined;
}

function isAliasDefinition(file: string, node: ts.TypeReferenceNode): boolean {
  const { parent } = node;
  return (
    file === ALIAS_FILE &&
    ts.isTypeAliasDeclaration(parent) &&
    parent.type === node &&
    ts.isSourceFile(parent.parent) &&
    ALIAS_SHAPES.get(parent.name.text) === shapeOf(node)
  );
}

export const parsedSource = (file: string, text: string): ts.SourceFile =>
  ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);

export function erasedOpSpellingsOf(file: string, text: string): readonly ErasedOpSpelling[] {
  const source = parsedSource(file, text);
  const found: ErasedOpSpelling[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isTypeReferenceNode(node)) {
      const shape = shapeOf(node);
      if (shape !== undefined && !isAliasDefinition(file, node)) {
        const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
        found.push({ file, line, shape });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}
