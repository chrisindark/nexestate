import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const apiDir = resolve(scriptDir, '..');
const outPath = resolve(apiDir, process.argv[2] ?? 'openapi.json');

process.env.SWAGGER_ENABLED = 'false';
process.env.THROTTLE_ENABLED = 'false';

const { createConfiguredApp } = await import('../dist/app.factory.js');
const { createSwaggerDocument } = await import('../dist/common/swagger.js');

const app = await createConfiguredApp();
try {
  await app.init();
  const document = createSwaggerDocument(app);
  writeFileSync(outPath, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
  console.log(
    `Generated OpenAPI spec (${Object.keys(document.paths).length} paths, ${Object.keys(document.components?.schemas ?? {}).length} schemas) -> ${outPath}`,
  );
} finally {
  await app.close();
}
