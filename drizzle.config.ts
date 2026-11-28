import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./src/lib/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url:
      process.env.DATABASE_URL ??
      "postgresql://linkkas:linkkas_dev_password@127.0.0.1:5432/linkkas",
  },
  strict: true,
  verbose: true,
});
