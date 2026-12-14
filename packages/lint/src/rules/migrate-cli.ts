import type { Context, Fixer, Node } from '@oxlint/plugins';
import {
  asNode,
  asRecord,
  descendantNodes,
  identifierName,
  isRecord,
  nameOrValueOf,
  nodesOf,
  rangeOf,
} from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { collectEffectBindings } from '../kit/effect-bindings.ts';
import { declaredNames } from '../kit/emitted-names.ts';
import { isProgramNode } from '../kit/node-guards.ts';
import { messagesOf } from '../catalogue.ts';
import { guideUrl } from '../mapping.ts';
import type { TreeScope } from './migrate-cli/bindings.ts';
import {
  cliBindingsOf,
  cliCallMember,
  markBad,
  platformBindingsOf,
  textOf,
} from './migrate-cli/bindings.ts';
import type { CommandModel } from './migrate-cli/commands.ts';
import { commandsOf } from './migrate-cli/commands.ts';
import { treeEdits } from './migrate-cli/edits.ts';
import type { TreeModel } from './migrate-cli/edits.ts';
import { runSiteOf } from './migrate-cli/run-site.ts';

const CITTY_SOURCE = 'citty';

function scopeOf(context: Context, program: NodeRecord, effect: TreeScope['effect']): TreeScope {
  return {
    text: context.sourceCode.text,
    program,
    bindings: cliBindingsOf(program),
    effect,
    platform: platformBindingsOf(program),
    bad: [],
    consumed: new Set(),
  };
}

function isCliCall(scope: TreeScope, node: NodeRecord): boolean {
  return cliCallMember(node, scope.bindings) !== undefined;
}

function hasCommandCall(scope: TreeScope): boolean {
  return descendantNodes(scope.program).some((node) => {
    const use = cliCallMember(node, scope.bindings);
    return use?.module === 'Command' && (use.member === 'make' || use.member === 'run');
  });
}

function unusedCliCalls(scope: TreeScope): NodeRecord[] {
  return descendantNodes(scope.program).filter(
    (node) => isCliCall(scope, node) && !scope.consumed.has(node),
  );
}

function cittyAlreadyImported(scope: TreeScope): boolean {
  return nodesOf(scope.program['body']).some(
    (statement) =>
      statement['type'] === 'ImportDeclaration' &&
      nameOrValueOf(statement['source']) === CITTY_SOURCE,
  );
}

function validateChildren(scope: TreeScope, commands: readonly CommandModel[]): void {
  const names = new Set(commands.map((command) => command.name));
  for (const command of commands) {
    for (const child of command.children ?? []) {
      if (!names.has(identifierName(child) ?? '')) markBad(scope, child);
    }
  }
}

function validateRun(scope: TreeScope, commands: readonly CommandModel[]): TreeModel['run'] {
  const site = runSiteOf(scope);
  if (site.kind === 'bad') return undefined;
  if (site.kind === 'none') return undefined;
  if (!commands.some((command) => command.name === site.model.root)) {
    markBad(scope, site.model.statement);
    return undefined;
  }
  return site.model;
}

function uniqueName(base: string, taken: Set<string>): string {
  let name = base;
  for (let counter = 2; taken.has(name); counter += 1) name = `${base}${String(counter)}`;
  return name;
}

function handlersOf(
  commands: readonly CommandModel[],
  taken: Set<string>,
): ReadonlyMap<string, string> {
  const handlers = new Map<string, string>();
  for (const command of commands) {
    if (command.handler?.kind !== 'inline') continue;
    const name = uniqueName(`${command.name}Handler`, taken);
    taken.add(name);
    handlers.set(command.name, name);
  }
  return handlers;
}

function useOf(scope: TreeScope, node: NodeRecord): string {
  const callee = node['type'] === 'CallExpression' ? node['callee'] : undefined;
  return textOf(scope, isRecord(callee) ? callee : node);
}

function firstBad(scope: TreeScope): NodeRecord | undefined {
  return [...scope.bad].toSorted((left, right) => rangeOf(left)[0] - rangeOf(right)[0])[0];
}

function reportFallback(context: Context, scope: TreeScope, bad: NodeRecord): void {
  context.report({
    node: asNode(bad),
    messageId: 'fallbackCliTree',
    data: { use: useOf(scope, bad) },
  });
}

function reportTree(
  context: Context,
  scope: TreeScope,
  commands: readonly CommandModel[],
  model: TreeModel,
): void {
  const first = commands[0];
  if (first === undefined) return;
  context.report({
    node: asNode(first.callee),
    messageId: 'autoCliTree',
    fix: (fixer: Fixer) =>
      treeEdits(scope, model).map((edit) => fixer.replaceTextRange([...edit.range], edit.text)),
  });
}

function checkProgram(context: Context, program: Node): void {
  if (!isProgramNode(program)) return;
  const effect = collectEffectBindings(program);
  const scope = scopeOf(context, asRecord(program), effect);
  if (!hasCommandCall(scope)) return;
  if (cittyAlreadyImported(scope)) {
    const first = descendantNodes(scope.program).find(
      (node) => cliCallMember(node, scope.bindings)?.member === 'make',
    );
    if (first !== undefined) markBad(scope, first);
  }
  const commands = commandsOf(scope);
  validateChildren(scope, commands);
  const run = validateRun(scope, commands);
  for (const node of unusedCliCalls(scope)) markBad(scope, node);
  const bad = firstBad(scope);
  if (bad !== undefined) {
    reportFallback(context, scope, bad);
    return;
  }
  const handlers = handlersOf(commands, new Set(declaredNames(context.sourceCode)));
  reportTree(context, scope, commands, { commands, run, handlers });
}

export const migrateCliRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'migrate-cli',
    meta: {
      type: 'problem',
      fixable: 'code',
      schema: [],
      docs: {
        description: 'Replace an Effect command tree with citty commands.',
        url: guideUrl('rule-migrate-cli'),
      },
      messages: messagesOf('migrate-cli'),
    },
    defaultOptions: [],
    createOnce: (context) => ({
      'Program:exit'(program: Node): void {
        checkProgram(context, program);
      },
    }),
  }),
);
