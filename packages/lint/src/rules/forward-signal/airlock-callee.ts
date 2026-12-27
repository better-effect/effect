import type { Context } from '@oxlint/plugins';
import { asNode } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { importedCoreMemberOf, isAirlockConstant } from '../../kit/core-ops.ts';
import type { CoreNames } from '../../kit/core-ops.ts';
import { getTypedServices } from '../../kit/typed.ts';

export const AIRLOCK_TYPE_NAME = 'Airlock';

const isLocalAirlock = (context: Context, names: CoreNames, callee: NodeRecord): boolean => {
  return isAirlockConstant(
    context.sourceCode,
    callee,
    (factory) => importedCoreMemberOf(context.sourceCode, factory, names) === 'airlock',
  );
};

const hasAirlockType = (context: Context, callee: NodeRecord): boolean => {
  const services = getTypedServices(context);
  if (services === undefined) return false;
  const type = services.checker.getTypeAtLocation(services.toTsNode(asNode(callee)));
  return type.aliasSymbol?.getName() === AIRLOCK_TYPE_NAME;
};

export const isAirlockCallee = (context: Context, names: CoreNames, callee: NodeRecord): boolean =>
  callee['type'] === 'Identifier' &&
  (isLocalAirlock(context, names, callee) || hasAirlockType(context, callee));
