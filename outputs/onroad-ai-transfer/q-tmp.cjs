require("dotenv").config({ path: ".env" });
const { Client } = require("pg");
(async () => {
  const url = process.env.DATABASE_URL;
  const u = new URL(url); u.searchParams.delete("sslmode"); const c = new Client({ connectionString: u.toString(), ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 8000 });
  try {
    await c.connect();
    const r = await c.query(`select to_regclass('onroad_auth."RateLimit"') as rl, to_regclass('public."User"') as users, (select count(*) from public."User")::int as n`);
    console.log(JSON.stringify(r.rows[0]));
  } catch (e) { console.log("ERR", e.code || "", e.message.replace(/postgres(ql)?:\/\/[^\s]+/g, "[url]")); }
  finally { await c.end().catch(() => {}); }
})();
