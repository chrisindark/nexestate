import { createConfiguredApp } from '../dist/app.factory.js';

let cachedFastifyApp = null;
let initPromise = null;

async function getHandler() {
  if (cachedFastifyApp) {
    return cachedFastifyApp;
  }
  if (!initPromise) {
    initPromise = createConfiguredApp()
      .then(async (app) => {
        await app.init();
        const fastifyApp = app.getHttpAdapter().getInstance();
        await fastifyApp.ready();
        cachedFastifyApp = fastifyApp;
        return cachedFastifyApp;
      })
      .catch((err) => {
        initPromise = null;
        throw err;
      });
  }
  return initPromise;
}

export default async function handler(req, res) {
  const fastifyApp = await getHandler();
  fastifyApp.server.emit('request', req, res);
}
