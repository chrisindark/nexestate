import path from 'node:path';
import { defineConfig } from 'vitest/config';

const packageSrc = (name: string) =>
  path.resolve(import.meta.dirname, '../../packages', name, 'src/index.ts');

export default defineConfig({
  test: {
    exclude: ['e2e/**', 'node_modules/**', '.next/**', 'dist/**'],
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
      '@nexestate/types': packageSrc('types'),
      '@nexestate/supabase': packageSrc('supabase'),
      '@nexestate/supabase/logger': path.resolve(
        import.meta.dirname,
        '../../packages/supabase/src/logger.ts',
      ),
      '@nexestate/supabase/server': path.resolve(
        import.meta.dirname,
        '../../packages/supabase/src/supabase-server.ts',
      ),
      '@nexestate/api-client': packageSrc('api-client'),
      '@nexestate/auth': packageSrc('auth'),
      '@nexestate/auth/session-proxy': path.resolve(
        import.meta.dirname,
        '../../packages/auth/src/session-proxy.ts',
      ),
      '@nexestate/pos-ui': packageSrc('pos-ui'),
      '@nexestate/ui': packageSrc('ui'),
    },
  },
});
