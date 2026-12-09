import type { Context } from '@oxlint/plugins';
import { asNode, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { visibleVariable } from '../../kit/core-callee.ts';
import { coreExportOf } from '../../kit/core-ops.ts';
import type { CoreNames } from '../../kit/core-ops.ts';
import { scopeAt } from '../../kit/node-guards.ts';
import { getTypedServices } from '../../kit/typed.ts';

export const AIRLOCK_TYPE_NAME = 'Airlock';

const isAirlockDeclarator = (definition: unknown, names: CoreNames): boolean => {
  if (!isRecord(definition) || definition['type'] !== 'Variable') return false;
  const declarator = definition['node'];
  const declaration = definition['parent'];
  if (!isRecord(declarator) || !isRecord(declaration) || declaration['kind'] !== 'const') {
    return false;
  }
  const init = declarator['init'];
  return (
    isRecord(init) &&
    init['type'] === 'CallExpression' &&
    coreExportOf(init['callee'], names) === 'airlock'
  );
};

const isLocalAirlock = (context: Context, names: CoreNames, callee: NodeRecord): boolean => {
  const variable = visibleVariable(scopeAt(context.sourceCode, callee), String(callee['name']));
  return variable !== undefined && variable.defs.some((def) => isAirlockDeclarator(def, names));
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
