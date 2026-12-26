import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  // HomeSync uses Neon for PostgreSQL and file storage. Sign-in is handled by the app itself.
  auth: false,
  // Bills and documents. Private: files open only through short-lived links the app creates.
  buckets: { "homesync-files": { access: "private" } },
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
