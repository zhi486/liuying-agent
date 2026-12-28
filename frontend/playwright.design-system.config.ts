import config from './playwright.config';
export default {
  ...config,
  webServer: undefined,
  use: { ...config.use, baseURL: process.env.DS_BASE_URL ?? 'http://127.0.0.1:4181' },
};
