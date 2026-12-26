import { eslintCompatPlugin } from '@oxlint/plugins';
import { exactMessageAssertion } from './exact-message-assertion.ts';
import { noFileWideDisable } from './no-file-wide-disable.ts';
import { noGuardCopy } from './no-guard-copy.ts';
import { noModuleState } from './no-module-state.ts';
import { noPassThroughModule } from './no-pass-through-module.ts';

export default eslintCompatPlugin({
  meta: { name: 'local' },
  rules: {
    'exact-message-assertion': exactMessageAssertion,
    'no-file-wide-disable': noFileWideDisable,
    'no-guard-copy': noGuardCopy,
    'no-module-state': noModuleState,
    'no-pass-through-module': noPassThroughModule,
  },
});
