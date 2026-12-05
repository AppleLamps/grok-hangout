import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";

const globalForDb = globalThis as unknown as {
  hangoutPool?: pg.Pool;
  hangoutLocal?: Promise<PGlite>;
};

export async function sql<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  try {
    if (databaseUrl !== "") {
      globalForDb.hangoutPool ??= new pg.Pool({
        connectionString: databaseUrl,
        max: 5,
        idleTimeoutMillis: 10_000,
        connectionTimeoutMillis: 10_000,
      });
      return (await globalForDb.hangoutPool.query(text, params)).rows as T[];
    }
    globalForDb.hangoutLocal ??= startLocal().catch((error: unknown) => {
      globalForDb.hangoutLocal = undefined;
      throw error;
    });
    return (await (await globalForDb.hangoutLocal).query<T>(text, params)).rows;
  } catch (error) {
    if (databaseUrl === "" && error instanceof Error) console.error(error.message);
    else console.error("query failed");
    throw new Error("query failed");
  }
}

async function startLocal(): Promise<PGlite> {
  const db = new PGlite();
  const files = (await readdir("migrations").catch(() => []))
    .filter((file) => file.endsWith(".sql"))
    .sort();
  for (const file of files) {
    await db.exec(await readFile(`migrations/${file}`, "utf8"));
  }
  return db;
}
