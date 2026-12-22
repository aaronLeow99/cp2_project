// Development database backup and rehearsal copy (docs/plans/guardrails.md, N7).
//
//   pnpm db:backup                      pg_dump of the development database into backups/
//   pnpm db:restore-copy [dump] [--upgrade]
//                                       restore a dump (default: the newest in backups/) into the
//                                       database gatherx_rehearsal only, compare row counts with
//                                       the development database, and with --upgrade run
//                                       `alembic upgrade head` on the copy
//
// Everything runs inside the postgres container with its own POSTGRES_USER and POSTGRES_DB; this
// script never reads .env. backups/ is git-ignored: a dump holds the accounts of the database.
import { spawn, spawnSync } from "node:child_process";
import { createReadStream, createWriteStream, mkdirSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const BACKUPS = join(root, "backups");
/** The only database restore-copy may create, drop or write. Fixed by the owner (2026-12-22). */
const REHEARSAL = "gatherx_rehearsal";

/** Runs a shell command in the postgres container. `input` is a stream or a string for stdin. */
function inContainer(script, { input, output } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", ["compose", "exec", "-T", "postgres", "sh", "-c", script], {
      cwd: root,
      stdio: [input ? "pipe" : "ignore", output ? "pipe" : "inherit", "inherit"],
    });
    let text = "";
    if (output === "text") child.stdout.on("data", (chunk) => (text += chunk));
    else if (output) child.stdout.pipe(output);
    if (typeof input === "string") child.stdin.end(input);
    else if (input) input.pipe(child.stdin);
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(text) : reject(new Error(`exit ${code}`))));
  });
}

/** psql against one database in the container; the SQL goes in on stdin. */
function psql(database, sql) {
  return inContainer(`psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d ${database} -At`, {
    input: `${sql};\n`,
    output: "text",
  });
}

const COUNTS = `select table_name || E'\\t' ||
  (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name),
    false, true, '')))[1]::text
  from information_schema.tables
  where table_schema = 'public' and table_type = 'BASE TABLE'
  order by 1`;

async function rowCounts(database) {
  const out = await psql(database, COUNTS);
  return new Map(
    out
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [table, count] = line.split("\t");
        return [table, Number(count)];
      }),
  );
}

async function backup() {
  mkdirSync(BACKUPS, { recursive: true });
  const db = (await inContainer('printf %s "$POSTGRES_DB"', { output: "text" })).trim();
  const revision = (await psql(db, "select version_num from alembic_version")).trim() || "norev";
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "");
  const file = join(BACKUPS, `${db}-${revision}-${stamp}.dump`);
  await inContainer('pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc', {
    output: createWriteStream(file),
  });
  const listing = await inContainer("pg_restore -l", {
    input: createReadStream(file),
    output: "text",
  });
  const tables = listing.split("\n").filter((line) => / TABLE DATA public /.test(line)).length;
  console.log(`backup: ${file}`);
  console.log(`  ${statSync(file).size} bytes, revision ${revision}, ${tables} tables with data`);
}

function newestDump() {
  const dumps = readdirSync(BACKUPS)
    .filter((name) => name.endsWith(".dump"))
    .map((name) => join(BACKUPS, name))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  if (dumps.length === 0) throw new Error("no dump in backups/; run pnpm db:backup first");
  return dumps[0];
}

function upgradeCopy() {
  // The app resolves its own database URL as `make migrate` does; only the name is replaced.
  const code = [
    "from alembic import command",
    "from alembic.config import Config",
    "from sqlalchemy import create_engine, make_url",
    "from gatherx.core.config import get_settings",
    `url = make_url(get_settings().database_url).set(database="${REHEARSAL}")`,
    `assert url.database == "${REHEARSAL}"`,
    "engine = create_engine(url)",
    "with engine.connect() as conn:",
    '    config = Config("backend/alembic.ini")',
    '    config.attributes["connection"] = conn',
    '    command.upgrade(config, "head")',
    "    conn.commit()",
    "engine.dispose()",
  ].join("\n");
  const run = spawnSync("uv", ["run", "--project", "backend", "--locked", "python", "-c", code], {
    cwd: root,
    stdio: "inherit",
  });
  if (run.status !== 0) throw new Error("alembic upgrade on the copy failed");
}

async function restoreCopy(args) {
  const targetAt = args.indexOf("--target");
  if (targetAt >= 0 && args[targetAt + 1] !== REHEARSAL) {
    console.error(
      `restore-copy: refused target "${args[targetAt + 1] ?? ""}". Root cause: only ${REHEARSAL} may be replaced, so the development database can never be overwritten. Fix: drop --target or pass --target ${REHEARSAL}.`,
    );
    return 2;
  }
  const rest = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--target");
  const dump = rest[0] ?? newestDump();
  const source = (await inContainer('printf %s "$POSTGRES_DB"', { output: "text" })).trim();
  if (source === REHEARSAL) throw new Error("the development database is named like the copy");
  await psql("postgres", `drop database if exists ${REHEARSAL} with (force)`);
  await psql("postgres", `create database ${REHEARSAL}`);
  await inContainer(`pg_restore -U "$POSTGRES_USER" -d ${REHEARSAL} --no-owner --exit-on-error`, {
    input: createReadStream(dump),
  });
  console.log(`restored ${dump} into ${REHEARSAL}`);
  const [live, copy] = [await rowCounts(source), await rowCounts(REHEARSAL)];
  const differ = [...live].filter(([table, n]) => copy.get(table) !== n);
  console.log(`  ${copy.size} tables in the copy, ${live.size} in ${source}`);
  for (const [table, n] of differ) {
    console.log(`  differs: ${table} ${source}=${n} copy=${copy.get(table) ?? "missing"}`);
  }
  if (differ.length === 0) console.log("  row counts match the development database");
  if (args.includes("--upgrade")) {
    upgradeCopy();
    const revision = (await psql(REHEARSAL, "select version_num from alembic_version")).trim();
    console.log(`  ${REHEARSAL} upgraded to ${revision}`);
  }
  return 0;
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === "backup") await backup();
  else if (command === "restore-copy") process.exitCode = await restoreCopy(args);
  else {
    console.error("usage: node scripts/db.mjs backup | restore-copy [dump] [--upgrade]");
    process.exitCode = 2;
  }
} catch (error) {
  console.error(`db: ${error.message}`);
  process.exitCode = 1;
}
