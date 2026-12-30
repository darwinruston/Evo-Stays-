// Sets up the two restricted database logins the app runs as, so a brand new
// database (or one restored from a dump) works with nothing typed by hand.
// Run by docker-entrypoint.sh: "before" the migrations and "after" them. Every
// statement is safe to repeat on each start.
//
//   evo_app   what the running app uses. Row-Level Security applies to it,
//             which is what keeps one company's data away from another's.
//   evo_auth  sign-in only: may read the User table and nothing else.
//
// Plain JavaScript because it runs in the production image, which has no
// TypeScript runner.

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { PrismaClient } = require("@prisma/client");

const stage = process.argv[2];

function loginFrom(name, expectedUser) {
  const url = new URL(process.env[name]);
  const user = decodeURIComponent(url.username);
  const password = decodeURIComponent(url.password);
  // The migrations grant to these exact names, so no others will work.
  if (user !== expectedUser) throw new Error(`${name} must sign in as ${expectedUser}`);
  if (!password || password === "CHANGE_ME_IN_PRODUCTION") throw new Error(`${name} needs a real password`);
  return { user, password };
}

const literal = (value) => `'${value.replaceAll("'", "''")}'`;
const identifier = (value) => `"${value.replaceAll('"', '""')}"`;

async function main() {
  if (stage !== "before" && stage !== "after") throw new Error('Say "before" or "after"');
  const app = loginFrom("DATABASE_URL", "evo_app");
  const auth = loginFrom("AUTH_DATABASE_URL", "evo_auth");
  const db = new PrismaClient({ datasourceUrl: process.env.MIGRATE_DATABASE_URL });
  const run = (sql) => db.$executeRawUnsafe(sql);

  const roleRow = async (name) =>
    (await db.$queryRawUnsafe(`SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = ${literal(name)}`))[0];

  const ensureRole = async ({ user, password }) => {
    const existing = await roleRow(user);
    // A login that can skip Row-Level Security would show every company
    // everything, without any error to give it away.
    if (existing && (existing.rolsuper || existing.rolbypassrls)) {
      throw new Error(`${user} must not be a superuser or have BYPASSRLS`);
    }
    await run(`${existing ? "ALTER" : "CREATE"} ROLE ${user} LOGIN PASSWORD ${literal(password)}`);
    await run(`GRANT USAGE ON SCHEMA public TO ${user}`);
  };

  try {
    const [{ owner }] = await db.$queryRawUnsafe(`SELECT current_user::text AS owner`);

    if (stage === "before") {
      await ensureRole(app);
      // Tables that later migrations create are usable by the app at once.
      await run(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO evo_app`);
    } else {
      // evo_auth is created by a migration, so only "after" may create it.
      // It can still be missing here, when the database came from a restore.
      await ensureRole(auth);
      await ensureRole(app);
      await run(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO evo_app`);
      await run(`REVOKE ALL ON "_prisma_migrations" FROM evo_app`);
      await run(`GRANT SELECT ON "User" TO evo_auth`);
      const lookup = await db.$queryRawUnsafe(
        `SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'User' AND policyname = 'auth_lookup'`,
      );
      if (lookup.length === 0) await run(`CREATE POLICY auth_lookup ON "User" FOR SELECT TO evo_auth USING (true)`);
    }

    // Row-Level Security is forced, so it covers the table owner too. On a
    // managed host the owner is not a superuser, and a migration that updates
    // existing rows would then change none of them and still report success.
    const uncovered = await db.$queryRawUnsafe(
      `SELECT c.relname::text AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relrowsecurity
         AND NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid AND p.polname = 'migration_owner')`,
    );
    for (const { name } of uncovered) {
      await run(
        `CREATE POLICY migration_owner ON ${identifier(name)} TO ${identifier(owner)} USING (true) WITH CHECK (true)`,
      );
    }
    console.log(`db-roles: ${stage} migrations done`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(`db-roles: ${error.message}`);
  process.exit(1);
});
