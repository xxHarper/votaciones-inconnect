import React, { useEffect, useRef, useState } from "react";
import {
  Images,
  ChevronLeft,
  Gift,
  LockKeyhole,
  X,
  ChevronRight,
  AlertTriangle,
} from "lucide-react";
const adminPage = location.pathname.startsWith("/admin");
export const statusLabel = {
  draft: "En preparación",
  open: "Votación abierta",
  closed: "Votación finalizada",
};
function Brand() {
  return (
    <a className="brand" href={adminPage ? "/admin" : "/"}>
      <span className="brand-flower">
        <Gift size={25} />
      </span>
      <span>
        Cajita<span className="brand-light">Vote</span>
      </span>
    </a>
  );
}
export function Header({ status, children }) {
  return (
    <>
      <div className="papel" />
      <header>
        <Brand />
        <div className="header-right">
          {status && (
            <span className={`status ${status}`}>
              <i />
              {statusLabel[status]}
            </span>
          )}
          <span className="company">INCONNECT</span>
          {children}
        </div>
      </header>
    </>
  );
}
export function Footer() {
  return (
    <footer>
      <span>
        <Gift size={16} /> INCONNECT · Concurso navideño de cajitas 2026
      </span>
      {!adminPage && (
        <a href="/admin">
          Administración <LockKeyhole size={12} />
        </a>
      )}
    </footer>
  );
}
export function ErrorBox({ message }) {
  return message ? (
    <div className="error" role="alert">
      <AlertTriangle size={18} />
      {message}
    </div>
  ) : null;
}
export function Modal({ title, children, onClose, wide = false }) {
  const ref = useRef(),
    closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const prev = document.activeElement;
    ref.current?.focus();
    const key = (e) => {
      if (e.key === "Escape") closeRef.current();
      if (e.key === "Tab") {
        const nodes = ref.current.querySelectorAll(
          'button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex="0"]',
        );
        const first = nodes[0],
          last = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      prev?.focus();
    };
  }, []);
  return (
    <div className="modal-backdrop">
      <section
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`modal ${wide ? "modal-wide" : ""}`}
      >
        <button className="icon close" onClick={onClose} aria-label="Cerrar">
          <X />
        </button>
        <h2>{title}</h2>
        {children}
      </section>
    </div>
  );
}
export const teamName = (o) => o.name || `Equipo ${o.id}`;
export const boxName = (o) => o.name || `Caja ${o.id}`;

export function Offering({
  o,
  own,
  selected,
  onSelect,
  preview = false,
  voterView = false,
}) {
  const [gallery, setGallery] = useState(false);
  useEffect(() => setGallery(false), [o.galleryVersion]);
  const name = voterView ? boxName(o) : teamName(o);
  const numberedName = `${voterView ? "Caja" : "Equipo"} ${o.id}`;
  const galleryTitle = o.name ? `${numberedName} · ${o.name}` : numberedName;
  return (
    <>
      <article
        className={`offering ${own ? "own" : ""} ${selected ? "selected" : ""}`}
      >
        <div className="offering-image">
          <img
            src={
              o.primaryPhoto?.thumbnailUrl ||
              `/art/cajita-${((o.id - 1) % 6) + 1}.webp`
            }
            alt={
              o.hasPhoto
                ? `Fotografía · ${name}`
                : `Ilustración de referencia · ${name}`
            }
            loading="lazy"
          />
          {o.name && (
            <span className="team-tag">{numberedName.toUpperCase()}</span>
          )}
          {own && (
            <span className="own-tag">
              <LockKeyhole size={13} />
              Tu caja
            </span>
          )}
        </div>
        <div className="offering-content">
          <h3>{name}</h3>
          {o.description && <p className="team-description">{o.description}</p>}
          {!o.hasPhoto && <small>Ilustración de referencia</small>}
          {!!o.photos?.length && (
            <button
              className="view-photos"
              type="button"
              onClick={() => setGallery(true)}
            >
              <Images size={16} />
              Ver fotos{o.photos?.length ? ` (${o.photos.length})` : ""}
            </button>
          )}
          {!preview && (
            <button
              className={own ? "muted-button" : "select-button"}
              disabled={own}
              onClick={() => onSelect(o)}
            >
              {own ? (
                <>
                  <LockKeyhole size={14} />
                  No puedes votar por tu caja
                </>
              ) : (
                <>Elegir esta cajita</>
              )}
            </button>
          )}
        </div>
      </article>
      {gallery && o.photos?.length > 0 && (
        <GalleryViewer
          offering={o}
          title={galleryTitle}
          onClose={() => setGallery(false)}
        />
      )}
    </>
  );
}
function GalleryViewer({ offering, title, onClose }) {
  const photos = offering.photos;
  const [index, setIndex] = useState(
    Math.max(
      0,
      photos.findIndex((p) => p.isPrimary),
    ),
  );
  const previous = () =>
      setIndex((i) => (i - 1 + photos.length) % photos.length),
    next = () => setIndex((i) => (i + 1) % photos.length);
  useEffect(() => {
    const key = (e) => {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        previous();
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        next();
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [photos.length]);
  return (
    <Modal title={title} onClose={onClose} wide>
      <div className="gallery-stage">
        <img
          src={photos[Math.min(index, photos.length - 1)].url}
          alt={`${title}, fotografía ${index + 1} de ${photos.length}`}
        />
      </div>
      <div className="gallery-controls">
        <button
          className="secondary"
          onClick={previous}
          disabled={photos.length < 2}
          aria-label="Foto anterior"
        >
          <ChevronLeft size={18} />
          Anterior
        </button>
        <span aria-live="polite">
          Foto {index + 1} de {photos.length}
        </span>
        <button
          className="secondary"
          onClick={next}
          disabled={photos.length < 2}
          aria-label="Foto siguiente"
        >
          Siguiente
          <ChevronRight size={18} />
        </button>
      </div>
      <div className="gallery-thumbnails">
        {photos.map((p, i) => (
          <button
            key={p.id}
            className={i === index ? "active" : ""}
            onClick={() => setIndex(i)}
            aria-label={`Ver foto ${i + 1}`}
            aria-pressed={i === index}
          >
            <img src={p.thumbnailUrl} alt="" />
          </button>
        ))}
      </div>
      <button className="secondary full" onClick={onClose}>
        Cerrar y regresar
      </button>
    </Modal>
  );
}
