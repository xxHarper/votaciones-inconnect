import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { once } from "node:events";
import supertest from "supertest";
import { parse } from "csv-parse/sync";
import { createApp } from "../server/app.js";
import { connect, migrate } from "../server/db.js";
import { digest, passwordHash } from "../server/security.js";
import { seedCode } from "./fixture-code.js";
const pepper = "a".repeat(64),
  password = "Prueba-Admin-2026-Segura",
  code = "ABCD2345";
function fixture(t, { open = true, limits = false, idle = 90 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "ov-test-")),
    path = join(dir, "test.sqlite");
  let db = connect(path);
  migrate(db);
  db.prepare("INSERT INTO admin VALUES(1,?)").run(passwordHash(password));
  seedCode(db, { id: "EMP1", name: "Ana López", team: 1, code, pepper });
  if (open) db.exec("UPDATE election SET status='open'");
  const app = createApp(db, {
    pepper,
    testLimits: !limits,
    voterIdleSeconds: idle,
  });
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { db, path, app, api: supertest(app) };
}
function post(api, path, body, token) {
  const req = api
    .post(path)
    .set("Host", "localhost")
    .set("Origin", "http://localhost");
  if (token) req.set("Authorization", `Bearer ${token}`);
  return req.send(body);
}
async function voter(f) {
  const r = await post(f.api, "/api/voter/login", { code });
  assert.equal(r.status, 200);
  return r.body.token;
}
async function admin(f) {
  const agent = supertest.agent(f.app);
  const r = await post(agent, "/api/admin/login", { password });
  assert.equal(r.status, 200);
  return { agent, csrf: r.body.csrf };
}
function adminPost(a, path, body) {
  return post(a.agent, `/api/admin${path}`, body).set("X-CSRF-Token", a.csrf);
}
test("voto único: anónimo, definitivo y persistente; repetir código o token falla", async (t) => {
  const f = fixture(t),
    token = await voter(f);
  const r = await post(f.api, "/api/voter/vote", { tableId: 2 }, token);
  assert.equal(r.status, 200);
  assert.equal(
    (await post(f.api, "/api/voter/vote", { tableId: 3 }, token)).status,
    401,
  );
  assert.equal((await post(f.api, "/api/voter/login", { code })).status, 401);
  assert.equal(
    f.db.prepare("SELECT voted,code_hash FROM participants").get().voted,
    1,
  );
  assert.equal(
    f.db.prepare("SELECT code_hash FROM participants").get().code_hash,
    null,
  );
  assert.deepEqual(
    f.db
      .prepare("PRAGMA table_info(ballots)")
      .all()
      .map((x) => x.name),
    ["id", "table_id"],
  );
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM audit").get().n, 0);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM vote_commands").get().n, 0);
  const second = connect(f.path);
  assert.equal(second.prepare("SELECT COUNT(*) n FROM ballots").get().n, 1);
  second.close();
});
test("prohíbe voto propio y mantiene el código habilitado", async (t) => {
  const f = fixture(t),
    token = await voter(f);
  assert.equal(
    (await post(f.api, "/api/voter/vote", { tableId: 1 }, token)).status,
    403,
  );
  assert.equal(f.db.prepare("SELECT voted FROM participants").get().voted, 0);
  assert.equal(
    (await post(f.api, "/api/voter/vote", { tableId: 6 }, token)).status,
    200,
  );
});
test("rechaza código inválido, inyección SQL y código ya utilizado sin filtrar identidad", async (t) => {
  const f = fixture(t);
  for (const code of ["AAAAAAAAAAAAAAAA", "' OR 1=1 --", "", null]) {
    const r = await post(f.api, "/api/voter/login", { code });
    assert.equal(r.status, 401);
    assert.ok(!JSON.stringify(r.body).includes("Ana"));
  }
});
test("concurrencia HTTP: una única papeleta ante 25 solicitudes simultáneas", async (t) => {
  const f = fixture(t),
    token = await voter(f);
  const server = f.app.listen(0);
  server.setMaxListeners(100);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const http = supertest(server);
  const responses = await Promise.all(
    Array.from({ length: 25 }, () =>
      post(http, "/api/voter/vote", { tableId: 2 }, token),
    ),
  );
  assert.equal(responses.filter((r) => r.status === 200).length, 1);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM ballots").get().n, 1);
});
test("concurrencia SQLite real: conexiones en hilos independientes compiten por el mismo voto", async (t) => {
  const f = fixture(t),
    token = await voter(f);
  const workers = Array.from(
    { length: 8 },
    (_, i) =>
      new Worker(new URL("./concurrent-worker.js", import.meta.url), {
        workerData: { path: f.path, hash: digest(token), tableId: 2 + (i % 5) },
      }),
  );
  t.after(() => Promise.all(workers.map((w) => w.terminate())));
  await Promise.all(workers.map((w) => once(w, "message")));
  const responses = workers.map((w) => once(w, "message"));
  workers.forEach((w) => w.postMessage("go"));
  const replies = await Promise.all(responses);
  assert.equal(replies.filter(([r]) => r.ok).length, 1);
  assert.equal(
    f.db.prepare("SELECT SUM(voted) n FROM participants").get().n,
    1,
  );
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM ballots").get().n, 1);
});
test("rollback atómico: fallo de papeleta no consume al participante", async (t) => {
  const f = fixture(t),
    token = await voter(f);
  f.db.exec(
    "CREATE TRIGGER test_failure BEFORE INSERT ON ballots BEGIN SELECT RAISE(ABORT,'fallo simulado'); END;",
  );
  assert.equal(
    (await post(f.api, "/api/voter/vote", { tableId: 2 }, token)).status,
    500,
  );
  assert.equal(f.db.prepare("SELECT voted FROM participants").get().voted, 0);
  assert.notEqual(
    f.db.prepare("SELECT code_hash FROM participants").get().code_hash,
    null,
  );
  f.db.exec("DROP TRIGGER test_failure");
  assert.equal(
    (await post(f.api, "/api/voter/vote", { tableId: 2 }, token)).status,
    200,
  );
});
test("votación cerrada: no admite autenticación ni votos con sesión previa", async (t) => {
  const f = fixture(t),
    token = await voter(f);
  f.db.exec("UPDATE election SET status='closed'");
  assert.equal(
    (await post(f.api, "/api/voter/vote", { tableId: 2 }, token)).status,
    401,
  );
  assert.equal((await post(f.api, "/api/voter/login", { code })).status, 409);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM ballots").get().n, 0);
});
test("manipulación de solicitudes: rechaza campos extra, impide identidad y mesa arbitrarias", async (t) => {
  const f = fixture(t),
    token = await voter(f);
  for (const body of [
    { tableId: 0 },
    { tableId: 7 },
    { tableId: "2" },
    { tableId: 2.5 },
    { tableId: 2, participantId: "OTRA" },
    { tableId: 2, ownTable: 6 },
    { tableId: 2, code },
    { mesa: 2 },
    [2],
    null,
  ])
    assert.equal(
      (await post(f.api, "/api/voter/vote", body, token)).status,
      400,
    );
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM ballots").get().n, 0);
  assert.equal(
    (await post(f.api, "/api/voter/vote", { tableId: 2 }, "b".repeat(64)))
      .status,
    401,
  );
});
test("privacidad: API pública sin datos privados, admin protegido y resultados ocultos durante apertura", async (t) => {
  const f = fixture(t),
    a = await admin(f);
  const pub = await f.api.get("/api/public");
  assert.deepEqual(Object.keys(pub.body).sort(), [
    "idleSeconds",
    "maxSeconds",
    "offerings",
    "returnSeconds",
    "status",
  ]);
  assert.equal((await f.api.get("/api/admin/dashboard")).status, 401);
  assert.equal((await a.agent.get("/api/admin/results")).status, 409);
  assert.equal((await a.agent.get("/api/admin/results.csv")).status, 409);
  const dashboard = (await a.agent.get("/api/admin/dashboard")).body;
  assert.ok(!JSON.stringify(dashboard).includes("code_hash"));
  assert.ok(!JSON.stringify(dashboard).includes("password_hash"));
  assert.ok(!JSON.stringify(dashboard).includes("ballots"));
  assert.ok(!JSON.stringify(dashboard).includes("votes"));
  assert.equal(pub.headers["cache-control"], "no-store, max-age=0");
});
test("sesiones de kiosco: sin cookie, sesión nueva revoca anterior, logout y caducidad", async (t) => {
  const f = fixture(t);
  const r = await post(f.api, "/api/voter/login", { code });
  assert.equal(r.headers["set-cookie"], undefined);
  const token2 = await voter(f);
  assert.equal(
    (await post(f.api, "/api/voter/vote", { tableId: 2 }, r.body.token)).status,
    401,
  );
  assert.equal(
    (await post(f.api, "/api/voter/logout", {}, token2)).status,
    200,
  );
  assert.equal(
    (await post(f.api, "/api/voter/vote", { tableId: 2 }, token2)).status,
    401,
  );
  const token3 = await voter(f);
  f.db.prepare("UPDATE voter_sessions SET expires=?").run(Date.now() - 100);
  assert.equal(
    (await post(f.api, "/api/voter/activity", {}, token3)).status,
    401,
  );
});
test("admin: cookie HttpOnly/SameSite, origen obligatorio y CSRF", async (t) => {
  const f = fixture(t),
    a = await admin(f);
  const r = await post(f.api, "/api/admin/login", { password });
  assert.match(r.headers["set-cookie"][0], /HttpOnly/);
  assert.match(r.headers["set-cookie"][0], /SameSite=Strict/);
  assert.equal((await post(a.agent, "/api/admin/logout", {})).status, 403);
  assert.equal(
    (await f.api.post("/api/admin/login").send({ password })).status,
    403,
  );
  assert.equal(
    (
      await f.api
        .post("/api/admin/login")
        .set("Origin", "https://evil.test")
        .send({ password })
    ).status,
    403,
  );
  assert.equal((await adminPost(a, "/logout", {})).status, 200);
  assert.equal((await a.agent.get("/api/admin/dashboard")).status, 401);
});
test("importación CSV: valida lote completo, duplicados, equipo y encabezados", async (t) => {
  const f = fixture(t, { open: false }),
    a = await admin(f);
  for (const csv of [
    "id_participante,nombre,equipo,tipo\nA,Ana,2,integrante\nB,Beto,7,integrante",
    "id_participante,nombre,equipo,tipo\nA,Ana,2,integrante\na,Ana,3,integrante",
    "id_participante,nombre,equipo,tipo\nX,Ana,2,solo_votante",
    "id,nombre,equipo\nX,Ana,2",
  ]) {
    assert.ok(
      (await adminPost(a, "/participants/import/preview", { csv })).status >=
        400,
    );
    assert.equal(
      f.db.prepare("SELECT COUNT(*) n FROM participants").get().n,
      1,
    );
  }
  const csv =
    '\uFEFFid_participante,nombre,equipo,tipo\r\nEMP2,"Pérez, Luis",6,integrante';
  const preview = await adminPost(a, "/participants/import/preview", { csv });
  const r = await adminPost(a, "/participants/import", {
    csv,
    previewHash: preview.body.previewHash,
  });
  assert.equal(r.status, 201);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM participants").get().n, 2);
});
test("códigos: exportación única, hash en DB, regeneración invalida anterior y sesión", async (t) => {
  const f = fixture(t, { open: false }),
    a = await admin(f);
  await adminPost(a, "/participants", {
    id: "EMP2",
    name: "Luis Pérez",
    type: "integrante",
    tableId: 2,
  });
  const r = await adminPost(a, "/codes/export", { password });
  assert.equal(r.status, 200);
  const rows = parse(r.text, { columns: true, bom: true });
  assert.equal(rows.length, 1);
  assert.match(rows[0].codigo, /^[A-HJ-NP-Z2-9]{8}$/);
  assert.notEqual(
    f.db.prepare("SELECT code_hash FROM participants WHERE id='EMP2'").get()
      .code_hash,
    rows[0].codigo,
  );
  assert.equal((await adminPost(a, "/codes/export", { password })).status, 409);
  f.db.exec("UPDATE election SET status='open'");
  const token = await voter(f);
  const regen = await adminPost(a, "/codes/regenerate", {
    id: "EMP1",
    confirmation: "EMP1",
    password,
  });
  assert.equal(regen.status, 200);
  assert.equal((await post(f.api, "/api/voter/login", { code })).status, 401);
  assert.equal(
    (await post(f.api, "/api/voter/vote", { tableId: 2 }, token)).status,
    401,
  );
  const fresh = parse(regen.text, { columns: true, bom: true })[0].codigo;
  const session = await post(f.api, "/api/voter/login", { code: fresh });
  await post(f.api, "/api/voter/vote", { tableId: 2 }, session.body.token);
  assert.equal(
    (
      await adminPost(a, "/codes/regenerate", {
        id: "EMP1",
        confirmation: "EMP1",
        password,
      })
    ).status,
    409,
  );
});
test("apertura fija equipos y fotos, cierre irreversible y resultados sin votos", async (t) => {
  const f = fixture(t, { open: false }),
    a = await admin(f);
  assert.equal(
    (await adminPost(a, "/election", { action: "open", password })).status,
    200,
  );
  assert.equal(
    (
      await adminPost(a, "/participants", {
        id: "EMP2",
        name: "Luis Pérez",
        tableId: 2,
        type: "integrante",
      })
    ).status,
    201,
  );
  assert.throws(() => f.db.prepare("UPDATE offerings SET name='otra'").run());
  assert.throws(() => f.db.prepare("DELETE FROM offerings WHERE id=1").run());
  assert.equal(
    (await adminPost(a, "/election", { action: "close", password })).status,
    200,
  );
  assert.equal(
    (await adminPost(a, "/election", { action: "open", password })).status,
    409,
  );
  const r = await a.agent.get("/api/admin/results");
  assert.equal(r.status, 200);
  assert.equal(r.body.ranking.length, 6);
  assert.ok(
    r.body.ranking.every(
      (x) => x.votes === 0 && x.rank === null && x.tied && x.percent === 0,
    ),
  );
  assert.equal((await a.agent.get("/api/admin/results.csv")).status, 200);
});
test("foto local PNG persistente y rechazo de SVG", async (t) => {
  const f = fixture(t, { open: false }),
    a = await admin(f);
  const upload = (buf, name) =>
    a.agent
      .put("/api/admin/offerings/1/gallery")
      .set("Host", "localhost")
      .set("Origin", "http://localhost")
      .set("X-CSRF-Token", a.csrf)
      .field("name", "Cajita de Ana")
      .field("version", "0")
      .field("manifest", '[{"upload":0,"primary":true}]')
      .attach("photos", buf, name);
  assert.equal((await upload(Buffer.from("<svg/>"), "bad.svg")).status, 400);
  const png = readFileSync(new URL("./fixtures/photo.png", import.meta.url));
  assert.equal((await upload(png, "foto.png")).status, 200);
  const r = await f.api.get("/api/offerings/1/photo");
  assert.equal(r.status, 200);
  assert.match(r.headers["content-type"], /image\/webp/);
  assert.equal(
    f.db.prepare("SELECT name FROM offerings WHERE id=1").get().name,
    "Cajita de Ana",
  );
});
test("rate limiting códigos y administrador", async (t) => {
  const f = fixture(t, { limits: true });
  for (let i = 0; i < 35; i++) await voter(f);
  for (let i = 0; i < 30; i++)
    await post(f.api, "/api/voter/login", { code: "AAAAAAAAAAAAAAAA" });
  assert.equal((await post(f.api, "/api/voter/login", { code })).status, 429);
  for (let i = 0; i < 8; i++)
    await post(f.api, "/api/admin/login", { password: "incorrecta" });
  assert.equal(
    (await post(f.api, "/api/admin/login", { password })).status,
    429,
  );
});

test("editar equipo durante preparación o votación invalida código y sesión", async (t) => {
  const f = fixture(t, { open: false }),
    a = await admin(f);
  const update = (body) =>
    a.agent
      .put("/api/admin/participants/EMP1")
      .set("Host", "localhost")
      .set("Origin", "http://localhost")
      .set("X-CSRF-Token", a.csrf)
      .send(body);
  assert.equal(
    (
      await update({
        name: "Ana actualizada",
        type: "integrante",
        tableId: 3,
      })
    ).status,
    200,
  );
  const p = f.db.prepare("SELECT * FROM participants").get();
  assert.equal(p.table_id, 3);
  assert.equal(p.code_hash, null);
  assert.equal(
    (await adminPost(a, "/election", { action: "open", password })).status,
    409,
  );
  const delivery = await adminPost(a, "/codes/export", { password });
  const fresh = parse(delivery.text, { columns: true, bom: true })[0].codigo;
  assert.equal(
    (await adminPost(a, "/election", { action: "open", password })).status,
    200,
  );
  const login = await post(f.api, "/api/voter/login", { code: fresh });
  assert.equal(login.status, 200);
  assert.equal(
    (await update({ name: "Ana actualizada", type: "integrante", tableId: 1 }))
      .status,
    200,
  );
  assert.equal(
    (await post(f.api, "/api/voter/login", { code: fresh })).status,
    401,
  );
  assert.equal(
    (await post(f.api, "/api/voter/activity", {}, login.body.token)).status,
    401,
  );
  assert.equal(
    f.db.prepare("SELECT table_id FROM participants").get().table_id,
    1,
  );
});

test("alta e importación durante la votación, emisión inmediata, homónimos y votos protegidos", async (t) => {
  const f = fixture(t);
  const a = await admin(f);
  const manual = await adminPost(a, "/participants", {
    name: "María Nueva",
    tableId: 2,
    type: "integrante",
    issueCode: true,
  });
  assert.equal(manual.status, 201, manual.text);
  assert.match(manual.body.id, /^NAV-[\da-f-]{36}$/);
  assert.match(manual.body.code, /^[A-HJ-NP-Z2-9]{8}$/);
  const sameName = await adminPost(a, "/participants", {
    name: "MARIA   NUEVA",
    tableId: null,
    type: "solo_votante",
  });
  assert.equal(sameName.status, 409);
  assert.match(sameName.body.error, /Posible duplicado/);
  assert.equal(
    (
      await adminPost(a, "/participants", {
        id: "emp1",
        name: "Persona diferente",
        tableId: 2,
        type: "integrante",
      })
    ).status,
    409,
  );

  const template = await a.agent.get("/api/admin/participants/template.csv");
  assert.ok(template.text.includes("id_participante,nombre,equipo,tipo"));
  const csv =
    template.text +
    "SOLO,Sofía Invitada,,solo_votante\r\nE2,Leo Nuevo,2,integrante\r\n";
  const preview = await adminPost(a, "/participants/import/preview", { csv });
  assert.equal(preview.status, 200);
  const batch = await adminPost(a, "/participants/import", {
    csv,
    previewHash: preview.body.previewHash,
    issueCodes: true,
  });
  assert.equal(batch.status, 201, batch.text);
  const codes = parse(batch.body.codes, { columns: true, bom: true });
  assert.equal(codes.length, 2);
  const idempotent = await adminPost(a, "/participants/import/preview", {
    csv,
  });
  assert.equal(idempotent.body.summary.existing, 2);
  assert.equal(
    (
      await adminPost(a, "/participants/import", {
        csv,
        previewHash: idempotent.body.previewHash,
        issueCodes: true,
      })
    ).body.codes,
    null,
  );
  const soloCode = codes.find((r) => r.id_participante === "SOLO").codigo;
  const solo = await post(f.api, "/api/voter/login", {
    code: soloCode.toLowerCase(),
  });
  assert.equal(solo.body.participant.tableId, null);
  assert.equal(
    (await post(f.api, "/api/voter/vote", { tableId: 2 }, solo.body.token))
      .status,
    200,
  );
  const update = await a.agent
    .put("/api/admin/participants/SOLO")
    .set("Host", "localhost")
    .set("Origin", "http://localhost")
    .set("X-CSRF-Token", a.csrf)
    .send({ name: "Otro nombre", type: "integrante", tableId: 3 });
  assert.equal(update.status, 409);
  assert.equal(
    (await adminPost(a, "/participants/SOLO/disable", {})).status,
    409,
  );
  assert.equal(
    (await adminPost(a, "/codes/issue", { id: "SOLO" })).status,
    409,
  );
  assert.throws(() => f.db.exec("DELETE FROM participants WHERE id='SOLO'"));
  assert.throws(() =>
    f.db.exec(
      "UPDATE participants SET type='integrante',table_id=3 WHERE id='SOLO'",
    ),
  );
  assert.throws(() =>
    f.db.exec("UPDATE participants SET voted=0 WHERE id='SOLO'"),
  );
  assert.throws(() => f.db.exec("DELETE FROM ballots"));

  const member = await post(f.api, "/api/voter/login", {
    code: manual.body.code,
  });
  assert.equal(
    (await post(f.api, "/api/voter/vote", { tableId: 2 }, member.body.token))
      .status,
    403,
  );
  assert.throws(
    () =>
      f.db
        .prepare("INSERT INTO vote_commands VALUES(?,?,?)")
        .run(manual.body.id, "propio", 2),
    /Voto propio/,
  );
  assert.throws(
    () => f.db.exec("INSERT INTO ballots VALUES('directo',4)"),
    /Papeleta sin orden/,
  );
  assert.equal(
    (await adminPost(a, `/participants/${manual.body.id}/disable`, {})).status,
    200,
  );
  assert.equal(
    (await post(f.api, "/api/voter/activity", {}, member.body.token)).status,
    401,
  );
  assert.equal(
    (await post(f.api, "/api/voter/login", { code: manual.body.code })).status,
    401,
  );
  const p = (await a.agent.get("/api/admin/dashboard")).body.participation;
  assert.throws(() =>
    f.db
      .prepare("UPDATE participants SET disabled=0 WHERE id=?")
      .run(manual.body.id),
  );
  assert.deepEqual([p.enabled, p.voted, p.pending, p.disabled], [3, 1, 2, 1]);
});

test("equipos configurables y empate en primer lugar con salto al tercero", async (t) => {
  const f = fixture(t, { open: false });
  const a = await admin(f);
  assert.equal((await adminPost(a, "/offerings", { id: 9 })).status, 201);
  assert.equal((await adminPost(a, "/offerings", { id: 9 })).status, 409);
  const remove = (id) =>
    a.agent
      .delete(`/api/admin/offerings/${id}`)
      .set("Host", "localhost")
      .set("Origin", "http://localhost")
      .set("X-CSRF-Token", a.csrf);
  assert.equal((await remove(6)).status, 200);
  assert.equal((await remove(1)).status, 409);
  for (let i = 0; i < 4; i++)
    seedCode(f.db, {
      id: `S${i}`,
      name: `Solo ${i}`,
      team: null,
      code: `QWERTY2${i + 2}`,
      pepper,
    });
  assert.equal(
    (await adminPost(a, "/election", { action: "open", password })).status,
    200,
  );
  assert.equal((await adminPost(a, "/offerings", { id: 15 })).status, 409);
  assert.equal((await remove(5)).status, 409);
  assert.throws(() => f.db.exec("INSERT INTO offerings(id) VALUES(15)"));
  const cast = async (code, tableId) => {
    const login = await post(f.api, "/api/voter/login", { code });
    assert.equal(login.status, 200, login.text);
    assert.equal(
      (await post(f.api, "/api/voter/vote", { tableId }, login.body.token))
        .status,
      200,
    );
  };
  await cast(code, 9);
  for (const [i, target] of [9, 2, 2, 3].entries())
    await cast(`QWERTY2${i + 2}`, target);
  assert.equal((await a.agent.get("/api/admin/results")).status, 409);
  assert.equal(
    (await adminPost(a, "/election", { action: "close", password })).status,
    200,
  );
  const r = (await a.agent.get("/api/admin/results")).body;
  assert.deepEqual(
    r.ranking
      .slice(0, 3)
      .map(({ id, rank, votes, percent, tied }) => [
        id,
        rank,
        votes,
        percent,
        tied,
      ]),
    [
      [2, 1, 2, 40, true],
      [9, 1, 2, 40, true],
      [3, 3, 1, 20, false],
    ],
  );
});
