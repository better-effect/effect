import { eslintCompatPlugin } from '@oxlint/plugins';
import { exactMessageAssertion } from './exact-message-assertion.ts';
import { noConstantCopy } from './no-constant-copy.ts';
import { noFileWideDisable } from './no-file-wide-disable.ts';
import { noGuardCopy } from './no-guard-copy.ts';
import { noModuleState } from './no-module-state.ts';

export default eslintCompatPlugin({
  meta: { name: 'local' },
  rules: {
    'exact-message-assertion': exactMessageAssertion,
    'no-constant-copy': noConstantCopy,
    'no-file-wide-disable': noFileWideDisable,
    'no-guard-copy': noGuardCopy,
    'no-module-state': noModuleState,
  },
});
