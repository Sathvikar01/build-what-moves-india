import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { z } from "zod";
import { database, limit, Problem, sameOrigin, send } from "./db";
import type { Role, Account } from "../domain/operations";

const cookie = "vmh_session";
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export async function account(roles?: Role[]): Promise<Account> {
  const raw = (await cookies()).get(cookie)?.value;
  if (!raw) throw new Problem(401, "Sign in to continue.");
  const { rows } = await database().query<Account>(
    `SELECT a.id, a.username as name,a.role FROM vmh.accounts a JOIN vmh.sessions s ON s.account=a.id
 WHERE s.digest=$1 AND s.expires>now() AND a.enabled`,
    [digest(raw)],
  );
  if (!rows[0]) throw new Problem(401, "Your session has expired.");
  if (roles && !roles.includes(rows[0].role))
    throw new Problem(403, "This account cannot perform that action.");
  return rows[0];
}

const derive = (password: string, salt: string) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );
const credentials = z
  .object({
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9_.-]{3,40}$/),
    password: z.string().min(12).max(128),
  })
  .strict();
export async function signIn(req: Request, register: boolean) {
  sameOrigin(req);
  const { username, password } = credentials.parse(await req.json());
  const ip = process.env.VERCEL ? req.headers.get("x-real-ip") : "local";
  await limit("auth:" + digest(ip ?? "anonymous"), 40);
  await limit("user:" + digest(username), 10);
  const db = database();
  let user: Account;
  if (register) {
    const salt = randomBytes(16).toString("hex");
    const hash = await derive(password, salt);
    const r = await db.query<Account>(
      "INSERT INTO vmh.accounts(username,password_hash) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id, username AS name,role",
      [username, salt + ":" + hash.toString("hex")],
    );
    if (!r.rowCount) throw new Problem(409, "Choose a different username.");
    user = r.rows[0];
  } else {
    const { rows } = await db.query("SELECT * FROM vmh.accounts WHERE username=$1 AND enabled", [username]);
    const [salt, stored] = (rows[0]?.password_hash ?? "missing:").split(":");
    const key = await derive(password, salt);
    if (!stored || !timingSafeEqual(Buffer.from(stored, "hex"), key))
      throw new Problem(401, "Incorrect username or password.");
    user = { id: rows[0].id, name: username, role: rows[0].role };
  }
  const token = randomBytes(32).toString("hex");
  const prev = (await cookies()).get(cookie)?.value;
  if (prev) await db.query("DELETE FROM vmh.sessions WHERE digest=$1", [digest(prev)]);
  await db.query("INSERT INTO vmh.sessions(digest,account,expires) VALUES($1,$2,now()+interval '12 hours')", [
    digest(token),
    user.id,
  ]);
  const res = send(user);
  res.cookies.set(cookie, token, {
    path: "/",
    maxAge: 43200,
    sameSite: "lax",
    httpOnly: true,
    secure:
      !!process.env.VERCEL ||
      new URL(req.url).protocol === "https:" ||
      !!process.env.APP_ORIGIN?.startsWith("https:"),
  });
  return res;
}
export async function signOut(req: Request) {
  sameOrigin(req);
  const value = (await cookies()).get(cookie)?.value;
  if (value) await database().query("DELETE FROM vmh.sessions WHERE digest=$1", [digest(value)]);
  const res = send(true);
  res.cookies.delete(cookie);
  return res;
}
