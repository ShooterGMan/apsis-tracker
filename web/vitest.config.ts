import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
export default defineConfig({
  resolve: { alias: [{ find: /^@\//, replacement: here("./") }, { find: "server-only", replacement: here("./test/empty.ts") }] },
  test: {
    testTimeout: 60_000,
    include: [process.env.INTEGRATION ? "test/*.integration.ts" : "test/*.test.ts"],
  },
});
