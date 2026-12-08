import { notImplemented } from '@better-effect/kernel';
import type { CreateOnceRule } from '@oxlint/plugins';

export const SHARED_GUARDS_MODULE = '@better-effect/kernel/guards';

export const CANONICAL_GUARDS_FILE = 'packages/kernel/src/guards.ts';

export const SHARED_GUARD_NAMES: readonly string[] = Object.freeze([
  'isRecord',
  'isObjectRecord',
  'isJsonObject',
  'isList',
  'isArray',
  'isFunction',
  'isCallable',
  'messageOf',
  'errorMessage',
  'codeOf',
  'errorCode',
  'propertyOf',
]);

export const noGuardCopy: CreateOnceRule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow local copies of the shared guards in @better-effect/kernel/guards',
    },
    schema: [],
    messages: {
      sharedName: `"{{name}}" copies a shared guard: import it from ${SHARED_GUARDS_MODULE}`,
      recordShape: `This function copies isRecord: import it from ${SHARED_GUARDS_MODULE}`,
      errorMessageShape: `This expression copies errorMessage: import it from ${SHARED_GUARDS_MODULE}`,
    },
  },
  createOnce: () => ({ Program: notImplemented }),
};
