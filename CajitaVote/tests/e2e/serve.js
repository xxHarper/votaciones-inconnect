import { once } from "node:events";
import { connect, migrate } from "../../server/db.js";
import { createApp } from "../../server/app.js";
import { passwordHash } from "../../server/security.js";
import { kioskCode, seedCode } from "../fixture-code.js";

export default async function setup() {
  const pepper = "e".repeat(64);
  const password = passwordHash("Solo-Pruebas-E2E-Seguras");
  const instances = [];
  async function start(open = false) {
    const db = connect(":memory:");
    migrate(db);
    db.prepare("INSERT INTO admin VALUES(1,?)").run(password);
    if (open) {
      for (let i = 0; i < 10; i++) {
        seedCode(db, {
          id: `E2E${i}`,
          name: `Persona de prueba ${i}`,
          team: (i % 6) + 1,
          code: kioskCode(i),
          pepper,
        });
      }
      db.exec("UPDATE election SET status='open'");
    }
    const app = createApp(db, {
      pepper,
      testLimits: true,
      ...(open ? { voterIdleSeconds: 4, voterMaxSeconds: 60 } : {}),
    });
    const server = app.listen(0, "127.0.0.1");
    instances.push({ db, server });
    await once(server, "listening");
    return `http://127.0.0.1:${server.address().port}`;
  }
  async function stop() {
    await Promise.all(
      instances.map(async ({ db, server }) => {
        await new Promise((resolve) => {
          server.close(resolve);
          server.closeAllConnections();
        });
        db.close();
      }),
    );
  }
  try {
    process.env.CAJITAVOTE_E2E_OPEN = await start(true);
    process.env.CAJITAVOTE_E2E_DRAFT = await start();
    process.env.CAJITAVOTE_E2E_GALLERY = await start();
    return stop;
  } catch (error) {
    await stop();
    throw error;
  }
}
