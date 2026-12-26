import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  // HomeSync uses Neon for PostgreSQL only. Sign-in is handled by the app itself.
  auth: false,
  // Live addresses go here, never into .env, so local commands cannot reach the real household data.
  envFiles: [".local/neon.env"],
  // Branch policy: per-branch tuning
  branch: (branch) => {
    if (branch.isDefault) {
      // Default branch: no overrides, uses project defaults
      return {};
    }
    if (!branch.exists) {
      // New non-default branches: auto-expire
      // Run `neon checkout <name>` to create a new branch with these settings
      return { ttl: "7d" };
    }
    // Existing branch: no changes
    return {};
  },
});
