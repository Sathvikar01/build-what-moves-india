import pg from "pg";
import { readFile } from "node:fs/promises";
const [command, id, role] = process.argv.slice(2);
if (!process.env.DATABASE_URL) throw Error("Set DATABASE_URL first.");
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  if (command === "migrate")
    await db.query(await readFile(new URL("../db/001.sql", import.meta.url), "utf8"));
  else if (command === "accounts")
    console.table(
      (await db.query("select id,username,role,enabled from vmh.accounts order by created_at desc limit 100"))
        .rows,
    );
  else if (command === "role" && id && ["citizen", "bbmp", "collector", "disable"].includes(role)) {
    await db.query("BEGIN");
    const r = await db.query(
      "UPDATE vmh.accounts SET role=CASE WHEN $2='disable' THEN role ELSE $2 END,enabled=($2<>'disable') WHERE id=$1 RETURNING username,role,enabled",
      [id, role],
    );
    if (!r.rowCount) throw Error("Unknown account");
    await db.query("DELETE FROM vmh.sessions WHERE account=$1", [id]);
    await db.query("COMMIT");
    console.table(r.rows);
  } else if (command === "cleanup") {
    await db.query("DELETE FROM vmh.sessions WHERE expires<now()");
    await db.query("DELETE FROM vmh.limits WHERE expires<now()");
    await db.query("DELETE FROM vmh.assets WHERE job_id IS NULL AND created_at<now()-interval '24 hours'");
  } else throw Error("Use migrate, accounts, role UUID citizen|collector|bbmp|disable, or cleanup.");
} finally {
  await db.end();
}
