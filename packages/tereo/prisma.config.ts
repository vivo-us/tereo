import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    url: process.env.DATABASE_URL!,
    // Where `migrate diff --from-migrations` (and `migrate dev`) replay the
    // migrations; unset, `migrate dev` falls back to a temporary database.
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL,
  },
});
