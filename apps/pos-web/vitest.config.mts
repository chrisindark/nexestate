import path from 'node:path';
import { defineConfig } from 'vitest/config';

const packageSrc = (name: string) =>
  path.resolve(import.meta.dirname, '../../packages', name, 'src/index.ts');

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
      '@nexestate/supabase/logger': path.resolve(
        import.meta.dirname,
        '../../packages/supabase/src/logger.ts',
      ),
      '@nexestate/supabase/server': path.resolve(
        import.meta.dirname,
        '../../packages/supabase/src/supabase-server.ts',
      ),
      '@nexestate/supabase': packageSrc('supabase'),
      '@nexestate/auth/session-proxy': path.resolve(
        import.meta.dirname,
        '../../packages/auth/src/session-proxy.ts',
      ),
      '@nexestate/auth': packageSrc('auth'),
      '@nexestate/types': packageSrc('types'),
      '@nexestate/api-client': packageSrc('api-client'),
      '@nexestate/pos-ui': packageSrc('pos-ui'),
      '@nexestate/ui': packageSrc('ui'),
    },
  },
});
