import {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  copyFileSync,
  renameSync,
  rmSync,
  chmodSync,
} from "node:fs";
import { resolve, dirname } from "node:path";
import { backup } from "node:sqlite";
import { randomBytes } from "node:crypto";
import {
  atomic,
  audit,
  connect,
  migrate,
  installationVersion,
  verifyExistingDatabase,
  state,
} from "../server/db.js";
import {
  configFromEnv,
  productionEnvFile,
  projectDir,
} from "../server/config.js";
import { passwordHash } from "../server/security.js";
import { lockDatabase } from "../server/lock.js";
import { readPassword } from "./password.js";

function setupEnv() {
  const path = productionEnvFile();
  if (!existsSync(path))
    copyFileSync(resolve(projectDir, ".env.example"), path);
  let contents = readFileSync(path, "utf8");
  const secret = contents.match(/^CODE_PEPPER=([a-f0-9]{64})\s*$/m);
  if (secret) {
    process.env.CODE_PEPPER = secret[1];
  } else {
    const pepper = randomBytes(32).toString("hex");
    if (/^CODE_PEPPER=/m.test(contents))
      contents = contents.replace(/^CODE_PEPPER=.*$/m, `CODE_PEPPER=${pepper}`);
    else contents += `\nCODE_PEPPER=${pepper}\n`;
    writeFileSync(path, contents, { mode: 0o600 });
    process.env.CODE_PEPPER = pepper;
  }
  chmodSync(path, 0o600);
}

async function snapshot(db, target) {
  if (existsSync(target))
    throw new Error("El respaldo debe ser un archivo nuevo.");
  mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
  await backup(db, target);
  chmodSync(target, 0o600);
}

async function restore(c, source, confirm) {
  if (!source || confirm !== "--confirm")
    throw new Error(
      "Uso: npm run restore -- RUTA_RESPALDO --confirm (servidor detenido).",
    );
  if (resolve(source) === c.dbPath)
    throw new Error("Elige un respaldo distinto de la base activa.");
  const tmp = `${c.dbPath}.restore-${randomBytes(12).toString("hex")}`;
  try {
    copyFileSync(source, tmp);
    const check = connect(tmp, c.mode);
    try {
      if (
        !installationVersion(check, c.mode) ||
        check.prepare("PRAGMA integrity_check").get().integrity_check !== "ok"
      )
        throw new Error("Respaldo corrupto o sin inicializar.");
      if (check.prepare("PRAGMA foreign_key_check").all().length)
        throw new Error("Referencias inválidas.");
      migrate(check, c.mode);
      if (
        check.prepare("SELECT COUNT(*) AS n FROM ballots").get().n !==
          check
            .prepare("SELECT COUNT(*) AS n FROM participants WHERE voted=1")
            .get().n ||
        check.prepare("SELECT 1 FROM vote_commands LIMIT 1").get()
      )
        throw new Error("Conteos de votos inconsistentes.");
      if (existsSync(c.dbPath)) {
        const current = connect(c.dbPath, c.mode);
        try {
          if (installationVersion(current, c.mode)) {
            const order = ["draft", "open", "closed"];
            const preservedBallot = check.prepare(
              "SELECT 1 FROM ballots WHERE id=? AND table_id=?",
            );
            const preservedVoter = check.prepare(
              "SELECT 1 FROM participants WHERE id=? AND voted=1",
            );
            if (
              order.indexOf(state(check)) < order.indexOf(state(current)) ||
              current
                .prepare("SELECT id,table_id FROM ballots")
                .all()
                .some((b) => !preservedBallot.get(b.id, b.table_id)) ||
              current
                .prepare("SELECT id FROM participants WHERE voted=1")
                .all()
                .some((p) => !preservedVoter.get(p.id))
            )
              throw new Error(
                "El respaldo retrocede el estado del concurso o excluye votos ya emitidos.",
              );
            await snapshot(
              current,
              `${c.dbPath}.before-restore-${Date.now()}.sqlite`,
            );
          }
        } finally {
          current.close();
        }
      }
      check.exec(
        "DELETE FROM admin_sessions; DELETE FROM voter_sessions; PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode=DELETE;",
      );
    } finally {
      check.close();
    }
    renameSync(tmp, c.dbPath);
    return "Restauración verificada. Se revocaron las sesiones. Conserva el CODE_PEPPER correspondiente.";
  } finally {
    for (const suffix of ["", "-wal", "-shm"])
      rmSync(tmp + suffix, { force: true });
  }
}

const [, , command, filename, confirm] = process.argv;
let db, unlock, message, failure;
try {
  if (
    !["setup", "migrate", "admin-reset", "backup", "restore"].includes(command)
  )
    throw new Error("Comando desconocido.");
  if (command === "setup") setupEnv();
  const c = configFromEnv();
  verifyExistingDatabase(c.dbPath, c.mode);
  if (command === "backup" && !existsSync(c.dbPath))
    throw new Error("La base a respaldar no existe. Revisa DB_PATH.");
  mkdirSync(dirname(c.dbPath), { recursive: true, mode: 0o700 });
  if (command !== "backup") unlock = lockDatabase(c.dbPath);
  if (command === "restore") {
    message = await restore(c, filename, confirm);
  } else {
    db = connect(c.dbPath, c.mode);
    if (command === "backup") {
      if (!installationVersion(db, c.mode))
        throw new Error("La base no está inicializada.");
      const target = resolve(
        filename || `backups/cajitavote-${Date.now()}.sqlite`,
      );
      await snapshot(db, target);
      message = `Respaldo consistente: ${target}`;
    } else {
      migrate(db, c.mode);
      if (command === "migrate") message = "Migraciones al día.";
      else if (command === "setup" && db.prepare("SELECT id FROM admin").get())
        message =
          "Configuración existente. Usa npm run admin:reset para cambiar la contraseña.";
      else {
        const hash = passwordHash(await readPassword());
        atomic(db, () => {
          db.prepare(
            "INSERT INTO admin VALUES(1,?) ON CONFLICT(id) DO UPDATE SET password_hash=excluded.password_hash",
          ).run(hash);
          db.exec("DELETE FROM admin_sessions");
          audit(db, command === "setup" ? "admin_setup" : "admin_reset");
        });
        message = "Administrador configurado.";
      }
    }
  }
} catch (error) {
  failure = error.message;
  process.exitCode = 1;
} finally {
  db?.close();
  unlock?.();
}
if (failure) console.error(failure);
else if (message) console.log(message);
