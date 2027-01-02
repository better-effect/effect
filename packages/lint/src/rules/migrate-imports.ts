import type { Context, Fixer, Node } from '@oxlint/plugins';
import { asRecord, nodesOf } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { collectEffectBindings } from '../kit/effect-bindings.ts';
import { guideURL } from '../mapping.ts';
import { messagesOf } from '../catalogue.ts';
import {
  additionFindings,
  blockEdit,
  declarationEditsOf,
  importBlock,
  mergeEditsOf,
  removalFindings,
} from './migrate-imports/edits.ts';
import { planAdditions } from './migrate-imports/plan.ts';
import { scanDeclarations, scanManualMembers, scanUnresolved } from './migrate-imports/scan.ts';
import type { ReferenceIDs } from './migrate-imports/scan.ts';
import {
  DEFAULT_IMPORT_STYLE,
  PACKAGE_ORDER,
  lineEnding,
  reexportFindings,
} from './migrate-imports/support.ts';
import type { Finding, ImportStyle } from './migrate-imports/support.ts';
import { isProgramNode } from '../kit/node-guards.ts';

export { DEFAULT_IMPORT_STYLE, PACKAGE_ORDER } from './migrate-imports/support.ts';
export type { ImportStyle } from './migrate-imports/support.ts';

function collectFindings(
  context: Context,
  programNode: Node,
  style: ImportStyle,
): readonly Finding[] {
  const sourceCode = context.sourceCode;
  const text = sourceCode.text;
  const program = asRecord(programNode);
  const body = nodesOf(program['body']);
  const findings: Finding[] = [];
  if (!isProgramNode(programNode)) return [];
  const bindings = new Map(collectEffectBindings(programNode));
  const eol = lineEnding(text);
  const referenceIDs: ReferenceIDs = [];

  const deadDeclarations = scanDeclarations(sourceCode, body, findings, referenceIDs);
  const firstUse = scanUnresolved(sourceCode, bindings, findings, referenceIDs);
  scanManualMembers(context, referenceIDs, bindings, findings);
  reexportFindings(program, findings);

  const declarations = body.filter((statement) => statement['type'] === 'ImportDeclaration');
  const plan = planAdditions(context, declarations, firstUse, style);
  const block = importBlock(plan, PACKAGE_ORDER, eol);
  const placed =
    block === '' ? undefined : deadDeclarations.find((entry) => entry.full)?.declaration;
  const placeEdit = blockEdit(block, placed, declarations, body, text, eol);
  const mergeEdits = mergeEditsOf(sourceCode, plan.mergeGroups);
  const declarationEdits = declarationEditsOf(sourceCode, deadDeclarations, placed, placeEdit);

  findings.push(...removalFindings(deadDeclarations, declarationEdits));
  findings.push(...additionFindings(plan, placeEdit, mergeEdits));
  return findings.toSorted((a, b) => a.position - b.position);
}

export const migrateImportsRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'migrate-imports',
    meta: {
      type: 'problem',
      fixable: 'code',
      schema: [
        {
          type: 'object',
          properties: { importStyle: { enum: ['packages', 'kit'] } },
          additionalProperties: false,
        },
      ],
      docs: {
        description: 'Move effect imports to the better-effect packages.',
        url: guideURL('imports'),
      },
      messages: messagesOf('migrate-imports'),
    },
    defaultOptions: [{ importStyle: DEFAULT_IMPORT_STYLE }],
    createOnce: (context) => {
      let style: ImportStyle = DEFAULT_IMPORT_STYLE;
      return {
        before(): void {
          const [options] = readOptions<readonly [{ readonly importStyle: ImportStyle }]>(context, [
            { importStyle: DEFAULT_IMPORT_STYLE },
          ]);
          style = options.importStyle;
        },
        'Program:exit'(program: Node): void {
          for (const finding of collectFindings(context, program, style)) {
            const edit = finding.edit;
            context.report({
              node: finding.node,
              messageId: finding.messageId,
              ...(finding.data === undefined ? {} : { data: finding.data }),
              ...(edit === undefined
                ? {}
                : {
                    fix: (fixer: Fixer) =>
                      fixer.replaceTextRange([edit.start, edit.end], edit.text),
                  }),
            });
          }
        },
      };
    },
  }),
);
