import { eslintCompatPlugin } from '@oxlint/plugins';
import { exactMessageAssertion } from './exact-message-assertion.ts';
import { noConstantRestatement } from './no-constant-restatement.ts';
import { noFileWideDisable } from './no-file-wide-disable.ts';
import { noGuardCopy } from './no-guard-copy.ts';
import { noModuleState } from './no-module-state.ts';
import { noOwnScopeWalk } from './no-own-scope-walk.ts';
import { noReflectGet } from './no-reflect-get.ts';

export default eslintCompatPlugin({
  meta: { name: 'local' },
  rules: {
    'exact-message-assertion': exactMessageAssertion,
    'no-constant-restatement': noConstantRestatement,
    'no-file-wide-disable': noFileWideDisable,
    'no-guard-copy': noGuardCopy,
    'no-module-state': noModuleState,
    'no-own-scope-walk': noOwnScopeWalk,
    'no-reflect-get': noReflectGet,
  },
});
