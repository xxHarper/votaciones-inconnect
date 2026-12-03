PRAGMA application_id=1129729876;
CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY);
CREATE TABLE installation(id INTEGER PRIMARY KEY CHECK(id=1), mode TEXT NOT NULL CHECK(mode IN ('production','demo')));
CREATE TABLE election(id INTEGER PRIMARY KEY CHECK(id=1), status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','open','closed')));
INSERT INTO election(id) VALUES(1);

CREATE TABLE offerings(
 id INTEGER PRIMARY KEY CHECK(id BETWEEN 1 AND 9999),
 name TEXT NOT NULL DEFAULT '' CHECK(length(name)<=100),
 description TEXT NOT NULL DEFAULT '' CHECK(length(description)<=600),
 gallery_version INTEGER NOT NULL DEFAULT 0 CHECK(gallery_version>=0)
);
INSERT INTO offerings(id) VALUES (1),(2),(3),(4),(5),(6);
CREATE TABLE offering_photos(
 id TEXT PRIMARY KEY, offering_id INTEGER NOT NULL REFERENCES offerings(id) ON DELETE CASCADE,
 data BLOB NOT NULL, thumbnail BLOB NOT NULL, mime TEXT NOT NULL CHECK(mime='image/webp'),
 width INTEGER, height INTEGER,
 position INTEGER NOT NULL CHECK(position BETWEEN 0 AND 4),
 is_primary INTEGER NOT NULL CHECK(is_primary IN (0,1)),
 UNIQUE(offering_id,position)
);
CREATE UNIQUE INDEX photo_primary ON offering_photos(offering_id) WHERE is_primary=1;
CREATE TRIGGER offerings_insert_locked BEFORE INSERT ON offerings WHEN (SELECT status FROM election)!='draft' BEGIN SELECT RAISE(ABORT,'Concurso iniciado'); END;
CREATE TRIGGER offerings_update_locked BEFORE UPDATE ON offerings WHEN (SELECT status FROM election)!='draft' BEGIN SELECT RAISE(ABORT,'Concurso iniciado'); END;
CREATE TRIGGER offerings_delete_locked BEFORE DELETE ON offerings WHEN (SELECT status FROM election)!='draft' BEGIN SELECT RAISE(ABORT,'Concurso iniciado'); END;
CREATE TRIGGER photos_insert_locked BEFORE INSERT ON offering_photos WHEN (SELECT status FROM election)!='draft' BEGIN SELECT RAISE(ABORT,'Concurso iniciado'); END;
CREATE TRIGGER photos_update_locked BEFORE UPDATE ON offering_photos WHEN (SELECT status FROM election)!='draft' BEGIN SELECT RAISE(ABORT,'Concurso iniciado'); END;
CREATE TRIGGER photos_delete_locked BEFORE DELETE ON offering_photos WHEN (SELECT status FROM election)!='draft' BEGIN SELECT RAISE(ABORT,'Concurso iniciado'); END;

-- Se reservan hashes de códigos emitidos o invalidados para que nunca se reutilicen.
CREATE TABLE code_registry(
 hash TEXT PRIMARY KEY CHECK(length(hash)=64),
 claimed INTEGER NOT NULL DEFAULT 0 CHECK(claimed IN(0,1))
) WITHOUT ROWID;
CREATE TABLE participants(
 id TEXT PRIMARY KEY COLLATE NOCASE NOT NULL CHECK(length(id) BETWEEN 1 AND 64 AND id NOT GLOB '*[^A-Za-z0-9_-]*'),
 name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 2 AND 120),
 table_id INTEGER REFERENCES offerings(id),
 type TEXT NOT NULL DEFAULT 'integrante' CHECK(type IN ('integrante','solo_votante')),
 code_hash TEXT UNIQUE REFERENCES code_registry(hash),
 voted INTEGER NOT NULL DEFAULT 0 CHECK(voted IN(0,1)),
 disabled INTEGER NOT NULL DEFAULT 0 CHECK(disabled IN(0,1)),
 CHECK(voted=0 OR (code_hash IS NULL AND disabled=0)),
 CHECK(disabled=0 OR code_hash IS NULL),
 CHECK((type='integrante' AND table_id IS NOT NULL) OR (type='solo_votante' AND table_id IS NULL))
);
CREATE TABLE ballots(id TEXT PRIMARY KEY, table_id INTEGER NOT NULL REFERENCES offerings(id)) WITHOUT ROWID;
CREATE TABLE admin(id INTEGER PRIMARY KEY CHECK(id=1), password_hash TEXT NOT NULL);
CREATE TABLE admin_sessions(token_hash TEXT PRIMARY KEY, csrf TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE voter_sessions(token_hash TEXT PRIMARY KEY, participant_id TEXT NOT NULL REFERENCES participants(id), expires INTEGER NOT NULL, deadline INTEGER NOT NULL);
CREATE INDEX voter_participant ON voter_sessions(participant_id);
CREATE TABLE audit(id INTEGER PRIMARY KEY, action TEXT NOT NULL, subject TEXT, occurred_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);

-- La orden existe solo dentro de la sentencia del voto. Se consume antes del COMMIT.
CREATE TABLE vote_commands(
 participant_id TEXT PRIMARY KEY REFERENCES participants(id),
 ballot_id TEXT NOT NULL, table_id INTEGER NOT NULL REFERENCES offerings(id)
) WITHOUT ROWID;
CREATE TRIGGER vote_command_validate BEFORE INSERT ON vote_commands BEGIN
 SELECT CASE WHEN (SELECT status FROM election)!='open' OR NOT EXISTS(
   SELECT 1 FROM participants WHERE id=NEW.participant_id AND voted=0 AND disabled=0 AND code_hash IS NOT NULL
 ) THEN RAISE(ABORT,'Participante no habilitado') END;
 SELECT CASE WHEN EXISTS(
   SELECT 1 FROM participants WHERE id=NEW.participant_id AND table_id=NEW.table_id
 ) THEN RAISE(ABORT,'Voto propio') END;
END;
CREATE TRIGGER vote_command_apply AFTER INSERT ON vote_commands BEGIN
 UPDATE participants SET voted=1,code_hash=NULL WHERE id=NEW.participant_id;
 INSERT INTO ballots(id,table_id) VALUES(NEW.ballot_id,NEW.table_id);
 DELETE FROM vote_commands WHERE participant_id=NEW.participant_id;
END;
CREATE TRIGGER ballot_only_from_vote BEFORE INSERT ON ballots WHEN NOT EXISTS(
 SELECT 1 FROM vote_commands WHERE ballot_id=NEW.id AND table_id=NEW.table_id
) BEGIN SELECT RAISE(ABORT,'Papeleta sin orden de voto'); END;
CREATE TRIGGER ballot_no_update BEFORE UPDATE ON ballots BEGIN SELECT RAISE(ABORT,'Voto definitivo'); END;
CREATE TRIGGER ballot_no_delete BEFORE DELETE ON ballots BEGIN SELECT RAISE(ABORT,'Voto definitivo'); END;
CREATE TRIGGER participant_insert BEFORE INSERT ON participants
 WHEN NEW.voted!=0 OR (SELECT status FROM election)='closed'
 BEGIN SELECT RAISE(ABORT,'Alta no permitida'); END;
CREATE TRIGGER participant_no_delete BEFORE DELETE ON participants BEGIN SELECT RAISE(ABORT,'No se eliminan participantes'); END;
CREATE TRIGGER participant_update BEFORE UPDATE ON participants
 WHEN OLD.voted=1 OR NEW.disabled<OLD.disabled OR NEW.id IS NOT OLD.id OR (SELECT status FROM election)='closed'
 BEGIN SELECT RAISE(ABORT,'Registro protegido'); END;
CREATE TRIGGER participant_cast BEFORE UPDATE OF voted ON participants WHEN NEW.voted!=OLD.voted AND NOT EXISTS(
 SELECT 1 FROM vote_commands WHERE participant_id=OLD.id
) BEGIN SELECT RAISE(ABORT,'Cambio de voto no permitido'); END;
CREATE TRIGGER participant_code_insert AFTER INSERT ON participants WHEN NEW.code_hash IS NOT NULL
 BEGIN
  UPDATE code_registry SET claimed=1 WHERE hash=NEW.code_hash AND claimed=0;
  SELECT CASE WHEN changes()!=1 THEN RAISE(ABORT,'Codigo ya emitido') END;
 END;
CREATE TRIGGER participant_code_update AFTER UPDATE OF code_hash ON participants
 WHEN NEW.code_hash IS NOT NULL AND NEW.code_hash IS NOT OLD.code_hash
 BEGIN
  UPDATE code_registry SET claimed=1 WHERE hash=NEW.code_hash AND claimed=0;
  SELECT CASE WHEN changes()!=1 THEN RAISE(ABORT,'Codigo ya emitido') END;
 END;
CREATE TRIGGER participant_assignment AFTER UPDATE OF type,table_id,disabled ON participants
 WHEN NEW.type IS NOT OLD.type OR NEW.table_id IS NOT OLD.table_id OR NEW.disabled!=OLD.disabled
 BEGIN
  UPDATE participants SET code_hash=NULL WHERE id=NEW.id AND code_hash IS NOT NULL;
  DELETE FROM voter_sessions WHERE participant_id=NEW.id;
 END;
CREATE TRIGGER participant_sessions AFTER UPDATE OF code_hash,voted ON participants
 WHEN NEW.code_hash IS NOT OLD.code_hash OR NEW.voted!=OLD.voted
 BEGIN DELETE FROM voter_sessions WHERE participant_id=NEW.id; END;

CREATE TRIGGER election_one_way BEFORE UPDATE OF status ON election WHEN NOT (
 (OLD.status='draft' AND NEW.status='open' AND (SELECT COUNT(*) FROM offerings)>=2
  AND EXISTS(SELECT 1 FROM participants WHERE disabled=0)
  AND NOT EXISTS(SELECT 1 FROM participants WHERE disabled=0 AND code_hash IS NULL))
 OR (OLD.status='open' AND NEW.status='closed')
) BEGIN SELECT RAISE(ABORT,'Transicion invalida'); END;
CREATE TRIGGER election_no_delete BEFORE DELETE ON election BEGIN SELECT RAISE(ABORT,'Concurso protegido'); END;
CREATE TRIGGER election_revoke AFTER UPDATE OF status ON election WHEN NEW.status='closed'
 BEGIN DELETE FROM voter_sessions; END;
INSERT INTO schema_migrations VALUES(1);
