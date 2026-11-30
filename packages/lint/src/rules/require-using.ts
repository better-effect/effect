import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Names of the functions whose call creates a resource (released with `await using`). */
export const RESOURCE_FACTORIES: readonly string[] = ['resource'];

/** Names of the methods that take a lease (released with `await using`). */
export const LEASE_METHODS: readonly string[] = ['lease'];

/** Names of the methods that take a permit (released with `using`). */
export const PERMIT_METHODS: readonly string[] = ['acquire'];

/**
 * Red stub (T-811 RED-SPEC): the rule module exists so its spec compiles and runs; it reports nothing until
 * the GREEN task writes the implementation. It is not registered in `index.ts` yet (GREEN registers it together
 * with its catalogue row, whose id `require-using` replaced `no-undisposed-handle`).
 */
export const requireUsingRule: YagniRule = defineYagniRule({
  name: 'require-using',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [],
    docs: { description: 'Require `using` / `await using` for resources, leases and permits.' },
    messages: {
      requireUsing:
        'A resource, lease or permit is bound with `const`, so it is never released. Fix: Use `await using x = ...` (resource, lease) or `using x = ...` (permit).',
    },
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
