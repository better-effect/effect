import type { Node, Scope, Variable } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { coreNames, opBodyAt } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { isCollectionInit, writtenIdentifiers } from './no-shared-op-state/targets.ts';
import { isTestFile } from '../kit/test-file.ts';
import { messagesOf } from '../catalogue.ts';

/** Collection methods that count as a write to the binding they are called on. */
export const DEFAULT_MUTATING_METHODS: readonly string[] = [
  'set',
  'add',
  'delete',
  'clear',
  'push',
  'pop',
  'shift',
  'unshift',
  'splice',
];

/** Options of `no-shared-op-state`. */
export interface NoSharedOpStateOptions {
  /** Method names that mutate a collection; a given list replaces the default. */
  readonly mutatingMethods: readonly string[];
}

/** Default options. */
export const DEFAULT_NO_SHARED_OP_STATE_OPTIONS: NoSharedOpStateOptions = {
  mutatingMethods: DEFAULT_MUTATING_METHODS,
};

/** Reports a write from an op body to state that outlives one run; test files (fakes that record calls) are not judged. */
export const noSharedOpStateRule: YagniRule = defineYagniRule({
  name: 'no-shared-op-state',
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: {
          mutatingMethods: { type: 'array', items: { type: 'string', minLength: 1 } },
        },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report writes from an op body to module-level or captured state.' },
    messages: messagesOf('no-shared-op-state'),
  },
  defaultOptions: [DEFAULT_NO_SHARED_OP_STATE_OPTIONS],
  createOnce: (context) => {
    let names: CoreNames = new Map();
    let mutating: ReadonlySet<string> = new Set(DEFAULT_MUTATING_METHODS);
    let exempt = false;

    const variableNamed = (scope: Scope, name: string): Variable | undefined => {
      let current: Scope | null = scope;
      while (current !== null) {
        const found = current.set.get(name);
        if (found !== undefined) return found;
        current = current.upper;
      }
      return undefined;
    };

    /** The variable `identifier` names when it is declared outside `body`. */
    const outerVariable = (
      node: Node,
      identifier: NodeRecord,
      body: NodeRecord,
    ): Variable | undefined => {
      const variable = variableNamed(
        context.sourceCode.getScope(
          node as unknown as Parameters<typeof context.sourceCode.getScope>[0],
        ),
        String(identifier['name']),
      );
      if (variable === undefined || variable.defs.length === 0) return undefined;
      const [bodyStart, bodyEnd] = rangeOf(body);
      const [start, end] = rangeOf(asRecord(variable.scope.block));
      return start >= bodyStart && end <= bodyEnd ? undefined : variable;
    };

    const isCollectionBinding = (variable: Variable): boolean => {
      const definition = variable.defs[0];
      const declarator: unknown = definition?.node;
      return (
        isRecord(declarator) &&
        declarator['type'] === 'VariableDeclarator' &&
        isCollectionInit(declarator['init'])
      );
    };

    const checkWrite = (node: Node, target: unknown): void => {
      if (exempt) return;
      const body = opBodyAt(asRecord(node), names);
      if (body === undefined) return;
      const writes = writtenIdentifiers(target);
      if (writes.some((identifier) => outerVariable(node, identifier, body) !== undefined)) {
        context.report({ node, messageId: 'sharedOpState' });
      }
    };

    /** The identifier a mutating-method call `object.method(...)` is made on, or undefined. */
    const mutatedObject = (call: NodeRecord): NodeRecord | undefined => {
      const callee = call['callee'];
      if (!isRecord(callee) || callee['type'] !== 'MemberExpression') return undefined;
      if (callee['computed'] === true) return undefined;
      const object = callee['object'];
      const property = callee['property'];
      if (!isRecord(object) || object['type'] !== 'Identifier') return undefined;
      if (!isRecord(property) || !mutating.has(String(property['name']))) return undefined;
      return object;
    };

    return {
      before(): void {
        const [options] = readOptions<readonly [NoSharedOpStateOptions]>(context, [
          DEFAULT_NO_SHARED_OP_STATE_OPTIONS,
        ]);
        mutating = new Set(options.mutatingMethods);
        exempt = isTestFile(context.filename);
      },
      Program(program: Node): void {
        names = coreNames(program);
      },
      AssignmentExpression(node: Node): void {
        checkWrite(node, asRecord(node)['left']);
      },
      UpdateExpression(node: Node): void {
        checkWrite(node, asRecord(node)['argument']);
      },
      CallExpression(node: Node): void {
        const call = asRecord(node);
        if (exempt) return;
        const object = mutatedObject(call);
        if (object === undefined) return;
        const body = opBodyAt(call, names);
        if (body === undefined) return;
        const variable = outerVariable(node, object, body);
        if (variable !== undefined && isCollectionBinding(variable)) {
          context.report({ node: asNode(call), messageId: 'sharedOpState' });
        }
      },
    };
  },
});
