# OpenAPI Export (Coalition Glue)

`apps/api` exports a deterministic OpenAPI 3.0.0 contract for downstream
consumers, primarily chain-mcp's coalition tools (`CM-4`).

## Artifact and commands

| Item | Location |
| --- | --- |
| Static OpenAPI artifact | `apps/api/openapi.json` (committed) |
| Generated TypeScript client types | `packages/api-client/src/openapi.d.ts` (committed) |
| Generator | `apps/api/scripts/generate-openapi.mjs` |
| Drift check | `scripts/check-openapi.mjs` (`pnpm check:openapi`) |

```bash
# Regenerate the artifact + client types after an API/DTO change
pnpm generate:openapi

# Verify the committed files still match generated output
pnpm check:openapi
```

`pnpm generate:openapi` builds `apps/api`, runs the generator (pinned to
`API_PREFIX=api`), writes `apps/api/openapi.json`, and refreshes
`packages/api-client/src/openapi.d.ts`. CI runs `pnpm check:openapi` in the
`api` job and fails if the committed artifact or client types are stale.

## Clean-contract invariants

The documented Nest controllers/DTOs remain the source of truth; the exporter
normalizes the raw `@nestjs/swagger` document before writing it:

- **Scope:** only paths under `/api/v1/*` are exported (261 paths as of
  2026-12-24). The bare `/api/v1` root route and `/api/docs` Swagger UI routes
  are excluded. Every operation has a real `/api/v1/...` path.
- **Deterministic operation IDs:** `deterministicOperationId()` in
  `apps/api/src/common/swagger.ts` produces stable
  `<Controller>_<method>_v1` IDs with identifier-safe characters; the generator
  fails on missing or duplicate IDs. Existing coalition tool names are
  preserved (for example `LeasesController_findAll_v1`).
- **Canonical server:** exactly one server entry,
  `https://nexestate-eta.vercel.app` ("Nexestate production API"), so the
  artifact has a valid `servers` array for chain-mcp and a stable production
  destination.
- **Response descriptions:** every response gets a non-empty description
  (`HTTP <status> response` when the controller did not provide one), because
  chain-mcp strict validation rejects empty descriptions with
  `RESPONSE_INVALID`.
- **Security metadata:** bearer, organization-id and two-factor-grant security
  schemes are declared; transport-managed auth headers remain injected by the
  gateway/curated contract rather than model tool arguments.
- **Determinism:** regenerating from the same tree produces a byte-identical
  `apps/api/openapi.json` (verified 2026-12-24; 261 paths, 335 operations, 169
  schemas). Path/order changes still show up as a normal reviewed diff.

The `/api/docs` Swagger UI and `/api/docs-json` endpoints remain available at
runtime when `SWAGGER_ENABLED=true`.

## Chain-mcp consumption (`CM-4`)

Point chain-mcp directly at the committed artifact, for example:

```bash
# From the chain-mcp repository after pnpm build
node packages/cli/dist/bin.js validate \
  --spec /Users/christopherpaul/projects/nexestate/apps/api/openapi.json
```

Expected result (2026-12-24): `Validation passed`, `Tools: 335`, no
`DOCUMENT_INVALID` or `RESPONSE_INVALID` diagnostics. The existing curated
`examples/coalition/contracts/nexestate.openapi.json` tool references resolve
against this exported spec, and its destination allowlist should use the
exported production host `nexestate-eta.vercel.app` when deploying the
`bundle:nexestate-ops` selection.

If chain-mcp keeps a curated subset contract (transport auth headers removed,
selected operations only), derive it from this artifact rather than hand-editing
paths/operation IDs so tool names stay aligned.

## Adding or changing endpoints

1. Update the Nest controller and DTO.
2. Run `pnpm generate:openapi`.
3. Review the diff in `apps/api/openapi.json` and
   `packages/api-client/src/openapi.d.ts` (new endpoints, changed schemas,
   operation IDs).
4. Commit both generated files with the controller change; CI enforces
   `pnpm check:openapi`.
