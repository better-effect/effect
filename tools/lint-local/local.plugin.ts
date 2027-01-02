import { eslintCompatPlugin } from '@oxlint/plugins';
import { exactMessageAssertion } from './exact-message-assertion.ts';
import { noConstantCopy } from './no-constant-copy.ts';
import { noConstantRestatement } from './no-constant-restatement.ts';
import { noFileWideDisable } from './no-file-wide-disable.ts';
import { noGuardCopy } from './no-guard-copy.ts';
import { noLiteralExpect } from './no-literal-expect.ts';
import { noLoopOnlyExpect } from './no-loop-only-expect.ts';
import { noModuleState } from './no-module-state.ts';
import { noOverloadCallbackCopy } from './no-overload-callback-copy.ts';
import { noPassThroughModule } from './no-pass-through-module.ts';
import { noRawGitEnv } from './no-raw-git-env.ts';
import { noReflectGet } from './no-reflect-get.ts';
import { noSharedCopy } from './no-shared-copy.ts';

export default eslintCompatPlugin({
  meta: { name: 'local' },
  rules: {
    'exact-message-assertion': exactMessageAssertion,
    'no-constant-copy': noConstantCopy,
    'no-constant-restatement': noConstantRestatement,
    'no-file-wide-disable': noFileWideDisable,
    'no-guard-copy': noGuardCopy,
    'no-literal-expect': noLiteralExpect,
    'no-loop-only-expect': noLoopOnlyExpect,
    'no-module-state': noModuleState,
    'no-overload-callback-copy': noOverloadCallbackCopy,
    'no-pass-through-module': noPassThroughModule,
    'no-raw-git-env': noRawGitEnv,
    'no-reflect-get': noReflectGet,
    'no-shared-copy': noSharedCopy,
  },
});
