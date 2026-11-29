import { createConfiguredApp } from './app.factory.js';

async function bootstrap() {
  const app = await createConfiguredApp();
  const port = process.env.PORT ?? 4000;
  await app.listen(port, '0.0.0.0');
  console.log(`Nexestate API is running on: http://0.0.0.0:${port}/api/v1`);
}

await bootstrap();
