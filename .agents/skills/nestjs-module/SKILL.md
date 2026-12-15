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
- **Validation**: Global `ValidationPipe` runs with `whitelist: true`, `transform: true`, and `forbidNonWhitelisted: true`.
  - **Bodies**: Bind `@Body()` to a `class-validator` / `class-transformer` `*.dto.ts` class (never hand-validate fields in controllers).
  - **Update DTOs**: Derive `Update*Dto` classes from `Create*Dto` using `PartialType` / `OmitType` / `PickType` from `@nestjs/swagger` instead of duplicating field declarations.
  - **Shared Enums**: Import canonical `const` tuples (e.g., `BUSINESS_TYPES`, `RENT_PAYMENT_METHODS`) from `apps/api/src/common/types.ts` for `@IsIn(...)` decorators rather than repeating literal string arrays.
  - **Path Params**: Bind `@Param()` to a param DTO from `apps/api/src/common/dto/params.dto.ts` (e.g., `IdParamDto`, `BusinessIdParamDto`, or a multi-param subclass). Do **not** use `ParseUUIDPipe` because Nexestate entity IDs use prefixed slugs (`prop-...`, `biz-...`, `lse-...`, etc.) as well as UUIDs.
  - **Query Strings**: Bind `@Query()` to a `*-query.dto.ts` class (extend `PaginationQueryDto` and use `TrimOptionalString`, `ToOptionalNumber`, and `ToOptionalBoolean` from `apps/api/src/common/dto/query.dto.ts`). Do **not** use raw `@Query('page')` + `Number.parseInt(...)` or `=== 'true'` checks in controllers.
- **Pagination & OpenAPI**:
  - **Service Pagination**: Use `executePaginatedQuery` (`apps/api/src/common/pagination.util.ts`) for count + page SQL queries instead of repeating page/limit clamping.
  - **OpenAPI Client Types**: After changing controller routes or DTOs, run `pnpm run generate:openapi` to refresh `packages/api-client/src/openapi.d.ts` (powered by the `@nestjs/swagger` CLI plugin in `apps/api/nest-cli.json`).

## 2. Verification
```bash
pnpm --filter api run lint
pnpm --filter api run test
pnpm --filter api run build
```
Vitest mocks use `vi.fn()`, not `jest.fn()`. Unit specs sit next to source files as `*.spec.ts`.
