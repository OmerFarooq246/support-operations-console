import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

const globalDb = globalThis as typeof globalThis & { supportDb?: PrismaClient };

export function db() {
  if (!globalDb.supportDb) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL is required");
    globalDb.supportDb = new PrismaClient({
      adapter: new PrismaPg({ connectionString, max: 5, idleTimeoutMillis: 5000 }),
    });
  }
  return globalDb.supportDb;
}
