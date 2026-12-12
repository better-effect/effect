import type { Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { getTypedServices } from '../kit/typed.ts';
import { isTaggedDataUnion } from './no-tag-on-data/union.ts';
import { messagesOf } from '../catalogue.ts';

/** Reports a type alias that is a union of plain data objects discriminated by the failure tag (typed). */
export const noTagOnDataRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-tag-on-data',
    meta: {
      type: 'suggestion',
      schema: [],
      docs: { description: 'Keep the failure tag for failures; use kind for data unions.' },
      messages: messagesOf('no-tag-on-data'),
    },
    defaultOptions: [],
    createOnce: (context) => ({
      TSTypeAliasDeclaration(node: Node): void {
        const services = getTypedServices(context);
        if (services === undefined) return;
        const id = asRecord(node)['id'];
        if (!isRecord(id)) return;
        const at = services.toTsNode(asNode(id));
        if (!isTaggedDataUnion(services.checker, services.checker.getTypeAtLocation(at), at))
          return;
        context.report({ node: asNode(id), messageId: 'tagOnData' });
      },
    }),
  }),
);
