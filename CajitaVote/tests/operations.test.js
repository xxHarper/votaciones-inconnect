import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  existsSync,
  readFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { connect, migrate } from "../server/db.js";
import { passwordHash, digest } from "../server/security.js";
import { castVote } from "../server/voting.js";
import { optimizePhoto, saveGallery } from "../server/photos.js";
import { lockDatabase } from "../server/lock.js";
import { seedCode } from "./fixture-code.js";
import { prepareDemo } from "../scripts/demo-data.js";
import { configFromEnv } from "../server/config.js";
import { DatabaseSync } from "node:sqlite";
test("respaldo en línea y restauración verificada, preservación de votos, bloqueo y sesiones revocadas", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ov-ops-")),
    path = join(dir, "production.sqlite"),
    target = join(dir, "backup.sqlite"),
    pepper = "f".repeat(64);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let db = connect(path);
  migrate(db);
  db.prepare("INSERT INTO admin VALUES(1,?)").run(
    passwordHash("Operacion-Segura-Prueba"),
  );
  seedCode(db, { id: "A", name: "Ana", team: 1, code: "ABCDEFGH", pepper });
  db.exec("UPDATE election SET status='open'");
  const hash = digest("t".repeat(64));
  db.prepare("INSERT INTO voter_sessions VALUES(?,?,?,?)").run(
    hash,
    "A",
    Date.now() + 90000,
    Date.now() + 600000,
  );
  castVote(db, hash, 2);
  db.prepare("INSERT INTO admin_sessions VALUES(?,?,?)").run(
    "hash",
    "csrf",
    Date.now() + 600000,
  );
  const env = { ...process.env, DB_PATH: path, CODE_PEPPER: pepper };
  const run = (...args) =>
    spawnSync(process.execPath, ["scripts/manage.js", ...args], {
      env,
      encoding: "utf8",
    });
  const unlock = lockDatabase(path);
  const b = run("backup", target);
  assert.equal(b.status, 0, b.stderr);
  assert.ok(existsSync(target));
  assert.equal(run("backup", target).status, 1);
  assert.equal(run("restore", target, "--confirm").status, 1);
  db.close();
  unlock();
  assert.equal(run("restore", target).status, 1);
  const restored = run("restore", target, "--confirm");
  assert.equal(restored.status, 0, restored.stderr);
  db = connect(path);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM ballots").get().n, 1);
  assert.equal(db.prepare("SELECT voted FROM participants").get().voted, 1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM admin_sessions").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM voter_sessions").get().n, 0);
  db.close();
  const bad = join(dir, "bad.sqlite");
  writeFileSync(bad, "no es sqlite");
  assert.equal(run("restore", bad, "--confirm").status, 1);
  db = connect(path);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM ballots").get().n, 1);
  db.close();
});

test("reinicio real del servidor conserva voto, estado y prohibición de reutilizar código", async (t) => {
  const { spawn } = await import("node:child_process");
  const { once } = await import("node:events");
  const { createServer } = await import("node:net");
  const dir = mkdtempSync(join(tmpdir(), "ov-restart-")),
    path = join(dir, "test.sqlite"),
    pepper = "c".repeat(64),
    code = "ABCDEFGH";
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = connect(path);
  migrate(db);
  db.prepare("INSERT INTO admin VALUES(1,?)").run(
    passwordHash("Prueba-Reinicio-Segura"),
  );
  seedCode(db, { id: "A", name: "Ana", team: 1, code, pepper });
  const image = await optimizePhoto({
    buffer: readFileSync(new URL("./fixtures/photo.png", import.meta.url)),
  });
  saveGallery(db, {
    id: 1,
    name: "Cajita persistente",
    description: "Prueba de persistencia",
    version: 0,
    manifest: [{ upload: 0, primary: true }],
    uploads: [image],
  });
  const imageUrl = `/api/offerings/1/photos/${image.id}`;
  db.exec("UPDATE election SET status='open'");
  db.close();
  const probe = createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const port = probe.address().port;
  await new Promise((r) => probe.close(r));
  const origin = `http://127.0.0.1:${port}`;
  let child;
  async function start() {
    child = spawn(process.execPath, ["server/index.js"], {
      env: {
        ...process.env,
        DB_PATH: path,
        CODE_PEPPER: pepper,
        HOST: "127.0.0.1",
        PORT: String(port),
        COOKIE_SECURE: "false",
        TLS_KEY: "",
        TLS_CERT: "",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("El servidor no inició")),
        10000,
      );
      child.stdout.once("data", () => {
        clearTimeout(timer);
        resolve();
      });
      child.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`Inicio falló: ${code}`));
      });
    });
  }
  async function stop() {
    const processToStop = child;
    child = null;
    if (
      processToStop &&
      processToStop.exitCode === null &&
      processToStop.signalCode === null
    ) {
      const exited = once(processToStop, "exit");
      processToStop.kill("SIGTERM");
      await exited;
      // En Windows SIGTERM forzado no ejecuta el manejador de Node.
      if (process.platform === "win32") rmSync(path + ".lock", { force: true });
    }
  }
  t.after(stop);
  async function post(path, body, token) {
    return fetch(origin + path, {
      method: "POST",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
  }
  await start();
  const login = await post("/api/voter/login", { code });
  assert.equal(login.status, 200);
  const { token } = await login.json();
  assert.equal(
    (await post("/api/voter/vote", { tableId: 2 }, token)).status,
    200,
  );
  await stop();
  await start();
  assert.equal((await post("/api/voter/login", { code })).status, 401);
  assert.equal(
    (await post("/api/voter/vote", { tableId: 3 }, token)).status,
    401,
  );
  assert.equal(
    (await (await fetch(origin + "/api/public")).json()).status,
    "open",
  );
  const persisted = await fetch(origin + imageUrl);
  assert.equal(persisted.status, 200);
  assert.ok(Buffer.from(await persisted.arrayBuffer()).equals(image.data));
  await stop();
  const check = connect(path);
  assert.equal(check.prepare("SELECT COUNT(*) n FROM ballots").get().n, 1);
  check.close();
});

test("instalaciones independientes: archivos, códigos, modo y puertos de demostración", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "cv-isolation-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const productionPath = join(dir, "production.sqlite");
  const production = connect(productionPath, "production");
  migrate(production, "production");
  migrate(production, "production");
  assert.equal(
    production.prepare("SELECT COUNT(*) AS n FROM participants").get().n,
    0,
  );
  assert.equal(
    production.prepare("SELECT COUNT(*) AS n FROM offerings").get().n,
    6,
  );
  assert.ok(
    production
      .prepare("SELECT name FROM offerings")
      .all()
      .every((r) => r.name === ""),
  );
  production.close();
  const demoDirectory = join(dir, "demo");
  prepareDemo(demoDirectory, "Pruebas-Demostracion-Segura");
  const options = { demo: true, demoDirectory };
  const demoConfig = configFromEnv(options);
  assert.equal(demoConfig.port, 3021);
  assert.equal(demoConfig.host, "127.0.0.1");
  const fromFile = readFileSync(join(demoDirectory, ".env"), "utf8");
  writeFileSync(
    join(demoDirectory, ".env"),
    fromFile.replace("PORT=3021", "PORT=3321"),
  );
  assert.equal(configFromEnv(options).port, 3321);
  assert.equal(configFromEnv(options).pepper, demoConfig.pepper);
  const demo = connect(demoConfig.dbPath, "demo");
  assert.equal(
    demo.prepare("SELECT COUNT(*) AS n FROM participants").get().n,
    18,
  );
  assert.equal(
    demo.prepare("SELECT COUNT(*) AS n FROM code_registry").get().n,
    18,
  );
  demo.close();
  assert.ok(existsSync(join(demoDirectory, "codigos.csv")));
  assert.throws(
    () => connect(demoConfig.dbPath, "production"),
    /independientes/,
  );
  assert.throws(() => connect(productionPath, "demo"), /independientes/);
  const restore = spawnSync(
    process.execPath,
    ["scripts/manage.js", "restore", demoConfig.dbPath, "--confirm"],
    {
      env: {
        ...process.env,
        PORT: "3020",
        DB_PATH: productionPath,
        CODE_PEPPER: "a".repeat(64),
      },
      encoding: "utf8",
    },
  );
  assert.notEqual(restore.status, 0);
  assert.match(restore.stderr, /independientes/);
  const reopened = connect(productionPath, "production");
  assert.equal(
    reopened.prepare("SELECT COUNT(*) AS n FROM participants").get().n,
    0,
  );
  reopened.close();
});

test("se rechaza una base ajena sin alterar el archivo", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "cv-foreign-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const foreign = join(dir, "foreign.sqlite");
  const other = new DatabaseSync(foreign);
  other.exec(
    "CREATE TABLE schema_migrations(version INTEGER); INSERT INTO schema_migrations VALUES(2);",
  );
  other.close();
  const before = readFileSync(foreign);
  assert.throws(
    () => connect(foreign, "production"),
    /no pertenece a CajitaVote/,
  );
  assert.ok(before.equals(readFileSync(foreign)));
  assert.ok(!existsSync(foreign + "-wal"));
});
