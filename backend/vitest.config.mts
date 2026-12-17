/*
import { defineWorkersConfig } from '@cloudflare/vitest-plugin/config';

export default defineWorkersConfig({
  test: {
    globals: true,
    poolOptions: {
      workers: {
        wrangler: { configPath: './wrangler.toml' },
      },
    },
    // globalSetup: './test/globalSetup.ts',
    coverage: {
      provider: 'istanbul',
    },
  },
});
*/

import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: {
        configPath: './wrangler.toml',
      },
    }),
  ],
  test: {
    globals: true,
    coverage: {
      provider: 'istanbul',
    },
  },
});
