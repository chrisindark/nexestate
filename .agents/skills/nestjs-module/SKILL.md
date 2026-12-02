---
name: nestjs-module
description: SOP for creating or modifying NestJS v12 ESM feature modules, guards, database queries, and Vitest specs in apps/api.
---

# NestJS v12 ESM Feature Modules (`apps/api`)

`apps/api` is a TypeScript ESM modular monolith on NestJS v12 using `pg`, `helmet`, `@nestjs/throttler`, `oxlint`, and `vitest`.

## 1. Invariants & Conventions
- **ESM Imports**: All relative imports MUST end in `.js` (e.g., `import { AppConfigService } from '../config/configuration.js'`). Do not use `__dirname`; use `import.meta.dirname`.
- **Auth & Module Access**: Global `APP_GUARD`s (`ThrottlerGuard`, `SupabaseAuthGuard`, `ModuleAccessGuard`) run on every route unless marked `@Public()` or `@SkipThrottle()`. Annotate feature endpoints with module/scope decorators so `ModuleAccessGuard` enforces workspace permissions.
- **Database Access**: Inject `DatabaseService` (`apps/api/src/database/database.service.ts`) and run tenant queries inside its transaction-scoped RLS context (`set_config('app.current_organization_id', ..., true)`).
- **Exact Dependency Pinning**: Install packages with `--save-exact` (no `^` or `~`).
- **Validation**: `ValidationPipe` is configured with `whitelist: true` and `forbidNonWhitelisted: true`.

## 2. Verification
```bash
pnpm --filter api run lint
pnpm --filter api run test
pnpm --filter api run build
```
Vitest mocks use `vi.fn()`, not `jest.fn()`. Unit specs sit next to source files as `*.spec.ts`.
