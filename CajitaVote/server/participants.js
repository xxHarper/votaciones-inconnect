import { parse } from "csv-parse/sync";
import { assert, exact, digest } from "./security.js";

export const CSV_HEADERS = ["id_participante", "nombre", "equipo", "tipo"];
export const idKey = (id) => id.toLowerCase();
export const nameKey = (name) =>
  name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("es")
    .replace(/\s+/g, " ")
    .trim();

export function validateParticipant(r, teamIds) {
  exact(r, ["id", "name", "tableId", "type"]);
  assert(
    typeof r.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(r.id),
    400,
    "Identificador inválido (1–64 letras sin acentos, números, guion o guion bajo).",
  );
  assert(
    typeof r.name === "string" &&
      r.name.trim().length >= 2 &&
      r.name.length <= 120 &&
      !/[\x00-\x1f]/.test(r.name),
    400,
    "Nombre inválido (2–120 caracteres).",
  );
  assert(
    ["integrante", "solo_votante"].includes(r.type),
    400,
    "Tipo inválido. Usa integrante o solo_votante.",
  );
  assert(
    r.type === "solo_votante"
      ? r.tableId === null
      : Number.isInteger(r.tableId) && teamIds.has(r.tableId),
    400,
    r.type === "solo_votante"
      ? "Deja vacío el equipo de una persona solo votante."
      : "Elige un equipo existente para el integrante.",
  );
  return { ...r, name: r.name.trim().normalize("NFC") };
}

export function listTeamIds(db) {
  return new Set(
    db
      .prepare("SELECT id FROM offerings ORDER BY id")
      .all()
      .map(({ id }) => id),
  );
}

export function parseParticipantsCSV(content) {
  assert(
    typeof content === "string" &&
      Buffer.byteLength(content, "utf8") <= 1000000,
    400,
    "CSV requerido, hasta 1 MB.",
  );
  let rows;
  try {
    rows = parse(content, {
      bom: true,
      skip_empty_lines: true,
      trim: true,
      max_record_size: 10000,
      record_delimiter: ["\r\n", "\n", "\r"],
      columns(headers) {
        assert(
          headers.length === CSV_HEADERS.length &&
            CSV_HEADERS.every((k) => headers.includes(k)),
          400,
          "Encabezados esperados: id_participante,nombre,equipo,tipo.",
        );
        return headers;
      },
    });
  } catch (error) {
    if (error.status) throw error;
    assert(false, 400, "CSV mal formado.");
  }
  assert(
    rows.length > 0 && rows.length <= 10000,
    400,
    "Importa entre 1 y 10000 participantes.",
  );
  return rows;
}

export function planImport(db, parsed) {
  const teams = listTeamIds(db);
  const stored = db
    .prepare("SELECT id,name,table_id,type FROM participants")
    .all();
  const existing = new Map(stored.map((p) => [idKey(p.id), p]));
  const ids = new Set();
  const names = new Map();
  const addName = ({ id, name }) => {
    const key = nameKey(name);
    if (!names.has(key)) names.set(key, new Map());
    names.get(key).set(idKey(id), id);
  };
  stored.forEach(addName);
  const rows = parsed.map((r, index) => {
    try {
      const row = validateParticipant(
        {
          id: r.id_participante,
          name: r.nombre,
          tableId:
            r.equipo === ""
              ? null
              : /^[0-9]{1,4}$/.test(r.equipo)
                ? Number(r.equipo)
                : 0,
          type: r.tipo,
        },
        teams,
      );
      const key = idKey(row.id);
      assert(
        !ids.has(key),
        409,
        `Identificador duplicado en el archivo: ${row.id}`,
      );
      ids.add(key);
      const p = existing.get(key);
      const same =
        p &&
        p.name === row.name &&
        p.table_id === row.tableId &&
        p.type === row.type;
      if (!p) addName(row);
      return { ...row, status: !p ? "new" : same ? "existing" : "conflict" };
    } catch (error) {
      error.message = `Fila ${index + 2}: ${error.message}`;
      throw error;
    }
  });
  const totals = new Map();
  const summary = {
    total: rows.length,
    new: 0,
    existing: 0,
    conflicts: 0,
    duplicates: 0,
  };
  for (const row of rows) {
    summary[row.status === "conflict" ? "conflicts" : row.status]++;
    totals.set(row.tableId, (totals.get(row.tableId) || 0) + 1);
    row.possibleDuplicate =
      row.status === "new" && names.get(nameKey(row.name)).size > 1;
    if (row.possibleDuplicate) summary.duplicates++;
  }
  const batchHash = digest(JSON.stringify(parsed));
  return {
    rows,
    summary,
    distribution: {
      tables: [...teams].map((id) => ({ id, total: totals.get(id) || 0 })),
      solo: totals.get(null) || 0,
    },
    previewHash: `${batchHash}.${digest(JSON.stringify({ rows, teams: [...teams] }))}`,
  };
}

export function matchesPreview(plan, received) {
  if (received === plan.previewHash) return true;
  // Reintentar un lote completo ya aplicado no cambia registros ni emite códigos.
  return (
    plan.summary.existing === plan.summary.total &&
    typeof received === "string" &&
    /^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(received) &&
    received.slice(0, 64) === plan.previewHash.slice(0, 64)
  );
}

export function checkName(db, person, allowDuplicateName) {
  if (allowDuplicateName === true) return;
  const matches = db
    .prepare("SELECT id,name FROM participants")
    .all()
    .filter(
      (p) =>
        idKey(p.id) !== idKey(person.id) &&
        nameKey(p.name) === nameKey(person.name),
    );
  assert(
    !matches.length,
    409,
    `Posible duplicado (ID ${matches
      .slice(0, 5)
      .map((p) => p.id)
      .join(", ")}). Confirma solo si son personas distintas.`,
  );
}

export function insertParticipant(db, p) {
  db.prepare(
    "INSERT INTO participants(id,name,table_id,type) VALUES(?,?,?,?)",
  ).run(p.id, p.name, p.tableId, p.type);
}
