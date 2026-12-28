import { defineConfig } from '@rstest/core';
import library from '../../tools/rstest/library.json' with { type: 'json' };

export default defineConfig({ ...library, testEnvironment: 'node' });
