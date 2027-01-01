import { it } from '@rstest/core';
import { expectEqual } from '../../../kernel/test/support/expect-type.ts';
import type { ToolFailure, ToolInput, ToolMain } from '../src/index.ts';

it('[TMI-01][regression] ToolInput is exactly the dependency parameter of ToolMain', () => {
  expectEqual<ToolInput, Parameters<ToolMain<ToolFailure>>[0]>();
});
