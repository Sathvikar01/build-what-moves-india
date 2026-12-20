import { Pool, type PoolClient } from "pg";
import { NextResponse } from "next/server";
import { z } from "zod";

export class Problem extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
let pool: Pool | undefined;
export function database() {
  if (!process.env.DATABASE_URL)
    throw new Problem(503, "Service setup is incomplete. Please try again later.");
  return (pool ??= new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 4,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 10000,
  }));
}
export async function transaction<T>(fn: (db: PoolClient) => Promise<T>) {
  const db = await database().connect();
  try {
    await db.query("BEGIN");
    const value = await fn(db);
    await db.query("COMMIT");
    return value;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}
export function send(data: unknown, status = 200) {
  return NextResponse.json({ data }, { status, headers: { "Cache-Control": "private, no-store" } });
}
export async function endpoint(fn: () => Promise<Response>) {
  try {
    return await fn();
  } catch (e) {
    const issue =
      e instanceof Problem
        ? e
        : e instanceof z.ZodError || e instanceof SyntaxError
          ? new Problem(422, "Check the submitted fields and location.")
          : new Problem(503, "Service unavailable. Please try again.");
    if (issue.status === 503)
      console.error(
        "VMH service error",
        e instanceof Error ? e.name : "unknown",
        (e as { code?: string })?.code,
      );
    return NextResponse.json(
      { error: issue.message },
      { status: issue.status, headers: { "Cache-Control": "no-store" } },
    );
  }
}
export function sameOrigin(req: Request) {
  const protocol = process.env.VERCEL ? "https:" : new URL(req.url).protocol;
  const expected = process.env.APP_ORIGIN || protocol + "//" + req.headers.get("host");
  if (req.headers.get("origin") !== expected) throw new Problem(403, "Invalid request origin.");
}
export async function limit(bucket: string, max: number, seconds = 600) {
  const r = await database().query(
    `INSERT INTO vmh.limits(bucket,hits,expires) VALUES ($1,1,now()+$2*interval '1 second')
 ON CONFLICT (bucket) DO UPDATE SET hits=CASE WHEN vmh.limits.expires<now() THEN 1 ELSE vmh.limits.hits+1 END,
 expires=CASE WHEN vmh.limits.expires<now() THEN excluded.expires ELSE vmh.limits.expires END RETURNING hits`,
    [bucket, seconds],
  );
  if (r.rows[0].hits > max) throw new Problem(429, "Too many requests. Try again later.");
}
