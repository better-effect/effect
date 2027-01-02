import { descendantNodes, isRecord, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

const OPEN_ARGUMENTS: ReadonlySet<string> = new Set([
  'TSFunctionType',
  'TSConstructorType',
  'TSConditionalType',
]);

function endsInInferConstraint(argument: NodeRecord): boolean {
  const [, end] = rangeOf(argument);
  return [argument, ...descendantNodes(argument)].some((node) => {
    const parameter = node['type'] === 'TSInferType' ? node['typeParameter'] : undefined;
    return isRecord(parameter) && isRecord(parameter['constraint']) && rangeOf(node)[1] === end;
  });
}

export function isOpenArgument(argument: NodeRecord): boolean {
  return OPEN_ARGUMENTS.has(String(argument['type'])) || endsInInferConstraint(argument);
}
