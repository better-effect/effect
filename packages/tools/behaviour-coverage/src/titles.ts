import ts from 'typescript';

const CREDITED_MODIFIERS: readonly string[] = Object.freeze([
  'only',
  'each',
  'concurrent',
  'sequential',
]);
const TEST_CALLEES: readonly string[] = Object.freeze(['it', 'test']);
const SUITE_CALLEE = 'describe';
const COMPUTED_MODIFIER = '[]';

function calleeNames(node: ts.Expression): readonly string[] {
  if (ts.isIdentifier(node)) return [node.text];
  if (ts.isPropertyAccessExpression(node)) {
    return [...calleeNames(node.expression), node.name.text];
  }
  if (ts.isElementAccessExpression(node)) {
    return [...calleeNames(node.expression), COMPUTED_MODIFIER];
  }
  if (ts.isCallExpression(node)) return calleeNames(node.expression);
  return ts.isTaggedTemplateExpression(node) ? calleeNames(node.tag) : [];
}

function creditedChain(names: readonly string[]): boolean {
  return names.slice(1).every((name) => CREDITED_MODIFIERS.includes(name));
}

function titleTexts(node: ts.Expression | undefined): readonly string[] {
  if (node === undefined) return [];
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (!ts.isTemplateExpression(node)) return [];
  return [node.head.text, ...node.templateSpans.map((span) => span.literal.text)];
}

export function testTitles(text: string, file: string): readonly string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const names = calleeNames(node.expression);
      const [first = ''] = names;
      if (first === SUITE_CALLEE && !creditedChain(names)) return;
      if (TEST_CALLEES.includes(first) && creditedChain(names)) {
        found.push(...titleTexts(node.arguments[0]));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS));
  return found;
}
