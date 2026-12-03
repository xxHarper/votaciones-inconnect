import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync, chmodSync, existsSync } from "node:fs";
import { dirname } from "node:path";

const APPLICATION_ID = 1129729876;
const migrations = ["001_initial.sql"];
export const SCHEMA_VERSION = migrations.length;

export function installationVersion(db, mode) {
  const appId = db.prepare("PRAGMA application_id").get().application_id;
  if (appId === 0 && !db.prepare("SELECT 1 FROM sqlite_schema LIMIT 1").get())
    return 0;
  if (appId !== APPLICATION_ID)
    throw new Error("La base de datos no pertenece a CajitaVote.");
  const version = db
    .prepare("SELECT MAX(version) AS n FROM schema_migrations")
    .get().n;
  if (!Number.isInteger(version) || version < 1 || version > SCHEMA_VERSION)
    throw new Error("Versión de base de datos incompatible.");
  if (
    mode &&
    db.prepare("SELECT mode FROM installation WHERE id=1").get()?.mode !== mode
  )
    throw new Error(
      "La base de demostración y la de producción son independientes.",
    );
  return version;
}

export function verifyExistingDatabase(path, mode) {
  if (path !== ":memory:" && existsSync(path)) {
    const check = new DatabaseSync(path, { readOnly: true, timeout: 10000 });
    try {
      installationVersion(check, mode);
    } finally {
      check.close();
    }
  }
}

export function connect(path, mode) {
  const onDisk = path !== ":memory:";
  verifyExistingDatabase(path, mode);
  if (onDisk) mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path, { timeout: 10000 });
  try {
    if (onDisk) chmodSync(path, 0o600);
    db.exec(
      "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON; PRAGMA recursive_triggers=ON;",
    );
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function migrate(db, mode = "production") {
  const version = installationVersion(db, mode);
  if (version === SCHEMA_VERSION) return;
  if (db.prepare("PRAGMA integrity_check").get().integrity_check !== "ok")
    throw new Error("No se puede migrar una base con errores de integridad.");
  const file = db.prepare("PRAGMA database_list").get().file;
  if (version && file) {
    const destination = `${file}.before-migration-v${version}-${Date.now()}.sqlite`;
    db.prepare("VACUUM INTO ?").run(destination);
    chmodSync(destination, 0o600);
  }
  atomic(db, () => {
    for (const filename of migrations.slice(version))
      db.exec(
        readFileSync(
          new URL(`./migrations/${filename}`, import.meta.url),
          "utf8",
        ),
      );
    if (!version) db.prepare("INSERT INTO installation VALUES(1,?)").run(mode);
    if (db.prepare("PRAGMA foreign_key_check").all().length)
      throw new Error("La migración produciría referencias inválidas.");
  });
}

export function atomic(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export const state = (db) =>
  db.prepare("SELECT status FROM election WHERE id=1").get().status;

export function audit(db, action, subject = null) {
  db.prepare("INSERT INTO audit(action,subject) VALUES(?,?)").run(
    action,
    subject,
  );
}

export function participation(db) {
  const rows = db
    .prepare(
      `
    SELECT o.id, o.name, COUNT(p.id) AS total, COALESCE(SUM(p.voted),0) AS voted,
           COUNT(p.code_hash) AS withCode
    FROM offerings o LEFT JOIN participants p ON p.table_id=o.id AND p.disabled=0
    GROUP BY o.id ORDER BY o.id
  `,
    )
    .all();
  const solo = db
    .prepare(
      `
    SELECT COUNT(*) AS total, COALESCE(SUM(voted),0) AS voted, COUNT(code_hash) AS withCode
    FROM participants WHERE type='solo_votante' AND disabled=0
  `,
    )
    .get();
  const total = rows.reduce((sum, row) => sum + row.total, solo.total);
  const voted = rows.reduce((sum, row) => sum + row.voted, solo.voted);
  const withCode = rows.reduce((sum, row) => sum + row.withCode, solo.withCode);
  return {
    tables: rows,
    solo,
    total,
    enabled: voted + withCode,
    voted,
    pending: total - voted,
    withoutCode: total - voted - withCode,
    disabled: db
      .prepare("SELECT COUNT(*) AS n FROM participants WHERE disabled=1")
      .get().n,
    percent: total ? +((100 * voted) / total).toFixed(2) : 0,
  };
}
