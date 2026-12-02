import type { NextConfig } from "next";

const config: NextConfig = {
  // The verifier and sdk are consumed as TypeScript source from the
  // workspace, so the profile always runs the same code as the CLI.
  transpilePackages: ["@receipts/verifier", "@receipts/sdk"],
  // `next dev` otherwise writes an AGENTS.md into the app on every start.
  agentRules: false,
};

export default config;
