import { causeOf, panic, run } from '@better-effect/core';
import type { Rule, SourceCode } from 'eslint';
import type { FixGenerator } from './fix.ts';
import {
  EMPTY_ASSERTION_RULE,
  LEFT_JSON_ASSERTION,
  lintSiteFile,
  resolveVariable,
  siteLinter,
  testFilesOf,
} from './fix-sites.ts';

type CallNode = Parameters<NonNullable<Rule.RuleListener['CallExpression']>>[0];

const RECORDER_PLUGIN = 'be-fix';

const RECORDER_RULE = `${RECORDER_PLUGIN}/json-assertions`;

const ASSERTION_TYPES: ReadonlySet<string> = new Set(['TSAsExpression', 'TSTypeAssertion']);

function isJSONParse(node: CallNode, sourceCode: SourceCode): boolean {
  const { callee } = node;
  if (callee.type !== 'MemberExpression' || callee.computed) return false;
  const { object, property } = callee;
  if (object.type !== 'Identifier' || object.name !== 'JSON') return false;
  if (property.type !== 'Identifier' || property.name !== 'parse') return false;
  const variable = resolveVariable(sourceCode.getScope(node), object.name);
  return variable === undefined || variable.defs.length === 0;
}

function recorderRule(): Rule.RuleModule {
  return {
    meta: { schema: [] },
    create: (context) => ({
      CallExpression: (node) => {
        if (!ASSERTION_TYPES.has(node.parent.type)) return;
        if (!isJSONParse(node, context.sourceCode)) return;
        context.report({ node, message: LEFT_JSON_ASSERTION });
      },
    }),
  };
}

export const jsonAssertionFixes: FixGenerator = Object.freeze<FixGenerator>({
  id: 'json-assertion',
  generate: async (context) => {
    const listed = await run(testFilesOf(context));
    if (listed.kind !== 'ok') return panic(causeOf(listed));
    if (listed.value.length === 0) return [];
    const eslint = siteLinter(context.cwd, {
      plugins: { [RECORDER_PLUGIN]: { rules: { 'json-assertions': recorderRule() } } },
      rules: { [RECORDER_RULE]: 'error' },
      typed: false,
    });
    for (const file of listed.value) {
      const text = await context.read(file);
      if (text === undefined) continue;
      for (const message of await lintSiteFile(eslint, context.cwd, file, text)) {
        if (message.ruleId !== RECORDER_RULE) continue;
        context.site({
          file,
          line: message.line,
          rule: EMPTY_ASSERTION_RULE,
          outcome: 'left',
          suggestion: LEFT_JSON_ASSERTION,
        });
      }
    }
    return [];
  },
});
