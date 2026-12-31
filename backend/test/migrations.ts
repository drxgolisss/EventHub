import { readFile, readdir } from "node:fs/promises";
import { unstable_splitSqlQuery } from "wrangler";

export async function applyMigrations(db: D1Database): Promise<void> {
  const directory = new URL("../migrations/", import.meta.url);
  for (const name of (await readdir(directory)).filter(name => name.endsWith(".sql")).sort()) {
    const sql = await readFile(new URL(name, directory), "utf8");
    // Use the pinned CLI parser so tests catch trigger syntax that migrations reject.
    const statements = unstable_splitSqlQuery(sql);
    await db.batch(statements.map(statement => db.prepare(statement)));
  }
}
