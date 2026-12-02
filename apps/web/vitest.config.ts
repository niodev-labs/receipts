import { fileURLToPath } from "node:url";
import { defineProject } from "vitest/config";

const source = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

// Mirrors the tsconfig paths, so tests run the workspace packages from source.
export default defineProject({
  resolve: {
    alias: {
      "@receipts/verifier": source("../../packages/verifier/src/index.ts"),
      "@receipts/sdk": source("../../packages/sdk/src/index.ts"),
      "@/": source("./src/"),
    },
  },
});
