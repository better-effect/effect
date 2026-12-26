import type { Context, CreateOnceRule, ESTree } from '@oxlint/plugins';
import { unwrap } from './module-state-syntax.ts';
import { testFunctionOf } from './test-callee.ts';

export const DEFAULT_MAX_TITLE = 120;

export const PASTED_PHRASE: Readonly<RegExp> = Object.freeze(
  /(?:these )?(?:unit )?tests (?:are )?generated from this BDD description/iu,
);

const TRAILING_MARKS: Readonly<RegExp> = Object.freeze(/[\s:.,;-]+$/u);
const TEST_CALLEES: readonly string[] = Object.freeze(['it', 'test']);
const GUIDE = 'Guide: ai-sdlc/repository/knowledge/code.md';

interface Title {
  readonly node: ESTree.Node;
  readonly text: string;
  readonly fixed: boolean;
}

function idsIn(text: string): readonly string[] {
  return [...new Set(text.match(/\b[A-Z][A-Z0-9]*(?:-[A-Za-z0-9]+)*-\d+[A-Za-z]?\b/gu) ?? [])];
}

function templateTitle(node: ESTree.TemplateLiteral, context: Context): Title {
  const [only, ...rest] = node.quasis;
  const cooked = rest.length === 0 ? only?.value.cooked : undefined;
  const text = cooked ?? context.sourceCode.getText(node).slice(1, -1);
  return { node, text, fixed: rest.length === 0 };
}

function titleOf(wrapped: ESTree.Node, context: Context): Title | undefined {
  const node = unwrap(wrapped);
  if (node.type === 'TemplateLiteral') return templateTitle(node, context);
  if (node.type === 'Literal') {
    return typeof node.value === 'string' ? { node, text: node.value, fixed: true } : undefined;
  }
  if (node.type !== 'BinaryExpression' || node.operator !== '+') return undefined;
  const sides = [node.left, node.right].map(
    (side) => titleOf(side, context) ?? { text: context.sourceCode.getText(side), fixed: false },
  );
  const text = sides.map((side) => side.text).join('');
  return { node, text, fixed: sides.every((side) => side.fixed) };
}

function maxOf(options: readonly unknown[]): number {
  const max: unknown = Reflect.get(Object(options[0]), 'max');
  return typeof max === 'number' ? max : DEFAULT_MAX_TITLE;
}

function quoted(name: string): string {
  return /['\\\r\n]/u.test(name) ? JSON.stringify(name) : `'${name}'`;
}

export const shortSuiteTitle: CreateOnceRule = {
  meta: {
    type: 'suggestion',
    fixable: 'code',
    docs: { description: 'Require a short describe title with no pasted behaviour text' },
    schema: [
      {
        type: 'object',
        properties: { max: { type: 'integer', minimum: 1 } },
        additionalProperties: false,
      },
    ],
    messages: {
      pasted: `This describe title holds a pasted behaviour text. Keep only the short name: {{name}}. ${GUIDE}`,
      unnamed: `This describe title holds a pasted behaviour text. Write a short name of at most {{max}} characters in its place. ${GUIDE}`,
      lostIds: `This describe title holds a pasted behaviour text that names {{ids}}, and no it title of this file does. Put each id in the title of its case, then keep only the short name. ${GUIDE}`,
      tooLong: `This describe title has {{length}} characters and the limit is {{max}}. Write a short name, and put each behaviour in an it title. ${GUIDE}`,
    },
  },
  createOnce(context) {
    const suites: Title[] = [];
    const held = new Set<string>();
    function judge({ node, text, fixed }: Title, max: number): void {
      const phrase = PASTED_PHRASE.exec(text);
      const limit = String(max);
      if (phrase === null) {
        const length = String(text.length);
        if (text.length > max) {
          context.report({ node, messageId: 'tooLong', data: { length, max: limit } });
        }
        return;
      }
      const name = text.slice(0, phrase.index).replace(TRAILING_MARKS, '');
      const lost = idsIn(text.slice(phrase.index)).filter((id) => !held.has(id));
      const bare = context.sourceCode.getCommentsInside(node).length === 0;
      if (lost.length > 0) {
        context.report({ node, messageId: 'lostIds', data: { ids: lost.join(', ') } });
      } else if (!(fixed && bare) || name === '' || name.length > max) {
        context.report({ node, messageId: 'unnamed', data: { max: limit } });
      } else {
        const short = quoted(name);
        context.report({
          node,
          messageId: 'pasted',
          data: { name: short },
          fix: (fixer) => fixer.replaceText(node, short),
        });
      }
    }
    return {
      before(): void {
        suites.splice(0);
        held.clear();
      },
      CallExpression(node): void {
        const [first] = node.arguments;
        const title = first === undefined ? undefined : titleOf(first, context);
        if (title === undefined) return;
        const name = testFunctionOf(node.callee, context) ?? '';
        if (name === 'describe') suites.push(title);
        else if (TEST_CALLEES.includes(name)) for (const id of idsIn(title.text)) held.add(id);
      },
      'Program:exit'(): void {
        for (const suite of suites) judge(suite, maxOf(context.options));
      },
    };
  },
};
