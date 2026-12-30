import { defineConfig } from '@rstest/core';
import { toolTestConfig } from '@better-effect/tools-test-support/rstest';

export default defineConfig(toolTestConfig(60_000));
