import { codeHash } from "../server/security.js";

export function seedCode(db, { id, name, team, code, pepper }) {
  const hash = codeHash(code, pepper);
  db.prepare("INSERT INTO code_registry(hash) VALUES(?)").run(hash);
  db.prepare(
    "INSERT INTO participants(id,name,table_id,type,code_hash) VALUES(?,?,?,?,?)",
  ).run(id, name, team, team === null ? "solo_votante" : "integrante", hash);
}

export const kioskCode = (i) => `ABC2345${"ABCDEFGHJK"[i]}`;
