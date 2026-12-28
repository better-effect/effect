import type { Context, Fix, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  importedNames,
  importedNamespaces,
  visibleBeCallee,
} from '../kit/better-effect-imports.ts';
import type { BeName } from '../kit/better-effect-imports.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { writesShadowedName } from '../kit/shadowed-names.ts';
import { importDeclarations, importedLocalNames } from '../kit/imports.ts';
import { getTypedServices } from '../kit/typed.ts';
import type { TypedServices } from '../kit/typed.ts';
import { guardedResultOf } from './no-unreachable-rethrow/guard.ts';
import { entryFacts, latestAnchor } from './no-unreachable-rethrow/initializer-flow.ts';
import {
  isAcceptedByCauseOf,
  kindsOf,
  resultMembersOf,
} from './no-unreachable-rethrow/result-kinds.ts';
import type { ResultKind } from './no-unreachable-rethrow/result-kinds.ts';
import { importOf, rewriteFixes } from './no-unreachable-rethrow/rewrite.ts';
import { messagesOf } from '../catalogue.ts';

const PACKAGES: readonly string[] = Object.freeze(['core', 'kernel']);

const SOURCES: ReadonlySet<string> = new Set(PACKAGES.map((name) => `@better-effect/${name}`));

function directOnly<Value>(
  program: Node,
  found: ReadonlyMap<string, Value>,
): ReadonlyMap<string, Value> {
  const direct = new Set(
    importDeclarations(program)
      .filter(({ source }) => isRecord(source) && SOURCES.has(String(source['value'])))
      .flatMap(importedLocalNames),
  );
  return new Map([...found].filter(([local]) => direct.has(local)));
}

interface Finding {
  readonly result: NodeRecord;
  readonly kinds: string;
}

function losesCause(kinds: readonly ResultKind[]): boolean {
  return !kinds.includes('ok') && (kinds.includes('defect') || kinds.includes('aborted'));
}

function findingOf(
  context: Context,
  services: TypedServices,
  call: NodeRecord,
): Finding | undefined {
  const guarded = guardedResultOf(context, call);
  const source = importOf(context, call['callee'])?.['source'];
  if (guarded === undefined || !isRecord(source)) return undefined;
  const { result, filter } = guarded;
  const facts = guarded.initializer === true ? entryFacts(context, call, result) : [];
  if (facts === undefined) return undefined;
  const anchor = latestAnchor(facts);
  const type = services.checker.getTypeAtLocation(services.toTsNode(asNode(anchor ?? result)));
  const left = resultMembersOf(services.checker, type)
    .filter(({ kind }) => filter.literals.includes(kind) === filter.keeps)
    .filter(({ kind }) => facts.every((fact) => fact.literals.includes(kind) === fact.keeps));
  const kinds = kindsOf(left);
  const isReported = losesCause(kinds) && isAcceptedByCauseOf(services, source, left);
  return isReported ? { result, kinds: kinds.join(', ') } : undefined;
}

function report(context: Context, node: Node, finding: Finding, fixes: readonly Fix[]): void {
  const result = context.sourceCode.getText(asNode(finding.result));
  const data = { kinds: finding.kinds, result };
  const suggestible = fixes.length > 0 && !writesShadowedName(context.sourceCode, fixes);
  context.report({
    node,
    messageId: 'unreachableRethrow',
    data,
    ...(suggestible
      ? { suggest: [{ messageId: 'panicWithCause', data, fix: () => [...fixes] }] }
      : {}),
  });
}

interface VisitorState {
  names: ReadonlyMap<string, BeName>;
  namespaces: ReadonlyMap<string, string>;
  services: TypedServices | undefined;
}

function createVisitor(context: Context) {
  const state: VisitorState = {
    names: new Map(),
    namespaces: new Map(),
    services: undefined,
  };

  return {
    Program(program: Node): void {
      state.names = directOnly(program, importedNames(program, PACKAGES));
      state.namespaces = directOnly(program, importedNamespaces(program, PACKAGES));
      state.services = getTypedServices(context);
    },
    CallExpression(node: Node): void {
      const { names, namespaces, services } = state;
      if (services === undefined) return;
      const call = asRecord(node);
      const callee = visibleBeCallee(context, call['callee'], names, namespaces);
      if (callee?.name !== 'unreachable') return;
      const finding = findingOf(context, services, call);
      if (finding === undefined) return;
      const { result } = finding;
      const options = services.program.getCompilerOptions();
      const rewrite = { context, services, options, names, call, result };
      report(context, node, finding, rewriteFixes(rewrite));
    },
  };
}

export const noUnreachableRethrowRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-unreachable-rethrow',
    meta: {
      type: 'problem',
      hasSuggestions: true,
      schema: [],
      docs: { description: 'Report unreachable used to rethrow a result that is not ok.' },
      messages: messagesOf('no-unreachable-rethrow'),
    },
    defaultOptions: [],
    createOnce: createVisitor,
  }),
);
