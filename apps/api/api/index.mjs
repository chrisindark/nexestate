import { createConfiguredApp } from '../dist/app.factory.js';

let cachedExpressApp = null;
let initPromise = null;

async function getHandler() {
  if (cachedExpressApp) {
    return cachedExpressApp;
  }
  if (!initPromise) {
    initPromise = createConfiguredApp()
      .then(async (app) => {
        await app.init();
        cachedExpressApp = app.getHttpAdapter().getInstance();
        return cachedExpressApp;
      })
      .catch((err) => {
        initPromise = null;
        throw err;
      });
  }
  return initPromise;
}

export default async function handler(req, res) {
  const expressApp = await getHandler();
  return expressApp(req, res);
}
