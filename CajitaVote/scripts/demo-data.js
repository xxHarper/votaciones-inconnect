import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { randomBytes } from "node:crypto";
import { atomic, connect, migrate } from "../server/db.js";
import { csv, issueCode, passwordHash } from "../server/security.js";

export function prepareDemo(directory, password) {
  mkdirSync(dirname(directory), { recursive: true, mode: 0o700 });
  const staging = mkdtempSync(`${directory}-init-`);
  try {
    chmodSync(staging, 0o700);
    const pepper = randomBytes(32).toString("hex");
    const db = connect(join(staging, "demo.sqlite"), "demo");
    const rows = [["id_participante", "nombre", "equipo", "codigo"]];
    try {
      migrate(db, "demo");
      atomic(db, () => {
        db.prepare("INSERT INTO admin VALUES(1,?)").run(passwordHash(password));
        const insert = db.prepare(
          "INSERT INTO participants(id,name,table_id,type) VALUES(?,?,?,?)",
        );
        for (let i = 1; i <= 18; i++) {
          const team = i <= 12 ? ((i - 1) % 6) + 1 : null;
          const id = `DEMO-${i}`;
          const name = `Participante de ejemplo ${i}`;
          insert.run(id, name, team, team ? "integrante" : "solo_votante");
          rows.push([id, name, team, issueCode(db, id, pepper)]);
        }
      });
    } finally {
      db.close();
    }
    writeFileSync(join(staging, "codigos.csv"), csv(rows), { mode: 0o600 });
    writeFileSync(
      join(staging, ".env"),
      `HOST=127.0.0.1\nPORT=3021\nCODE_PEPPER=${pepper}\nCOOKIE_SECURE=false\n`,
      { mode: 0o600 },
    );
    renameSync(staging, directory);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}
