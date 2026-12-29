import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const apiDir = resolve(scriptDir, '..');
const outPath = resolve(apiDir, process.argv[2] ?? 'openapi.json');

process.env.SWAGGER_ENABLED = 'false';
process.env.THROTTLE_ENABLED = 'false';
// Pin the prefix so developer .env files cannot change the exported contract.
process.env.API_PREFIX = 'api';

const { createConfiguredApp } = await import('../dist/app.factory.js');
const { createSwaggerDocument } = await import('../dist/common/swagger.js');

const app = await createConfiguredApp();
try {
  await app.init();
  const document = createSwaggerDocument(app);
  const operationIds = Object.values(document.paths).flatMap((pathItem) =>
    Object.entries(pathItem)
      .filter(([method]) =>
        ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'].includes(method),
      )
      .map(([, operation]) => operation.operationId),
  );
  const missingOperationId = operationIds.filter(
    (operationId) => typeof operationId !== 'string' || operationId.length === 0,
  );
  const duplicateOperationIds = operationIds.filter(
    (operationId, index) => operationIds.indexOf(operationId) !== index,
  );
  if (missingOperationId.length > 0 || duplicateOperationIds.length > 0) {
    throw new Error(
      `OpenAPI operation IDs are not deterministic/unique: missing=${missingOperationId.length}, duplicate=${[...new Set(duplicateOperationIds)].join(',')}`,
    );
  }
  writeFileSync(outPath, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
  console.log(
    `Generated OpenAPI spec (${Object.keys(document.paths).length} paths, ${operationIds.length} operations, ${Object.keys(document.components?.schemas ?? {}).length} schemas) -> ${outPath}`,
  );
} finally {
  await app.close();
}
