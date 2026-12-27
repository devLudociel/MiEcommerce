import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  use: {
    baseURL: 'http://127.0.0.1:4691',
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  webServer: {
    command: 'node node_modules/astro/astro.js dev --host 127.0.0.1 --port 4691',
    url: 'http://127.0.0.1:4691',
    // Ejecutar las pruebas con un proyecto ficticio y sin credenciales del taller.
    reuseExistingServer: false,
    env: {
      PUBLIC_FIREBASE_API_KEY: 'AIzaSyDUMMYTESTKEY00000000000000000000',
      PUBLIC_FIREBASE_AUTH_DOMAIN: 'demo-test.firebaseapp.com',
      PUBLIC_FIREBASE_PROJECT_ID: 'demo-test',
      PUBLIC_FIREBASE_STORAGE_BUCKET: 'demo-test.appspot.com',
      PUBLIC_FIREBASE_MESSAGING_SENDER_ID: '1234567890',
      PUBLIC_FIREBASE_APP_ID: '1:1234567890:web:demo-test',
      FIREBASE_SERVICE_ACCOUNT: '',
      FIREBASE_CLIENT_EMAIL: '',
    },
    timeout: 60_000,
  },
});
