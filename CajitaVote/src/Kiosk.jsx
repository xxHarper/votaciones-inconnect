import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  Clock3,
  Gift,
  KeyRound,
  LockKeyhole,
  LogOut,
  ShieldCheck,
  Snowflake,
  Sparkles,
} from "lucide-react";
import { request } from "./api";
import {
  Header,
  Footer,
  ErrorBox,
  Modal,
  Offering,
  boxName,
} from "./components";

function revoke(token) {
  if (token)
    request("/voter/logout", {
      method: "POST",
      body: {},
      token,
      keepalive: true,
    }).catch(() => {});
}

export default function Kiosk() {
  const [info, setInfo] = useState(null);
  const [screen, setScreen] = useState("login");
  const [code, setCode] = useState("");
  const [participant, setParticipant] = useState(null);
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState(180);
  const [returnSeconds, setReturnSeconds] = useState(5);
  const session = useRef(null);
  const epoch = useRef(0);

  function clear(next = "login", message = "") {
    const old = session.current;
    session.current = null;
    epoch.current++;
    setCode("");
    setParticipant(null);
    setSelected(null);
    setError(message);
    setBusy(false);
    setScreen(next);
    clearTimeout(old?.pendingPing);
    revoke(old?.token);
  }

  useEffect(() => {
    let alive = true;
    async function load() {
      try {
        const data = await request("/public");
        if (!alive) return;
        setInfo(data);
        if (session.current && data.status !== "open")
          clear("login", "La votación ha finalizado.");
      } catch {
        if (alive) setError("No se pudo conectar al servidor local.");
      }
    }
    load();
    const poll = setInterval(load, 15000);
    return () => {
      alive = false;
      clearInterval(poll);
    };
  }, []);

  useEffect(() => {
    function checkTime() {
      const active = session.current;
      if (!active) return false;
      const time = Date.now();
      const end = Math.min(active.lastActivity + active.idle, active.deadline);
      setRemaining(Math.max(0, Math.ceil((end - time) / 1000)));
      if (time < end) return true;
      clear(
        "login",
        time >= active.deadline
          ? "La sesión alcanzó su duración máxima."
          : "La sesión se cerró por inactividad.",
      );
      return false;
    }
    function ping(active) {
      active.pendingPing = null;
      if (session.current !== active || !checkTime()) return;
      active.lastPing = Date.now();
      request("/voter/activity", {
        method: "POST",
        body: {},
        token: active.token,
      }).catch((error) => {
        if (session.current === active && error.status === 401)
          clear("login", "Tu sesión terminó. Ingresa nuevamente tu código.");
      });
    }
    function activity() {
      if (document.hidden || !checkTime()) return;
      const active = session.current;
      active.lastActivity = Date.now();
      const wait =
        Math.min(5000, active.idle / 4) - (Date.now() - active.lastPing);
      if (active.pendingPing) return;
      if (wait <= 0) ping(active);
      else active.pendingPing = setTimeout(() => ping(active), wait);
    }
    const leave = () => clear();
    const pageshow = (event) => {
      if (event.persisted) clear();
    };
    const onVisibility = () => {
      if (!document.hidden) checkTime();
    };
    const inputEvents = ["pointerdown", "keydown", "pointermove", "wheel"];
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", pageshow);
    document.addEventListener("visibilitychange", onVisibility);
    for (const type of inputEvents)
      window.addEventListener(type, activity, { passive: true });
    const timer = setInterval(checkTime, 1000);
    return () => {
      clearInterval(timer);
      clearTimeout(session.current?.pendingPing);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", pageshow);
      document.removeEventListener("visibilitychange", onVisibility);
      for (const type of inputEvents)
        window.removeEventListener(type, activity);
    };
  }, []);

  useEffect(() => {
    if (screen !== "thanks") return;
    const timer = setTimeout(() => clear(), returnSeconds * 1000);
    return () => clearTimeout(timer);
  }, [screen, returnSeconds]);

  async function login(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const generation = epoch.current;
    const submitted = code;
    setCode("");
    try {
      const d = await request("/voter/login", {
        method: "POST",
        body: { code: submitted },
      });
      if (generation !== epoch.current) {
        revoke(d.token);
        return;
      }
      const now = Date.now();
      session.current = {
        token: d.token,
        idle: d.idleSeconds * 1000,
        lastActivity: now,
        lastPing: now,
        deadline: now + d.maxSeconds * 1000,
      };
      setParticipant(d.participant);
      setRemaining(d.idleSeconds);
      setReturnSeconds(d.returnSeconds);
      setScreen("vote");
    } catch (error) {
      if (generation === epoch.current) setError(error.message);
    } finally {
      if (generation === epoch.current) setBusy(false);
    }
  }

  async function vote() {
    if (busy || !session.current) return;
    setBusy(true);
    setError("");
    const generation = epoch.current;
    try {
      await request("/voter/vote", {
        method: "POST",
        token: session.current.token,
        body: { tableId: selected.id },
      });
      if (generation === epoch.current) clear("thanks");
    } catch (error) {
      if (generation === epoch.current) {
        setSelected(null);
        if ([401, 409].includes(error.status)) clear("login", error.message);
        else setError(error.message);
      }
    } finally {
      if (generation === epoch.current) setBusy(false);
    }
  }

  const activeTeam = info?.offerings.find((o) => o.id === participant?.tableId);
  const open = info?.status === "open";
  return (
    <div className="app-shell kiosk-shell">
      <Header status={info?.status} />
      <main>
        {screen === "login" && (
          <>
            <section className="welcome">
              <div className="welcome-copy">
                <span className="eyebrow">
                  <Snowflake size={16} /> INCONNECT · DICIEMBRE 2026
                </span>
                <h1>
                  Concurso navideño
                  <br className="hero-break" /> de cajitas <em>2026</em>
                </h1>
                <p>Explora las cajitas participantes y elige tu favorita.</p>
                <div className="hero-notes">
                  <span>
                    <ShieldCheck /> Voto secreto
                  </span>
                  <span>
                    <Check /> Un voto por persona
                  </span>
                </div>
              </div>
              <section className="access-card">
                <span className="round-icon">
                  <KeyRound size={23} />
                </span>
                <h2>Entra a votar</h2>
                <p>Usa el código personal que recibiste.</p>
                <form onSubmit={login} autoComplete="off">
                  <label htmlFor="personal-code">Código de participación</label>
                  <input
                    id="personal-code"
                    name="participation-key"
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    autoCapitalize="characters"
                    value={code}
                    onChange={(event) =>
                      setCode(
                        event.target.value.toUpperCase().replace(/\s/g, ""),
                      )
                    }
                    placeholder="8 caracteres"
                    minLength={8}
                    maxLength={8}
                    required
                    disabled={busy || !open}
                  />
                  <ErrorBox message={error} />
                  <button className="primary" disabled={busy || !open}>
                    {busy
                      ? "Validando…"
                      : open
                        ? "Entrar a votar"
                        : info?.status === "closed"
                          ? "La votación ha finalizado"
                          : "Votación pendiente de apertura"}
                  </button>
                </form>
                <div className="privacy-note">
                  <LockKeyhole size={15} />
                  <span>
                    Estación compartida. Tu sesión se cierra al votar.
                  </span>
                </div>
              </section>
            </section>
            <section className="gallery">
              <div className="section-heading">
                <h2>Cajitas participantes</h2>
                {info && (
                  <span className="subtle">
                    <Gift size={18} /> {info.offerings.length} cajas
                  </span>
                )}
              </div>
              <div className="offering-grid">
                {info?.offerings.map((o) => (
                  <Offering key={o.id} o={o} preview voterView />
                ))}
              </div>
            </section>
          </>
        )}
        {screen === "thanks" && (
          <section className="thanks">
            <div className="thank-flower">
              <Gift size={64} />
            </div>
            <span className="eyebrow orange">
              <Sparkles size={16} /> INCONNECT
            </span>
            <h1>¡Gracias por participar!</h1>
            <p>
              Tu voto quedó registrado. La estación está lista para la siguiente
              persona.
            </p>
            <button className="primary" onClick={() => clear()}>
              Volver al inicio
            </button>
            <small>Regreso automático en {returnSeconds} segundos.</small>
          </section>
        )}
        {screen === "vote" && (
          <section className="voting">
            <div className="voter-bar">
              <span>
                <span className="avatar" aria-hidden="true">
                  {participant?.name.slice(0, 1)}
                </span>
                <span>
                  Hola, <strong>{participant?.name}</strong>
                  <small>
                    {activeTeam
                      ? `Integrante de Caja ${activeTeam.id}${activeTeam.name ? ` · ${activeTeam.name}` : ""}`
                      : "Solo votante"}
                  </small>
                </span>
              </span>
              <div>
                <span className="idle">
                  <Clock3 size={15} /> Sesión disponible {remaining} s
                </span>
                <button className="secondary" onClick={() => clear()}>
                  Cancelar y volver <LogOut size={15} />
                </button>
              </div>
            </div>
            <div className="section-heading">
              <div>
                <h1>¿Cuál es tu cajita favorita?</h1>
                <p>
                  {activeTeam
                    ? "Puedes ver todas las cajitas y votar por otra caja."
                    : "Puedes votar por cualquiera de las cajas."}
                </p>
              </div>
              <span className="secret">
                <ShieldCheck /> Voto secreto y definitivo
              </span>
            </div>
            <ErrorBox message={error} />
            <div className="offering-grid">
              {info?.offerings.map((o) => (
                <Offering
                  key={o.id}
                  o={o}
                  voterView
                  own={o.id === participant?.tableId}
                  selected={selected?.id === o.id}
                  onSelect={setSelected}
                />
              ))}
            </div>
          </section>
        )}
      </main>
      <Footer />
      {selected && screen === "vote" && (
        <Modal
          title="Confirma tu elección"
          onClose={() => !busy && setSelected(null)}
        >
          <div className="confirmation-table">
            <Gift size={32} />
            <strong>{boxName(selected)}</strong>
          </div>
          <p>
            Tu voto quedará registrado de forma definitiva y la sesión se
            cerrará.
          </p>
          <div className="button-row">
            <button
              className="secondary"
              disabled={busy}
              onClick={() => setSelected(null)}
            >
              Volver a elegir
            </button>
            <button className="primary" disabled={busy} onClick={vote}>
              {busy ? "Registrando…" : "Confirmar mi voto"} <Check size={18} />
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
