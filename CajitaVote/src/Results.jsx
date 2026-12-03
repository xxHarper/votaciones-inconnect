import React from "react";
import { Gift, Maximize, Sparkles, Trophy } from "lucide-react";
import { ErrorBox, teamName } from "./components";

const format = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 2 });
const places = ["Primer lugar", "Segundo lugar", "Tercer lugar"];
const place = (rank) => places[rank - 1] || `Lugar ${rank}`;
const voteText = (votes) => `${votes} ${votes === 1 ? "voto" : "votos"}`;

export function Ranking({ results }) {
  return (
    <section aria-label="Gráfica del conteo por equipo">
      {results.participation.voted === 0 && (
        <p className="help">
          Todos los equipos terminaron con cero votos. No se otorgaron lugares.
        </p>
      )}
      <div className="ranking">
        {results.ranking.map((r) => (
          <section
            key={r.id}
            className={`panel rank-card ${r.rank === 1 ? "winner" : ""}`}
          >
            <span className="rank" aria-hidden="true">
              {r.rank === 1 && results.participation.voted ? (
                <Trophy />
              ) : (
                (r.rank ?? "—")
              )}
            </span>
            <div>
              {!!results.participation.voted && (
                <span className="eyebrow">
                  {place(r.rank)}
                  {r.tied ? " · Empate" : ""}
                </span>
              )}
              <h3>{teamName(r)}</h3>
              <progress
                aria-label={`Votos de ${teamName(r)}`}
                value={r.votes}
                max={results.participation.voted || 1}
              />
            </div>
            <strong>{voteText(r.votes)}</strong>
            <b>{format.format(r.percent)}%</b>
          </section>
        ))}
      </div>
    </section>
  );
}

export function Projection({ status, results, error }) {
  const [fullscreenError, setFullscreenError] = React.useState("");
  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
      setFullscreenError("");
    } catch {
      setFullscreenError("Usa F11 para activar o salir de pantalla completa.");
    }
  }
  return (
    <div className="projection-shell">
      <nav className="projection-nav" aria-label="Acciones de proyección">
        <a href="/admin">
          <Gift size={21} /> CajitaVote
        </a>
        <button className="secondary" onClick={fullscreen}>
          <Maximize size={16} /> Pantalla completa
        </button>
      </nav>
      <main>
        <section className="projection-hero">
          <span className="eyebrow">
            <Sparkles size={18} /> INCONNECT · DICIEMBRE 2026
          </span>
          <h1>Resultados finales</h1>
          <p>Concurso navideño de cajitas 2026</p>
          {results && (
            <div className="projection-totals">
              {voteText(results.participation.voted)} ·{" "}
              {format.format(results.participation.percent)}% de participación
            </div>
          )}
        </section>
        <ErrorBox message={error || fullscreenError} />
        {results ? (
          <>
            <div className="podium-grid">
              {results.ranking
                .filter((r) => r.rank !== null && r.rank <= 3)
                .map((r) => (
                  <article className={`podium-card place-${r.rank}`} key={r.id}>
                    <Trophy aria-hidden="true" />
                    <span>
                      {place(r.rank)}
                      {r.tied ? " · Empate" : ""}
                    </span>
                    <h2>{teamName(r)}</h2>
                    <strong>
                      {voteText(r.votes)} · {format.format(r.percent)}%
                    </strong>
                  </article>
                ))}
            </div>
            <Ranking results={results} />
          </>
        ) : (
          <p>
            {status && status !== "closed"
              ? "Los resultados estarán disponibles después del cierre."
              : "Cargando resultados…"}
          </p>
        )}
      </main>
    </div>
  );
}
