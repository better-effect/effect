import { asNode, rangeOf } from '../../kit/ast.ts';
import { subpathFateOf } from '../../mapping/subpath-fates.ts';
import { fateText, importedName, specifiersOf } from './support.ts';
import type { Finding } from './support.ts';
import type { NodeRecord } from '../../kit/ast.ts';

const AREA_SOURCE = Object.freeze(
  /^(effect\/(?:unstable\/)?(?:crypto|encoding|jose|net|protobuf|socket)|@effect\/platform-[^/]+)(\/.*)?$/,
);

export function isAreaSource(source: string): boolean {
  return AREA_SOURCE.test(source);
}

function finding(node: NodeRecord, module: string): Finding {
  return {
    node: asNode(node),
    position: rangeOf(node)[0],
    messageId: 'fallbackModule',
    data: { module, fate: fateText(subpathFateOf(module)) },
  };
}

export function areaFindings(statement: NodeRecord, source: string): readonly Finding[] {
  if (AREA_SOURCE.exec(source)?.[2] !== undefined) return [finding(statement, source)];
  const specifiers = specifiersOf(statement);
  if (specifiers.length === 0) return [finding(statement, source)];
  return specifiers.map((specifier) => {
    const module =
      specifier['type'] === 'ImportSpecifier' ? `${source}/${importedName(specifier)}` : source;
    return finding(specifier, module);
  });
}
