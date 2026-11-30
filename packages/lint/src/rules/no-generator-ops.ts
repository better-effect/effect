import type { Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { coreMemberOf, coreNames, coreNamespaces } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { collectEffectBindings, resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { messagesOf } from '../catalogue.ts';

/** Members of the Effect module that build an effect from a generator function. */
export const EFFECT_GENERATOR_MEMBERS: ReadonlySet<string> = new Set(['gen', 'fn', 'fnUntraced']);

/** Reports generator op bodies and leftover Effect generator constructors. */
export const noGeneratorOpsRule: YagniRule = defineYagniRule({
  name: 'no-generator-ops',
  meta: {
    type: 'problem',
    schema: [],
    docs: { description: 'Report generator op bodies and leftover Effect generators.' },
    messages: messagesOf('no-generator-ops'),
  },
  defaultOptions: [],
  createOnce: (context) => {
    let names: CoreNames = new Map();
    let namespaces: ReadonlySet<string> = new Set();
    let bindings: ReadonlyMap<string, EffectBinding> = new Map();

    /** True for the factory call `op(...)` / `op<Spec>()` of the core `op`. */
    const isOpFactory = (factory: unknown): boolean =>
      isRecord(factory) &&
      factory['type'] === 'CallExpression' &&
      coreMemberOf(factory['callee'], names, namespaces) === 'op';

    const effectConstructor = (callee: NodeRecord): boolean => {
      const resolved = resolveEffectMember(asNode(callee), bindings);
      return (
        resolved !== undefined &&
        resolved.module === 'Effect' &&
        EFFECT_GENERATOR_MEMBERS.has(resolved.member)
      );
    };

    return {
      Program(program: Node): void {
        names = coreNames(program);
        namespaces = coreNamespaces(program);
        bindings = collectEffectBindings(program as Parameters<typeof collectEffectBindings>[0]);
      },
      CallExpression(node: Node): void {
        const call = asRecord(node);
        const callee = call['callee'];
        if (!isRecord(callee)) return;
        if (effectConstructor(callee)) {
          context.report({ node: asNode(callee), messageId: 'effectGen' });
          return;
        }
        const args = call['arguments'];
        const body: unknown = Array.isArray(args) ? args[0] : undefined;
        if (
          isOpFactory(callee) &&
          isRecord(body) &&
          body['type'] === 'FunctionExpression' &&
          body['generator'] === true
        ) {
          context.report({ node: asNode(body), messageId: 'generatorOp' });
        }
      },
    };
  },
});
