import type { SourceCode } from '@oxlint/plugins';
import { asNode, nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { depKey } from '../../kit/names.ts';
import { childOf } from '../../kit/node-guards.ts';
import { constHeadAt, factoryConstants, isStaticLayerMember } from './factory.ts';
import { declarationText } from './service-class.ts';
import type { ServiceClass } from './service-class.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

export interface ClassRewrite {
  readonly messageId: 'autoServiceInterface' | 'autoServiceFactory';
  readonly text: string;
}

function isUnrewritableClass(
  record: NodeRecord,
  service: ServiceClass,
  members: readonly NodeRecord[],
): boolean {
  const implemented = record['implements'];
  if (Array.isArray(implemented) && implemented.length > 0) return true;
  return service.kind === 'reference' && (service.defaultValue === undefined || members.length > 0);
}

export function classRewrite(
  sourceCode: SourceCode,
  record: NodeRecord,
  service: ServiceClass,
  name: string,
  bindings: Bindings,
): ClassRewrite | undefined {
  const members = nodesOf(childOf(record, 'body')?.['body']);
  const declaration =
    service.shape === undefined ? undefined : declarationText(sourceCode, record, service.shape);
  if (declaration === undefined || isUnrewritableClass(record, service, members)) return undefined;
  const head = constHeadAt(record);
  if (service.kind === 'reference' && service.defaultValue !== undefined) {
    const entry = `${head} ${depKey(name)}Default = { ${depKey(name)}: ${sourceCode.getText(asNode(service.defaultValue))} };`;
    return { messageId: 'autoServiceInterface', text: `${declaration}\n${entry}` };
  }
  if (members.length === 0) return { messageId: 'autoServiceInterface', text: declaration };
  const factories = members.every((member) => isStaticLayerMember(member, bindings))
    ? factoryConstants(sourceCode, name, members, bindings, head)
    : undefined;
  return factories === undefined
    ? undefined
    : { messageId: 'autoServiceFactory', text: `${declaration}\n${factories}` };
}
