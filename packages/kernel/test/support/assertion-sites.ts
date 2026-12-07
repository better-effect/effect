import ts from 'typescript';

export interface AssertionSite {
  readonly file: string;
  readonly line: number;
}

const CONST_NAME = 'const';

function isConstAssertion(node: ts.AsExpression | ts.TypeAssertion): boolean {
  return (
    ts.isTypeReferenceNode(node.type) &&
    ts.isIdentifier(node.type.typeName) &&
    node.type.typeName.text === CONST_NAME
  );
}

function isAssertion(node: ts.Node): node is ts.AsExpression | ts.TypeAssertion {
  return ts.isAsExpression(node) || ts.isTypeAssertionExpression(node);
}

export function assertionSitesOf(file: string, text: string): readonly AssertionSite[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const sites: AssertionSite[] = [];
  const visit = (node: ts.Node, inside: boolean): void => {
    const counted = isAssertion(node) && !isConstAssertion(node);
    if (counted && !inside) {
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      sites.push({ file, line });
    }
    ts.forEachChild(node, (child) => {
      visit(child, inside || counted);
    });
  };
  visit(source, false);
  return sites;
}
