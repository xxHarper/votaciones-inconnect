import React, { useEffect, useRef, useState } from "react";
import {
  Gift,
  LockKeyhole,
  Check,
  ShieldCheck,
  LogOut,
  Users,
  LayoutDashboard,
  Image,
  Trophy,
  Download,
  Upload,
  Plus,
  KeyRound,
  X,
  CheckCircle2,
  Clock3,
  RefreshCw,
  Monitor,
  Copy,
  Trash2,
} from "lucide-react";
import { request, save } from "./api";
import {
  statusLabel,
  Header,
  Footer,
  ErrorBox,
  Modal,
  Offering,
  teamName,
} from "./components";
import GalleryEditor, { galleryPayload } from "./GalleryEditor";
import ImportPreview from "./ImportPreview";
import { Projection, Ranking } from "./Results";

const projection = location.pathname === "/admin/resultados";
const fold = (value) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function OneTimeCode({ item, close }) {
  const input = useRef(null);
  const [feedback, setFeedback] = useState("");
  async function copy() {
    try {
      if (navigator.clipboard?.writeText)
        await navigator.clipboard.writeText(item.code);
      else {
        input.current.select();
        if (!document.execCommand("copy"))
          throw new Error("Portapapeles no disponible");
      }
      setFeedback("Código copiado.");
    } catch {
      input.current.select();
      setFeedback("Código seleccionado. Usa Ctrl+C para copiarlo.");
    }
  }
  return (
    <Modal title="Código personal" onClose={close}>
      <p>
        Entrega el código a <strong>{item.name}</strong> ({item.id}). Se muestra
        por única vez.
      </p>
      <label>
        Código de participación
        <input
          ref={input}
          className="one-time-code"
          value={item.code}
          readOnly
          autoComplete="off"
        />
      </label>
      <p className="copy-feedback" role="status">
        {feedback}
      </p>
      <div className="button-row">
        <button className="secondary" onClick={close}>
          Cerrar
        </button>
        <button className="primary" onClick={copy}>
          <Copy size={17} /> Copiar código
        </button>
      </div>
    </Modal>
  );
}

export default function Admin() {
  const [csrf, setCsrf] = useState(null),
    [loading, setLoading] = useState(true),
    [data, setData] = useState(null),
    [results, setResults] = useState(null),
    [tab, setTab] = useState("overview"),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [password, setPassword] = useState(""),
    [busy, setBusy] = useState(false),
    [modal, setModal] = useState(null),
    [search, setSearch] = useState(""),
    [filter, setFilter] = useState("all"),
    [teamFilter, setTeamFilter] = useState("all"),
    [oneTimeCode, setOneTimeCode] = useState(null),
    [logs, setLogs] = useState([]);
  const [importPreview, setImportPreview] = useState(null),
    [participantType, setParticipantType] = useState("integrante");
  const galleryRef = useRef([]);
  const api = (p, o = {}) => request(`/admin${p}`, { csrf, ...o });
  async function refresh() {
    try {
      const d = await api("/dashboard");
      setData(d);
      if (d.status === "closed") setResults(await api("/results"));
    } catch (e) {
      if (e.status === 401) {
        setCsrf(null);
        setData(null);
        setResults(null);
        setModal(null);
        setOneTimeCode(null);
      } else setError(e.message);
    }
  }
  useEffect(() => {
    api("/session")
      .then((d) => setCsrf(d.csrf))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    if (csrf) {
      refresh();
      const t = setInterval(refresh, 15000);
      return () => clearInterval(t);
    }
  }, [csrf]);
  useEffect(() => {
    if (tab === "audit" && csrf)
      api("/audit")
        .then(setLogs)
        .catch((e) => setError(e.message));
  }, [tab, csrf]);
  async function login(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const p = password;
    setPassword("");
    try {
      const d = await api("/login", { method: "POST", body: { password: p } });
      setCsrf(d.csrf);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    try {
      await api("/logout", { method: "POST", body: {} });
      setCsrf(null);
      setData(null);
      setResults(null);
      setError("");
      setNotice("");
      setModal(null);
      setOneTimeCode(null);
    } catch (e) {
      setError(e.message);
    }
  }
  async function submitAction(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const f = new FormData(e.currentTarget),
      p = f.get("password");
    try {
      if (modal.type === "add" || modal.type === "edit") {
        const r = await api(
          modal.type === "add"
            ? "/participants"
            : `/participants/${encodeURIComponent(modal.p.id)}`,
          {
            method: modal.type === "add" ? "POST" : "PUT",
            body: {
              ...(modal.type === "add"
                ? { id: f.get("id").trim(), issueCode: f.has("issueCode") }
                : {}),
              name: f.get("name"),
              allowDuplicateName: f.has("allowDuplicateName"),
              type: f.get("type"),
              tableId:
                f.get("type") === "solo_votante"
                  ? null
                  : Number(f.get("tableId")),
            },
          },
        );
        if (r.code)
          setOneTimeCode({
            id: r.id,
            code: r.code,
            name: f.get("name").trim(),
          });
        setNotice(
          modal.type === "add"
            ? "Participante registrado."
            : "Participante actualizado.",
        );
      } else if (modal.type === "import") {
        if (!importPreview) {
          const file = f.get("csv");
          if (!file || file.size > 1000000)
            throw new Error("Selecciona un CSV de hasta 1 MB.");
          let csv;
          try {
            csv = new TextDecoder("utf-8", { fatal: true }).decode(
              await file.arrayBuffer(),
            );
          } catch {
            throw new Error(
              "Guarda el archivo en UTF-8 y vuelve a seleccionarlo.",
            );
          }
          const plan = await api("/participants/import/preview", {
            method: "POST",
            body: { csv },
          });
          setImportPreview({ csv, plan });
          return;
        }
        const r = await api("/participants/import", {
          method: "POST",
          body: {
            csv: importPreview.csv,
            previewHash: importPreview.plan.previewHash,
            allowDuplicateName: f.has("allowDuplicateName"),
            issueCodes: f.has("issueCodes"),
          },
        });
        if (r.codes)
          save(
            new Blob([r.codes], { type: "text/csv;charset=utf-8" }),
            "codigos-entrega-unica.csv",
          );
        setNotice(
          `${r.count} altas y ${r.skipped} registros existentes omitidos.${r.codes ? " Códigos nuevos descargados." : ""}`,
        );
        setImportPreview(null);
      } else if (modal.type === "codes") {
        const b = await api("/codes/export", {
          method: "POST",
          body: { password: p },
          download: true,
        });
        save(b, "codigos-entrega-unica.csv");
        setNotice(
          "Códigos exportados. Guárdalos y entrégalos individualmente; no pueden volver a descargarse.",
        );
      } else if (modal.type === "regenerate") {
        const b = await api("/codes/regenerate", {
          method: "POST",
          body: {
            id: modal.p.id,
            confirmation: f.get("confirmation"),
            password: p,
          },
          download: true,
        });
        save(b, "codigo-regenerado.csv");
        setNotice(
          "Nuevo código exportado. El anterior y sus sesiones quedaron invalidados.",
        );
      } else if (modal.type === "issue") {
        const r = await api("/codes/issue", {
          method: "POST",
          body: { id: modal.p.id },
        });
        setOneTimeCode({ ...r, name: modal.p.name });
      } else if (modal.type === "disable") {
        await api(`/participants/${encodeURIComponent(modal.p.id)}/disable`, {
          method: "POST",
          body: {},
        });
        setNotice("Participante deshabilitado.");
      } else if (modal.type === "teamAdd") {
        const r = await api("/offerings", {
          method: "POST",
          body: { id: Number(f.get("teamId")) },
        });
        setNotice(`Equipo ${r.id} agregado.`);
      } else if (modal.type === "teamRemove") {
        await api(`/offerings/${modal.o.id}`, { method: "DELETE" });
        setTeamFilter("all");
        setNotice(`Equipo ${modal.o.id} retirado.`);
      } else if (modal.type === "open" || modal.type === "close") {
        await api("/election", {
          method: "POST",
          body: { action: modal.type, password: p },
        });
        setNotice(
          modal.type === "open"
            ? "La votación está abierta."
            : "La votación se cerró definitivamente.",
        );
      } else if (modal.type === "offering") {
        await api(`/offerings/${modal.o.id}/gallery`, {
          method: "PUT",
          body: galleryPayload(
            galleryRef.current,
            f.get("name"),
            f.get("description"),
            modal.o.galleryVersion,
          ),
          file: true,
        });
        setNotice("Equipo actualizado.");
      }
      setModal(null);
      await refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const p = data?.participation;
  const participants =
    data?.participants.filter(
      (p) =>
        fold(`${p.id} ${p.name}`).includes(fold(search.trim())) &&
        (teamFilter === "all" ||
          (teamFilter === "solo"
            ? p.tableId === null
            : p.tableId === Number(teamFilter))) &&
        (filter === "all" ||
          (filter === "voted" && p.voted) ||
          (filter === "pending" && !p.voted && !p.disabled) ||
          (filter === "no-code" && !p.voted && !p.disabled && !p.enabled) ||
          (filter === "disabled" && p.disabled)),
    ) || [];
  if (loading) return <div className="loading">Preparando panel…</div>;
  if (!csrf)
    return (
      <div className="app-shell">
        <Header />
        <main className="admin-login">
          <section className="access-card">
            <span className="round-icon">
              <LockKeyhole />
            </span>
            <span className="eyebrow orange">ACCESO RESTRINGIDO</span>
            <h1>Administración</h1>
            <p>Gestiona el concurso interno de INCONNECT.</p>
            <form onSubmit={login}>
              <label htmlFor="admin-password">Contraseña administrativa</label>
              <input
                id="admin-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
                maxLength={256}
              />
              <ErrorBox message={error} />
              <button className="primary" disabled={busy}>
                {busy ? "Verificando…" : "Entrar al panel"}
              </button>
            </form>
            <a className="back-link" href="/">
              Volver a la estación de votación
            </a>
          </section>
        </main>
        <Footer />
      </div>
    );
  if (projection)
    return <Projection status={data?.status} results={results} error={error} />;
  return (
    <div className="admin-shell">
      <Header status={data?.status}>
        <button className="icon" onClick={logout} title="Cerrar sesión">
          <LogOut size={19} />
        </button>
      </Header>
      <div className="admin-layout">
        <aside>
          <span className="eyebrow">ADMINISTRACIÓN</span>
          {[
            ["overview", "Resumen", LayoutDashboard],
            ["participants", "Participantes", Users],
            ["offerings", "Equipos", Image],
            ["results", "Resultados", Trophy],
            ["audit", "Actividad", ShieldCheck],
          ].map(([id, label, Icon]) => (
            <button
              key={id}
              className={tab === id ? "active" : ""}
              onClick={() => {
                setTab(id);
                setError("");
              }}
            >
              <Icon size={19} />
              {label}
              {id === "participants" && <small>{p?.total || 0}</small>}
            </button>
          ))}
          <div className="sidebar-note">
            <ShieldCheck size={24} />
            <strong>El voto es secreto.</strong>
            <p>Este panel nunca relaciona una persona con su elección.</p>
          </div>
          <a href="/" target="_blank" rel="noreferrer">
            <Monitor size={16} /> Abrir estación
          </a>
        </aside>
        <main className="admin-main">
          <div className="section-heading">
            <div>
              <span className="eyebrow orange">
                CONCURSO NAVIDEÑO DE CAJITAS 2026
              </span>
              <h1>
                {
                  {
                    overview: "Resumen del concurso",
                    participants: "Participantes",
                    offerings: "Equipos y galerías",
                    results: "Resultados",
                    audit: "Actividad administrativa",
                  }[tab]
                }
              </h1>
              <p>
                {
                  {
                    overview:
                      "Consulta la participación y controla la apertura y el cierre.",
                    participants:
                      "Gestiona registros y códigos de acceso individuales.",
                    offerings:
                      "Configura los equipos candidatos y sus fotografías antes de abrir.",
                    results:
                      "El conteo se revela únicamente al cerrar las votaciones.",
                    audit:
                      "Registro de operaciones sin elecciones individuales.",
                  }[tab]
                }
              </p>
            </div>
            <button className="icon" title="Actualizar" onClick={refresh}>
              <RefreshCw size={19} />
            </button>
          </div>
          <ErrorBox message={!modal && error} />
          {notice && (
            <div className="notice" role="status">
              <CheckCircle2 size={18} />
              {notice}
              <button
                className="icon"
                onClick={() => setNotice("")}
                aria-label="Cerrar aviso"
              >
                <X size={15} />
              </button>
            </div>
          )}
          {!data ? (
            <p>Cargando datos…</p>
          ) : (
            <>
              {tab === "overview" && (
                <>
                  <div className="stats">
                    <Stat
                      icon={Users}
                      label="Integrantes"
                      value={p.total - p.solo.total}
                    />
                    <Stat
                      icon={Users}
                      label="Solo votantes"
                      value={p.solo.total}
                    />
                    <Stat
                      icon={Users}
                      label="Participantes habilitados"
                      value={p.enabled}
                    />
                    <Stat
                      icon={CheckCircle2}
                      label="Votos emitidos"
                      value={p.voted}
                    />
                    <Stat
                      icon={Clock3}
                      label="Pendientes de votar"
                      value={p.pending}
                    />
                    <Stat
                      icon={Gift}
                      label="Participación total"
                      value={`${p.percent}%`}
                    />
                  </div>
                  <div className="overview-grid">
                    <section className="panel">
                      <div className="panel-title">
                        <h2>Participación por equipo</h2>
                      </div>
                      {p.tables.map((t) => (
                        <div className="progress-row" key={t.id}>
                          <span className="table-number">{t.id}</span>
                          <div>
                            <div>
                              <strong>{teamName(t)}</strong>
                              <span>
                                {t.voted} de {t.total} participaron
                              </span>
                            </div>
                            <progress value={t.voted} max={t.total || 1} />
                          </div>
                          <b>
                            {t.total
                              ? Math.round((100 * t.voted) / t.total)
                              : 0}
                            %
                          </b>
                        </div>
                      ))}
                      <div className="progress-row solo-participation">
                        <span className="table-number">SV</span>
                        <div>
                          <div>
                            <strong>Solo votantes</strong>
                            <span>
                              {p.solo.voted} de {p.solo.total} participaron
                            </span>
                          </div>
                          <progress
                            value={p.solo.voted}
                            max={p.solo.total || 1}
                          />
                        </div>
                        <b>
                          {p.solo.total
                            ? Math.round((100 * p.solo.voted) / p.solo.total)
                            : 0}
                          %
                        </b>
                      </div>
                    </section>
                    <section className="panel election-control">
                      <Gift size={40} />
                      <span className={`status ${data.status}`}>
                        <i />
                        {statusLabel[data.status]}
                      </span>
                      <h2>
                        {data.status === "draft"
                          ? "Preparación"
                          : data.status === "open"
                            ? "El concurso está en curso"
                            : "Votación finalizada"}
                      </h2>
                      <p>
                        {data.status === "draft"
                          ? "Registra participantes, entrega sus códigos y configura los equipos antes de abrir."
                          : data.status === "open"
                            ? "Puedes gestionar participantes pendientes mientras se reciben votos."
                            : "Consulta el ranking, los porcentajes y los empates en Resultados."}
                      </p>
                      {data.status !== "closed" ? (
                        <button
                          className={
                            data.status === "open" ? "danger" : "primary"
                          }
                          onClick={() => {
                            setError("");
                            setModal({
                              type: data.status === "draft" ? "open" : "close",
                            });
                          }}
                        >
                          {data.status === "draft"
                            ? "Abrir votación"
                            : "Cerrar votación"}
                        </button>
                      ) : (
                        <button
                          className="primary"
                          onClick={() => setTab("results")}
                        >
                          Ver resultados
                          <Trophy size={18} />
                        </button>
                      )}
                    </section>
                  </div>
                </>
              )}
              {tab === "participants" && (
                <>
                  <div className="toolbar">
                    <div>
                      <input
                        aria-label="Buscar participante"
                        placeholder="Buscar nombre o identificador…"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                      />
                      <select
                        aria-label="Filtrar participantes"
                        value={filter}
                        onChange={(e) => setFilter(e.target.value)}
                      >
                        <option value="all">Todos los estados</option>
                        <option value="pending">Pendientes de votar</option>
                        <option value="voted">Ya votaron</option>
                        <option value="no-code">Sin código emitido</option>
                        <option value="disabled">Deshabilitados</option>
                      </select>
                      <select
                        aria-label="Filtrar por equipo"
                        value={teamFilter}
                        onChange={(e) => setTeamFilter(e.target.value)}
                      >
                        <option value="all">Todos los equipos</option>
                        <option value="solo">Sin equipo · solo votantes</option>
                        {data.offerings.map((o) => (
                          <option key={o.id} value={o.id}>
                            {teamName(o)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      {data.status !== "closed" && (
                        <>
                          <button
                            className="secondary"
                            onClick={() => {
                              setError("");
                              setImportPreview(null);
                              setModal({ type: "import" });
                            }}
                          >
                            <Upload size={16} />
                            Importar CSV
                          </button>
                          <button
                            className="secondary"
                            onClick={() => {
                              setError("");
                              setParticipantType("integrante");
                              setModal({ type: "add" });
                            }}
                          >
                            <Plus size={16} />
                            Alta individual
                          </button>
                          <button
                            className="primary"
                            onClick={() => {
                              setError("");
                              setModal({ type: "codes" });
                            }}
                            disabled={!p.withoutCode}
                          >
                            <Download size={16} />
                            Emitir códigos
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="panel table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Participante</th>
                          <th>Identificador</th>
                          <th>Tipo</th>
                          <th>Equipo</th>
                          <th>Estado</th>
                          <th>Acciones</th>
                        </tr>
                      </thead>
                      <tbody>
                        {participants.map((p) => (
                          <tr key={p.id}>
                            <td>
                              <strong>{p.name}</strong>
                            </td>
                            <td>{p.id}</td>
                            <td>
                              {p.type === "solo_votante"
                                ? "Solo votante"
                                : "Integrante"}
                            </td>
                            <td>
                              {p.tableId === null ? (
                                <span>Sin equipo</span>
                              ) : (
                                <span className="table-number">
                                  {p.tableId}
                                </span>
                              )}
                            </td>
                            <td>
                              <span
                                className={`participant-status ${p.voted ? "done" : p.enabled ? "pending" : "disabled"}`}
                              >
                                {p.voted
                                  ? "Ya votó"
                                  : p.disabled
                                    ? "Deshabilitado"
                                    : p.enabled
                                      ? "Habilitado · pendiente"
                                      : "Sin código"}
                              </span>
                            </td>
                            <td className="participant-actions">
                              {!p.voted && data.status !== "closed" && (
                                <button
                                  className="text-button edit-participant"
                                  onClick={() => {
                                    setError("");
                                    setParticipantType(p.type);
                                    setModal({ type: "edit", p });
                                  }}
                                >
                                  Editar participante
                                </button>
                              )}
                              {!p.voted &&
                                !p.disabled &&
                                data.status !== "closed" && (
                                  <>
                                    <button
                                      className="text-button"
                                      onClick={() => {
                                        setError("");
                                        setModal({
                                          type: p.enabled
                                            ? "regenerate"
                                            : "issue",
                                          p,
                                        });
                                      }}
                                    >
                                      <KeyRound size={15} />
                                      {p.enabled
                                        ? "Regenerar código"
                                        : "Generar código"}
                                    </button>
                                    <button
                                      className="text-button"
                                      onClick={() => {
                                        setError("");
                                        setModal({ type: "disable", p });
                                      }}
                                    >
                                      Deshabilitar
                                    </button>
                                  </>
                                )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!participants.length && (
                      <div className="empty">
                        <Users />
                        <h3>No hay participantes en esta vista</h3>
                        <p>Ajusta los filtros o registra participantes.</p>
                      </div>
                    )}
                  </div>
                  <p className="help">
                    Los códigos se exportan una sola vez. Su contenido nunca se
                    conserva en la base de datos.
                  </p>
                </>
              )}
              {tab === "offerings" && (
                <>
                  {data.status === "draft" && (
                    <div className="toolbar">
                      <button
                        className="primary"
                        onClick={() => {
                          setError("");
                          setModal({ type: "teamAdd" });
                        }}
                      >
                        <Plus size={17} /> Agregar equipo
                      </button>
                    </div>
                  )}
                  <div className="offering-grid admin-offerings">
                    {data.offerings.map((o) => (
                      <div key={o.id}>
                        <Offering o={o} preview />
                        {data.status === "draft" && (
                          <div className="team-actions">
                            <button
                              className="secondary full"
                              onClick={() => {
                                setError("");
                                setModal({ type: "offering", o });
                              }}
                            >
                              Editar equipo <Image size={16} />
                            </button>
                            <button
                              className="icon"
                              aria-label={`Retirar equipo ${o.id}`}
                              onClick={() => {
                                setError("");
                                setModal({ type: "teamRemove", o });
                              }}
                            >
                              <Trash2 size={17} />
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                  {data.status !== "draft" && (
                    <p className="help">
                      <LockKeyhole size={16} /> Los equipos y las fotos quedaron
                      fijados al abrir la votación.
                    </p>
                  )}
                </>
              )}
              {tab === "results" &&
                (data.status !== "closed" ? (
                  <section className="panel empty result-locked">
                    <LockKeyhole size={42} />
                    <h2>Resultados disponibles al cierre</h2>
                    <p>
                      Consulta la participación en Resumen mientras la votación
                      está abierta.
                    </p>
                  </section>
                ) : (
                  results && (
                    <>
                      <div className="results-intro">
                        <span>
                          <Trophy size={25} /> {results.participation.voted}{" "}
                          votos · {results.participation.total} participantes ·{" "}
                          {results.participation.percent}% de participación
                        </span>
                        <div className="result-actions">
                          <a
                            className="secondary"
                            href="/admin/resultados"
                            target="_blank"
                            rel="noreferrer"
                          >
                            <Monitor size={17} /> Proyectar resultados
                          </a>
                          <button
                            className="primary"
                            onClick={async () => {
                              try {
                                save(
                                  await api("/results.csv", { download: true }),
                                  "resultados-cajitavote.csv",
                                );
                              } catch (e) {
                                setError(e.message);
                              }
                            }}
                          >
                            <Download size={16} />
                            Exportar resultados
                          </button>
                        </div>
                      </div>
                      <Ranking results={results} />
                    </>
                  )
                ))}
              {tab === "audit" && (
                <div className="panel table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Fecha UTC</th>
                        <th>Operación</th>
                        <th>Referencia administrativa</th>
                      </tr>
                    </thead>
                    <tbody>
                      {logs.map((r, i) => (
                        <tr key={i}>
                          <td>{r.occurred_at}</td>
                          <td>
                            {{
                              admin_login: "Inicio administrativo",
                              admin_setup: "Configuración de administrador",
                              admin_reset:
                                "Cambio de contraseña administrativa",
                              participant_added: "Alta de participante",
                              participant_updated:
                                "Actualización de participante",
                              participants_imported:
                                "Importación de participantes",
                              codes_issued: "Emisión de códigos",
                              code_issued: "Emisión de código individual",
                              code_regenerated: "Regeneración de código",
                              participant_disabled: "Baja de participante",
                              offering_updated: "Actualización de equipo",
                              offering_added: "Alta de equipo",
                              offering_removed: "Retiro de equipo",
                              election_open: "Apertura",
                              election_close: "Cierre",
                            }[r.action] || r.action}
                          </td>
                          <td>{r.subject || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </main>
      </div>
      <Footer />
      {oneTimeCode && (
        <OneTimeCode item={oneTimeCode} close={() => setOneTimeCode(null)} />
      )}
      {modal && (
        <Modal
          title={
            {
              add: "Alta de participante",
              edit: "Editar participante",
              import: "Importar participantes",
              codes: "Exportación única de códigos",
              regenerate: "Regenerar código personal",
              issue: "Generar código personal",
              disable: "Deshabilitar participante",
              open: "Abrir la votación",
              close: "Cerrar definitivamente la votación",
              offering: `Editar equipo ${modal.o?.id}`,
              teamAdd: "Agregar equipo",
              teamRemove: `Retirar equipo ${modal.o?.id}`,
            }[modal.type]
          }
          onClose={() => !busy && setModal(null)}
          wide={["import", "offering"].includes(modal.type)}
        >
          <form onSubmit={submitAction} autoComplete="off">
            {(modal.type === "add" || modal.type === "edit") && (
              <>
                <label>
                  {modal.type === "add"
                    ? "Identificador único (opcional)"
                    : "Identificador único"}
                  <input
                    name="id"
                    maxLength={64}
                    defaultValue={modal.p?.id}
                    readOnly={modal.type === "edit"}
                  />
                </label>
                <label>
                  Nombre completo
                  <input
                    name="name"
                    required
                    minLength={2}
                    maxLength={120}
                    defaultValue={modal.p?.name}
                  />
                </label>
                <label>
                  Tipo de participante
                  <select
                    name="type"
                    value={participantType}
                    onChange={(e) => setParticipantType(e.target.value)}
                  >
                    <option value="integrante">Integrante</option>
                    <option value="solo_votante">
                      Solo votante (sin equipo)
                    </option>
                  </select>
                </label>
                <label>
                  Equipo asignado
                  <select
                    name="tableId"
                    defaultValue={modal.p?.tableId ?? ""}
                    disabled={participantType === "solo_votante"}
                    required={participantType === "integrante"}
                  >
                    <option value="">Selecciona un equipo</option>
                    {data?.offerings.map((o) => (
                      <option key={o.id} value={o.id}>
                        {teamName(o)}
                      </option>
                    ))}
                  </select>
                </label>
                {modal.type === "add" && (
                  <label className="check-option">
                    <input
                      name="issueCode"
                      type="checkbox"
                      defaultChecked={data?.status === "open"}
                    />
                    Generar el código ahora
                  </label>
                )}
                {error.startsWith("Posible duplicado") && (
                  <label className="check-option">
                    <input name="allowDuplicateName" type="checkbox" required />
                    Confirmo que son personas distintas
                  </label>
                )}
              </>
            )}
            {modal.type === "edit" && (
              <p className="help">
                Cambiar el equipo o el tipo revoca la sesión e invalida el
                código anterior. Después puedes emitir uno nuevo.
              </p>
            )}
            {modal.type === "import" &&
              (!importPreview ? (
                <>
                  <p>
                    Primero revisa el archivo completo. No se guardará ningún
                    registro hasta que confirmes la previsualización.
                  </p>
                  <code className="csv-example">
                    id_participante,nombre,equipo,tipo
                    <br />
                    NAV-001,Empleado Ejemplo 1,1,integrante
                    <br />
                    NAV-003,Empleado Ejemplo 3,,solo_votante
                  </code>
                  <a
                    className="secondary"
                    href="/api/admin/participants/template.csv"
                    download
                  >
                    <Download size={17} /> Descargar plantilla CSV
                  </a>
                  <label>
                    Archivo CSV UTF-8 (hasta 1 MB)
                    <input
                      name="csv"
                      type="file"
                      accept=".csv,text/csv"
                      required
                      disabled={busy}
                    />
                  </label>
                </>
              ) : (
                <>
                  <ImportPreview plan={importPreview.plan} />
                  {importPreview.plan.summary.duplicates > 0 && (
                    <label className="check-option">
                      <input
                        name="allowDuplicateName"
                        type="checkbox"
                        required
                      />
                      Revisé las coincidencias y son personas distintas
                    </label>
                  )}
                  <label className="check-option">
                    <input
                      name="issueCodes"
                      type="checkbox"
                      defaultChecked={data?.status === "open"}
                    />
                    Generar y descargar códigos para las altas de este lote
                  </label>
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy}
                    onClick={() => {
                      setImportPreview(null);
                      setError("");
                    }}
                  >
                    Elegir otro archivo
                  </button>
                </>
              ))}
            {modal.type === "codes" && (
              <p>
                Se generará un CSV para los participantes que aún no tienen
                código. Esta descarga es única. Guarda el archivo de forma
                segura para entregar cada código individualmente.
              </p>
            )}
            {modal.type === "regenerate" && (
              <>
                <p>
                  El código anterior de <strong>{modal.p.name}</strong> quedará
                  invalidado, junto con cualquier sesión activa. El nuevo código
                  se descargará una sola vez.
                </p>
                <label>
                  Escribe el identificador {modal.p.id} para confirmar
                  <input name="confirmation" autoComplete="off" required />
                </label>
              </>
            )}
            {modal.type === "open" && (
              <p>
                Los equipos candidatos y las fotos quedarán fijados. Emite los
                códigos de todos los participantes activos antes de abrir.
              </p>
            )}
            {modal.type === "issue" && (
              <p>
                El código nuevo de <strong>{modal.p.name}</strong> se mostrará
                una sola vez.
              </p>
            )}
            {modal.type === "disable" && (
              <p>
                Se deshabilitará a <strong>{modal.p.name}</strong>. Su código y
                sus sesiones quedarán revocados.
              </p>
            )}
            {modal.type === "teamAdd" && (
              <label>
                Número de equipo
                <input
                  name="teamId"
                  type="number"
                  min={1}
                  max={9999}
                  step={1}
                  required
                />
              </label>
            )}
            {modal.type === "teamRemove" && (
              <p>
                Se retirará <strong>{teamName(modal.o)}</strong> y se eliminarán
                sus fotografías.
              </p>
            )}
            {modal.type === "close" && (
              <p>
                Se impedirán nuevos votos y se mostrarán los resultados
                definitivos. No se podrá reabrir este concurso.
              </p>
            )}
            {modal.type === "offering" && (
              <>
                <label>
                  Nombre del equipo (opcional)
                  <input
                    name="name"
                    defaultValue={modal.o.name}
                    maxLength={100}
                  />
                </label>
                <label>
                  Descripción (opcional)
                  <textarea
                    name="description"
                    rows={3}
                    maxLength={600}
                    defaultValue={modal.o.description}
                  />
                </label>
                <GalleryEditor
                  key={modal.o.id}
                  offering={modal.o}
                  onChange={(items) => {
                    galleryRef.current = items;
                  }}
                  disabled={busy}
                />
              </>
            )}
            {["codes", "regenerate", "open", "close"].includes(modal.type) && (
              <label>
                Confirma tu contraseña administrativa
                <input
                  name="password"
                  type="password"
                  autoComplete="off"
                  required
                  maxLength={256}
                />
              </label>
            )}
            <ErrorBox message={error} />
            <div className="button-row">
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => setModal(null)}
              >
                Cancelar
              </button>
              <button
                className={modal.type === "close" ? "danger" : "primary"}
                disabled={
                  busy ||
                  (modal.type === "import" &&
                    importPreview?.plan.summary.conflicts > 0)
                }
              >
                {busy
                  ? "Procesando…"
                  : modal.type === "import"
                    ? importPreview
                      ? "Confirmar importación"
                      : "Previsualizar importación"
                    : modal.type === "close"
                      ? "Cerrar votación"
                      : "Confirmar"}
                <Check size={17} />
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
function Stat({ icon: Icon, label, value }) {
  return (
    <div className="stat">
      <span>
        <Icon size={20} />
        {label}
      </span>
      <strong>{value}</strong>
    </div>
  );
}
