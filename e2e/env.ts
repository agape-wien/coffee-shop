// Where the suite runs. The defaults are the disposable stack in docker-compose.test.yaml;
// global-setup.ts refuses anything that is not such an instance.
export const BASE_URL = process.env["E2E_BASE_URL"] ?? "http://127.0.0.1:3101"
export const DATABASE_URL = process.env["E2E_DATABASE_URL"] ?? "postgresql://coffee:coffee@127.0.0.1:5433/coffee_e2e"
// Throwaway password of the test stack, not a real one.
export const ADMIN_PASSWORD = process.env["E2E_ADMIN_PASSWORD"] ?? "e2e-admin-password"
