import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['tests/**/*.longrun.ts'], testTimeout: 1_200_000 } });
