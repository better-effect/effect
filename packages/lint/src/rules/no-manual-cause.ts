import type { Context, Fixer, Node } from '@oxlint/plugins';
import { messagesOf } from '../catalogue.ts';
import { asRecord, identifierName, nodesOf, parentOf, span } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { childOf } from '../kit/node-guards.ts';
import { accessAt, canReplace } from './no-manual-cause/access.ts';
import type { Access } from './no-manual-cause/access.ts';
import { switchRead, ternaryRead } from './no-manual-cause/reads.ts';
import type { CauseRead } from './no-manual-cause/reads.ts';

const NAME = 'no-manual-cause';

interface Match {
  readonly node: Node;
  readonly read: CauseRead;
  readonly access: Access | undefined;
}

function definesHelper(program: Node): boolean {
  return nodesOf(asRecord(program)['body']).some((entry) => {
    const declaration = childOf(entry, 'declaration') ?? entry;
    return (
      declaration['type'] === 'FunctionDeclaration' &&
      identifierName(declaration['id']) === 'causeOf'
    );
  });
}

function outerRead(node: NodeRecord): CauseRead | undefined {
  if (node['type'] === 'SwitchStatement') return switchRead(node);
  const parent = parentOf(node);
  if (parent?.['alternate'] === node && ternaryRead(parent) !== undefined) return undefined;
  return ternaryRead(node);
}

function gapBefore(node: NodeRecord): string {
  const parent = parentOf(node);
  if (parent?.['type'] !== 'ReturnStatement') return '';
  const keywordEnd = span(parent)[0] + 'return'.length;
  return span(node)[0] === keywordEnd ? ' ' : '';
}

function editsOf(group: readonly Match[], access: Access) {
  return (fixer: Fixer) => {
    const edits = group.map(({ node, read }) => {
      const call = `${access.local}(${read.result})`;
      const text = read.statement ? `return ${call};` : `${gapBefore(asRecord(node))}${call}`;
      return fixer.replaceTextRange(span(asRecord(node)), text);
    });
    if (access.after === undefined || access.addition === undefined) return edits;
    return [fixer.insertTextAfterRange(span(access.after), access.addition), ...edits];
  };
}

function reportAll(context: Context, matches: readonly Match[]): void {
  const adding = matches.filter((match) => match.access?.after !== undefined);
  for (const match of matches) {
    const { node, read, access } = match;
    const report = { node, messageId: 'manualCause', data: { result: read.result } };
    if (access === undefined || (access.after !== undefined && match !== adding[0])) {
      context.report(report);
    } else {
      const group = access.after === undefined ? [match] : adding;
      context.report({ ...report, fix: editsOf(group, access) });
    }
  }
}

export const noManualCauseRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: NAME,
    meta: {
      type: 'problem',
      fixable: 'code',
      schema: [],
      docs: { description: 'Report manual reads of a failed Result.' },
      messages: messagesOf(NAME),
    },
    defaultOptions: [],
    createOnce(context) {
      let program: Node | undefined;
      let matches: Match[] = [];
      function visit(node: Node): void {
        if (program === undefined) return;
        const record = asRecord(node);
        const read = outerRead(record);
        if (read === undefined) return;
        const access = canReplace(context, record, read)
          ? accessAt(context, program, record)
          : undefined;
        matches.push({ node, read, access });
      }
      return {
        Program(node: Node): void {
          program = definesHelper(node) ? undefined : node;
          matches = [];
        },
        ConditionalExpression: visit,
        SwitchStatement: visit,
        'Program:exit'(): void {
          reportAll(context, matches);
        },
      };
    },
  }),
);
