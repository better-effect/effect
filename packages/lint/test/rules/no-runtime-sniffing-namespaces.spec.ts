import { noRuntimeSniffingRule } from '../../src/rules/no-runtime-sniffing.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import {
  MODULE_READ,
  TYPE_ONLY_IN_MODULE,
  TYPE_ONLY_NAMESPACES,
  dottedReportedCases,
  dottedSilentCases,
  selfReported,
  silentNamespaceCases,
} from '../support/no-runtime-sniffing.ts';

const moduleNamespaceInvalid: readonly InvalidCase[] = [
  ...TYPE_ONLY_NAMESPACES.map((declaration, index) =>
    selfReported(`${TYPE_ONLY_IN_MODULE} (${String(index + 1)})`, declaration, MODULE_READ, 22),
  ),
  selfReported(
    'in a module, a namespace of types with a private import alias leaves the real global',
    'declare namespace self { import Named = Other.Named; type Extra = Named }',
    MODULE_READ,
    22,
  ),
  ...dottedReportedCases('module'),
];

runRuleCases(
  'no-runtime-sniffing',
  noRuntimeSniffingRule,
  {
    valid: [...silentNamespaceCases(MODULE_READ), ...dottedSilentCases('module')],
    invalid: moduleNamespaceInvalid,
  },
  {
    hosts: ['eslint', 'oxlint'],
  },
);
