import { randomUUID } from "node:crypto";
import { atomic, state } from "./db.js";
import { assert } from "./security.js";

export function castVote(db, sessionHash, tableId, time) {
  return atomic(db, () => {
    assert(state(db) === "open", 409, "La votación no está abierta.");
    assert(
      Number.isInteger(tableId) &&
        db.prepare("SELECT 1 FROM offerings WHERE id=?").get(tableId),
      400,
      "Elige un equipo válido.",
    );
    const now = time ?? Date.now();
    const participant = db
      .prepare(
        `
      SELECT p.id,p.table_id,p.voted,p.disabled,p.code_hash
      FROM voter_sessions s JOIN participants p ON p.id=s.participant_id
      WHERE s.token_hash=? AND s.expires>? AND s.deadline>?
    `,
      )
      .get(sessionHash, now, now);
    assert(
      participant,
      401,
      "Tu sesión terminó. Ingresa nuevamente tu código.",
    );
    assert(
      !participant.voted && !participant.disabled && participant.code_hash,
      409,
      "El participante ya votó o no está habilitado.",
    );
    assert(
      participant.table_id !== tableId,
      403,
      "No puedes votar por tu propio equipo.",
    );
    db.prepare("INSERT INTO vote_commands VALUES(?,?,?)").run(
      participant.id,
      randomUUID(),
      tableId,
    );
    return { ok: true };
  });
}
