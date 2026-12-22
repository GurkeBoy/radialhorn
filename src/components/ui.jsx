// Bedienelemente und Rahmen der Seitenleiste und Ansichten (Braun / Technisches Zeichenbrett + RAL 2002).
import { useEffect, useRef, useState } from "react";
import { FONT, FONT_UI, UI, COLOR, SIDEBAR_WIDTH, TOPBAR_HEIGHT, KPIBAR_HEIGHT } from "../theme.js";
import { usePersistentState } from "../hooks.js";
import { useT } from "../i18n.js";

// Raster der Seitenleiste: Beschriftung | Regler | Zahl | Einheit
const ROW_COLUMNS = "112px minmax(0, 1fr) 66px 28px";
const ROW_GAP = 8;
const TOGGLE_INDENT = 38;   // Schalterbreite (28) + Abstand (10)

const chevron = open => (
  <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"
    aria-hidden style={{ color: UI.muted, flexShrink: 0, transition: "transform 0.15s", transform: open ? "rotate(90deg)" : "none" }}>
    <path d="M4.5 2.5L8 6L4.5 9.5" />
  </svg>
);

/** Kompakter Ein/Aus-Schalter (28×16 px) für Toggle-Zeilen und Abschnitts-Köpfe. */
function SwitchPill({ checked, onClick, label }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={onClick}
      style={{
        width: 28, height: 16, borderRadius: 8, position: "relative", transition: "background 0.16s",
        background: checked ? UI.accent : UI.borderControl, flexShrink: 0, border: "none", padding: 0, cursor: "pointer",
      }}>
      <span style={{
        position: "absolute", top: 2, left: checked ? 14 : 2, width: 12, height: 12,
        borderRadius: "50%", background: checked ? UI.knob : "#ffffff", boxShadow: "0 1px 2px rgba(0,0,0,0.25)", transition: "left 0.16s",
      }} />
    </button>
  );
}

/** Runder Info-Knopf (i), der einen Erklärtext ein- und ausblendet. */
function InfoButton({ open, onClick, style }) {
  const tr = useT();
  return (
    <button type="button" onClick={onClick} aria-expanded={open} aria-label={tr("ui.info")} title={tr("ui.info")}
      style={{
        width: 15, height: 15, padding: 0, borderRadius: "50%", flexShrink: 0, cursor: "pointer", fontSize: 10, lineHeight: "13px",
        fontFamily: FONT, fontStyle: "italic", letterSpacing: 0,
        color: open ? UI.accentText : UI.muted,
        background: open ? UI.accent : "transparent",
        border: `1px solid ${open ? UI.accent : UI.borderControl}`, ...style,
      }}>i</button>
  );
}

/**
 * Abschnitt der Seitenleiste (Hairline-getrennt statt schwebender Karte).
 * - toggle: { checked, onChange } setzt den Ein/Aus-Schalter direkt rechts in den Kopf; ausgeschaltet klappt der Inhalt zu.
 * - id: ohne toggle über die Überschrift einklappbar (Zustand gespeichert in "open.<id>").
 * - info: Erklärtext hinter einem (i)-Knopf neben der Überschrift.
 */
export function Card({ title, id, info, toggle, children }) {
  if (toggle) return <ToggleCard title={title} info={info} toggle={toggle}>{children}</ToggleCard>;
  return id
    ? <CollapsibleCard title={title} id={id} info={info}>{children}</CollapsibleCard>
    : <CardFrame>{title && <SectionTitle>{title}</SectionTitle>}{children}</CardFrame>;
}

function ToggleCard({ title, info, toggle, children }) {
  const [infoOpen, setInfoOpen] = useState(false);
  const open = toggle.checked;
  return (
    <CardFrame closed={!open}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: open || infoOpen ? 10 : 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
          <button type="button" onClick={() => toggle.onChange(!open)} style={{
            padding: 0, margin: 0, background: "none", border: "none", cursor: "pointer", textAlign: "left",
          }}>
            <SectionTitle style={{ margin: 0, color: open ? UI.text : UI.muted }}>{title}</SectionTitle>
          </button>
          {info && <InfoButton open={infoOpen} onClick={() => setInfoOpen(o => !o)} />}
        </div>
        <SwitchPill checked={open} onClick={() => toggle.onChange(!open)} label={title} />
      </div>
      {info && infoOpen && <Note>{info}</Note>}
      {open && children}
    </CardFrame>
  );
}

function CollapsibleCard({ title, id, info, children }) {
  const [open, setOpen] = usePersistentState("open." + id, true);
  const [infoOpen, setInfoOpen] = useState(false);
  return (
    <CardFrame closed={!open}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: open ? 10 : 0 }}>
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} style={{
          display: "flex", alignItems: "center", gap: 6, flex: 1, minWidth: 0,
          padding: 0, margin: 0, background: "none", border: "none", cursor: "pointer", textAlign: "left",
        }}>
          {chevron(open)}
          <SectionTitle style={{ margin: 0 }}>{title}</SectionTitle>
        </button>
        {open && info && <InfoButton open={infoOpen} onClick={() => setInfoOpen(o => !o)} />}
      </div>
      {open && info && infoOpen && <Note>{info}</Note>}
      {open && children}
    </CardFrame>
  );
}

function CardFrame({ closed, children }) {
  return (
    <div style={{
      borderBottom: `1px solid ${UI.border}`,
      padding: closed ? "11px 14px" : "11px 14px 4px",
    }}>
      {children}
    </div>
  );
}

export function SectionTitle({ children, style }) {
  return (
    <div style={{
      fontSize: 10, fontWeight: 600, color: UI.label, letterSpacing: "0.12em",
      fontFamily: FONT_UI, textTransform: "uppercase", marginBottom: 10, ...style,
    }}>{children}</div>
  );
}

/**
 * Unterabschnitt mit kleiner Überschrift und feiner Trennlinie darüber.
 * - toggle: { checked, onChange } setzt den Schalter direkt rechts in die Überschriftenzeile.
 * - id: ohne toggle einklappbar (Zustand gespeichert).
 * - first: direkt unter der Kartenüberschrift, ohne Trennlinie.
 */
export function Group({ title, id, defaultOpen = true, first, info, action, toggle, children }) {
  if (toggle) return <ToggleGroup title={title} first={first} info={info} toggle={toggle}>{children}</ToggleGroup>;
  if (id) return <CollapsibleGroup title={title} id={id} defaultOpen={defaultOpen} first={first} info={info}>{children}</CollapsibleGroup>;
  return (
    <div style={first ? undefined : GROUP_FRAME}>
      <GroupHeading info={info}><span style={GROUP_HEADING}>{title}</span>{action && <MiniButton {...action} />}</GroupHeading>
      {children}
    </div>
  );
}

const GROUP_FRAME = { marginTop: 6, paddingTop: 10, borderTop: `1px solid ${UI.border}` };
const GROUP_HEADING = { fontSize: 10, fontWeight: 600, color: UI.muted, letterSpacing: "0.09em", fontFamily: FONT_UI, textTransform: "uppercase" };

function ToggleGroup({ title, first, info, toggle, children }) {
  const [infoOpen, setInfoOpen] = useState(false);
  const open = toggle.checked;
  return (
    <div style={first ? undefined : GROUP_FRAME}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: open || infoOpen ? 8 : 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
          <button type="button" onClick={() => toggle.onChange(!open)} style={{
            padding: 0, margin: 0, background: "none", border: "none", cursor: "pointer", textAlign: "left",
          }}>
            <span style={{ ...GROUP_HEADING, color: open ? UI.text : UI.muted }}>{title}</span>
          </button>
          {info && <InfoButton open={infoOpen} onClick={() => setInfoOpen(o => !o)} />}
        </div>
        <SwitchPill checked={open} onClick={() => toggle.onChange(!open)} label={title} />
      </div>
      {info && infoOpen && <Note>{info}</Note>}
      {open && children}
    </div>
  );
}

function GroupHeading({ info, children }) {
  const [infoOpen, setInfoOpen] = useState(false);
  return <>
    <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8, minHeight: 16 }}>
      {children}
      {info && <InfoButton open={infoOpen} onClick={() => setInfoOpen(o => !o)} />}
    </div>
    {info && infoOpen && <Note>{info}</Note>}
  </>;
}

function CollapsibleGroup({ title, id, defaultOpen, first, info, children }) {
  const [open, setOpen] = usePersistentState("open." + id, defaultOpen);
  return (
    <div style={first ? undefined : GROUP_FRAME}>
      <GroupHeading info={open ? info : null}>
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} style={{
          display: "flex", alignItems: "center", gap: 5, padding: 0, margin: 0, background: "none", border: "none", cursor: "pointer",
        }}>
          {chevron(open)}<span style={GROUP_HEADING}>{title}</span>
        </button>
      </GroupHeading>
      {open && children}
    </div>
  );
}

/** Vergangene Zeit seit since (Date.now()), jede Sekunde neu: „ · m:ss“. */
function Elapsed({ since }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const sec = Math.max(0, Math.round((now - since) / 1000));
  return <>{` · ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`}</>;
}

export function Toast({ notice, onClose }) {
  if (!notice) return null;
  const color = notice.kind === "error" || notice.kind === "warn" ? UI.error : notice.kind === "info" ? UI.label : UI.accent;
  return (
    <div role="status" aria-live="polite" onClick={onClose} style={{
      position: "fixed", bottom: KPIBAR_HEIGHT + 12, left: "50%", transform: "translateX(-50%)", zIndex: 1000,
      maxWidth: "min(560px, calc(100vw - 32px))", padding: "9px 14px", borderRadius: 3, cursor: "pointer",
      background: UI.card, border: `1px solid ${color}`, color: UI.text, boxShadow: "0 6px 22px rgba(0,0,0,0.22)",
      fontFamily: FONT_UI, fontSize: 12, lineHeight: 1.45, overflowWrap: "anywhere",
    }}>
      <span style={{ color, fontWeight: 600 }}>{notice.kind === "ok" ? "✓ " : notice.kind === "error" || notice.kind === "warn" ? "⚠ " : ""}</span>
      {notice.text}
      {notice.since != null && <span style={{ fontFamily: FONT, color: UI.muted }}><Elapsed since={notice.since} /></span>}
      {notice.progress != null && (
        <div style={{ marginTop: 6, height: 2, borderRadius: 1, background: UI.border, overflow: "hidden" }}>
          <div style={{ width: `${Math.round(notice.progress * 100)}%`, height: "100%", background: UI.accent }} />
        </div>
      )}
    </div>
  );
}

/** Rückfrage oben in der Mitte (z. B. „Update verfügbar“). */
export function Prompt({ text, detail, progress, actions = [] }) {
  return (
    <div role="alertdialog" aria-live="polite" style={{
      position: "fixed", top: TOPBAR_HEIGHT + 12, left: "50%", transform: "translateX(-50%)", zIndex: 1001,
      width: "min(420px, calc(100vw - 32px))", padding: "12px 16px 8px", borderRadius: 3,
      background: UI.card, border: `1px solid ${UI.accent}`, color: UI.text, boxShadow: "0 8px 26px rgba(0,0,0,0.28)",
      fontFamily: FONT_UI, fontSize: 12, lineHeight: 1.45, overflowWrap: "anywhere",
    }}>
      <div>{text}</div>
      {detail && <div style={{ fontSize: 11, color: UI.muted, marginTop: 4, whiteSpace: "pre-wrap", maxHeight: 120, overflowY: "auto" }}>{detail}</div>}
      {progress !== undefined && (
        <div style={{ marginTop: 8, height: 2, borderRadius: 1, background: UI.border, overflow: "hidden" }}>
          <div style={{ width: progress == null ? "100%" : `${Math.round(progress * 100)}%`, height: "100%", background: UI.accent, opacity: progress == null ? 0.4 : 1 }} />
        </div>
      )}
      {actions.length > 0 && (
        <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
          {actions.map(a => <Button key={a.label} primary={a.primary} onClick={a.onClick} disabled={a.disabled}>{a.label}</Button>)}
        </div>
      )}
    </div>
  );
}

export function Note({ children, underToggle, style }) {
  return (
    <div style={{ fontSize: 11, lineHeight: 1.45, color: UI.muted, fontFamily: FONT_UI, margin: "-2px 0 8px", paddingLeft: underToggle ? TOGGLE_INDENT : 0, ...style }}>
      {children}
    </div>
  );
}

/** Warnung über die volle Breite, mit Warnzeichen. */
export function Warn({ children }) {
  return (
    <div role="alert" style={{
      display: "flex", gap: 6, alignItems: "baseline", fontSize: 11, lineHeight: 1.45, color: UI.error, fontFamily: FONT_UI,
      background: UI.errorSoft, borderLeft: `2px solid ${UI.error}`, borderRadius: 2, padding: "5px 8px", margin: "-2px 0 8px",
    }}>
      <span aria-hidden>⚠</span><span>{children}</span>
    </div>
  );
}

const SLIDER_TICKS = [0, 1, 2, 3, 4, 5, 6, 7, 8];

/**
 * Schieberegler mit Skalenstrichen, RAL-2002-Füllung und Zahlenfeld mit eigenen ▲▼-Knöpfen.
 * Mit defaultValue setzt ein Doppelklick auf Beschriftung oder Regler den Wert auf den Standard zurück.
 */
export function Slider({ label, value, min, max, step, unit, onChange, defaultValue }) {
  const tr = useT();
  const [draft, setDraft] = useState(null);
  const decimals = (String(step).split(".")[1] ?? "").length;
  const round = v => Number(v.toFixed(decimals));
  const display = String(Number(value.toFixed(Math.max(1, decimals))));
  const clampTo = v => Math.max(min, Math.min(max, v));
  const gridMin = round(Math.floor(min / step + 1e-9) * step);
  const clamped = Math.min(Math.max(value, min), max);
  const span = max - gridMin;
  const pct = span > 0 ? Math.max(0, Math.min(100, ((clamped - gridMin) / span) * 100)) : 0;
  const canReset = defaultValue !== undefined && Math.abs(value - defaultValue) > 1e-9;
  const resetToDefault = () => {
    if (defaultValue === undefined) return;
    setDraft(null);
    onChange(clampTo(defaultValue));
  };

  const discard = useRef(false);
  const commit = () => {
    const v = parseFloat(draft);
    if (!discard.current && draft !== null && !isNaN(v)) onChange(clampTo(v));
    discard.current = false;
    setDraft(null);
  };

  const latest = useRef(value);
  useEffect(() => { latest.current = value; });
  const stepBy = dir => {
    setDraft(null);
    onChange(clampTo(round(Math.round(latest.current / step) * step + dir * step)));
  };

  return (
    <div style={{ display: "grid", gridTemplateColumns: ROW_COLUMNS, columnGap: ROW_GAP, alignItems: "center", marginBottom: 7 }}>
      <span
        onDoubleClick={resetToDefault}
        title={canReset ? `${label} (${tr("ui.dblClickReset")})` : label}
        style={{
          fontSize: 11.5, color: UI.label, fontFamily: FONT_UI, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
          cursor: defaultValue !== undefined ? "default" : undefined, userSelect: "none",
        }}>{label}</span>
      <div onDoubleClick={resetToDefault} style={{ position: "relative", height: 20, width: "100%" }}>
        <div style={{ position: "absolute", left: 0, right: 0, top: "50%", transform: "translateY(-50%)", height: 2, borderRadius: 1, background: UI.track, pointerEvents: "none" }} />
        <div style={{ position: "absolute", left: 0, width: `${pct}%`, top: "50%", transform: "translateY(-50%)", height: 2, borderRadius: 1, background: UI.accent, pointerEvents: "none" }} />
        <div aria-hidden style={{ position: "absolute", left: 1, right: 1, top: "50%", transform: "translateY(-50%)", display: "flex", justifyContent: "space-between", pointerEvents: "none", opacity: 0.32 }}>
          {SLIDER_TICKS.map(i => <span key={i} style={{ width: 1, height: 6, background: UI.muted }} />)}
        </div>
        <input type="range" className="rh-range" min={gridMin} max={max} step={step} value={clamped} aria-label={label}
          onChange={e => onChange(clampTo(parseFloat(e.target.value)))} />
      </div>
      <div style={{ position: "relative" }}>
        <input type="number" step={step} value={draft ?? display} aria-label={label}
          onChange={e => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={e => {
            if (e.key === "Enter") e.currentTarget.blur();
            else if (e.key === "Escape") { discard.current = true; e.currentTarget.blur(); }
            else if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); stepBy(e.key === "ArrowUp" ? 1 : -1); }
          }}
          onWheel={e => e.currentTarget.blur()}
          style={{
            width: "100%", height: 22, padding: "0 16px 0 5px", background: UI.input, border: `1px solid ${UI.border}`, borderRadius: 2,
            color: UI.text, fontSize: 11, fontFamily: FONT, textAlign: "right", fontVariantNumeric: "tabular-nums", boxSizing: "border-box",
          }} />
        <Stepper onStep={stepBy} label={label} />
      </div>
      <span style={{ fontSize: 10, color: UI.muted, fontFamily: FONT }}>{unit}</span>
    </div>
  );
}

/** ▲▼ rechts im Zahlenfeld: Klick = ein Schritt, gedrückt halten = wiederholen. */
function Stepper({ onStep, label }) {
  const timer = useRef(null);
  const stop = () => { clearTimeout(timer.current); timer.current = null; };
  useEffect(() => stop, []);
  const start = dir => e => {
    e.preventDefault();
    onStep(dir);
    const repeat = delay => { timer.current = setTimeout(() => { onStep(dir); repeat(60); }, delay); };
    repeat(400);
  };
  const half = (dir, top) => (
    <button type="button" tabIndex={-1} aria-label={`${label} ${dir > 0 ? "+" : "−"}`}
      onPointerDown={start(dir)} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
      style={{
        position: "absolute", right: 1, width: 14, height: 10, top: top ? 1 : 11, padding: 0, border: "none",
        background: "transparent", color: UI.muted, fontSize: 7, lineHeight: "10px", cursor: "pointer",
      }}
      onMouseEnter={e => { e.currentTarget.style.color = UI.text; }}
      onMouseLeave={e => { e.currentTarget.style.color = UI.muted; }}>
      {dir > 0 ? "▲" : "▼"}
    </button>
  );
  return <>{half(1, true)}{half(-1, false)}</>;
}

/** Ein/Aus-Schalter; ganze Zeile klickbar, optional mit Info-Knopf (i). */
export function Toggle({ label, checked, onChange, info }) {
  const [infoOpen, setInfoOpen] = useState(false);
  const switchButton = (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
      style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", margin: info ? 0 : "0 0 8px", padding: 0, background: "none", border: "none", minHeight: 18 }}>
      <span style={{
        width: 28, height: 16, borderRadius: 8, position: "relative", transition: "background 0.16s",
        background: checked ? UI.accent : UI.borderControl, flexShrink: 0,
      }}>
        <span style={{
          position: "absolute", top: 2, left: checked ? 14 : 2, width: 12, height: 12,
          borderRadius: "50%", background: checked ? UI.knob : "#ffffff", boxShadow: "0 1px 2px rgba(0,0,0,0.25)", transition: "left 0.16s",
        }} />
      </span>
      <span style={{ fontSize: 11.5, fontWeight: checked ? 500 : 400, color: checked ? UI.text : UI.label, fontFamily: FONT_UI, userSelect: "none", textAlign: "left" }}>
        {label}
      </span>
    </button>
  );
  return (
    <>
      {info
        ? <div style={{ display: "flex", alignItems: "center", gap: 6, margin: "0 0 8px" }}>
            {switchButton}
            <InfoButton open={infoOpen} onClick={() => setInfoOpen(o => !o)} />
          </div>
        : switchButton}
      {info && infoOpen && <Note underToggle>{info}</Note>}
    </>
  );
}

/** Auswahl aus mehreren Optionen als kantige Knopfleiste (RAL 2002 aktiv). */
export function SegmentedButtons({ options, value, onChange, labels = {} }) {
  return (
    <div role="group" style={{ display: "flex", gap: 3, marginBottom: 8, flexWrap: "wrap" }}>
      {options.map(o => {
        const active = value === o;
        return (
          <button key={o} type="button" onClick={() => onChange(o)} aria-pressed={active} style={{
            flex: 1, height: 24, padding: "0 6px", borderRadius: 2, fontSize: 11, fontWeight: active ? 500 : 400, cursor: "pointer",
            border: `1px solid ${active ? UI.activeBorder : UI.border}`,
            background: active ? UI.activeBg : UI.input,
            color: active ? UI.activeText : UI.label,
            fontFamily: FONT_UI, whiteSpace: "nowrap",
          }}>{labels[o] ?? o}</button>
        );
      })}
    </div>
  );
}

/** Kleine Schaltfläche rechts in einer Überschriftenzeile (z. B. „✕“). */
export function MiniButton({ label, onClick, title }) {
  return (
    <button type="button" onClick={onClick} title={title} aria-label={title} style={{
      marginLeft: "auto", height: 18, minWidth: 22, padding: "0 6px", borderRadius: 2, cursor: "pointer",
      border: `1px solid ${UI.border}`, background: UI.button, color: UI.label, fontFamily: FONT_UI, fontSize: 10,
    }}>{label}</button>
  );
}

/** Schaltfläche über die volle Breite; primary hebt die Hauptaktion in RAL 2002 hervor. */
export function Button({ primary, onClick, disabled, title, children }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={title} style={{
      width: "100%", height: 28, marginBottom: 6, borderRadius: 3, cursor: disabled ? "default" : "pointer",
      opacity: disabled ? 0.45 : 1,
      border: `1px solid ${primary ? UI.signal : UI.borderControl}`,
      background: primary ? UI.signal : UI.button,
      color: primary ? UI.accentText : UI.text,
      fontFamily: FONT_UI, fontSize: 11.5, fontWeight: primary ? 500 : 400,
    }}>{children}</button>
  );
}

export function Stat({ label, value }) {
  return (
    <div style={{ background: UI.input, border: `1px solid ${UI.border}`, borderRadius: 3, padding: "6px 9px" }}>
      <div style={{ fontSize: 9.5, color: UI.muted, marginBottom: 2, letterSpacing: "0.06em", textTransform: "uppercase", fontFamily: FONT_UI }}>{label}</div>
      <div style={{ fontSize: 12.5, fontWeight: 500, color: UI.text, fontFamily: FONT, fontVariantNumeric: "tabular-nums" }}>{value}</div>
    </div>
  );
}

const controlStyle = {
  background: UI.input, border: `1px solid ${UI.border}`, borderRadius: 2,
  color: UI.label, fontFamily: FONT,
};

/**
 * Titel einer Ansicht oben links auf Höhe der Knöpfe.
 */
export function ViewTitle({ children, reserve = 160 }) {
  return (
    <div style={{
      position: "absolute", top: 6, left: 12, right: reserve, height: 22, display: "flex", alignItems: "center", pointerEvents: "none",
      fontSize: 10, fontWeight: 600, color: UI.label, fontFamily: FONT_UI, letterSpacing: "0.1em", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
    }}>
      <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{children}</span>
    </div>
  );
}

/** Zoomstufe + Zurücksetzen oben rechts (links neben dem Vollbild-Button). */
export function ZoomControls({ k, onReset, top = 6, right = 34, compact = false }) {
  const tr = useT();
  const h = compact ? 18 : 22, fs = compact ? 9 : 10;
  return (
    <div onPointerDown={e => e.stopPropagation()} style={{
      position: "absolute", top, right, zIndex: 10, display: "flex", gap: 3, alignItems: "center",
    }}>
      <span style={{ ...controlStyle, fontSize: fs, height: h, boxSizing: "border-box", padding: "0 6px", display: "flex", alignItems: "center", color: UI.muted }}>
        {Math.round(k * 100)} %
      </span>
      <button type="button" onClick={onReset} title={tr("view.resetZoom")}
        style={{ ...controlStyle, fontSize: fs, height: h, padding: compact ? "0 5px" : "0 7px", cursor: "pointer", fontFamily: FONT_UI }}>
        {tr("view.reset")}
      </button>
    </div>
  );
}

/**
 * Rahmen einer Ansicht mit Umschalter auf Vollbild (lässt Top-Bar, Seitenleiste und KPI-Leiste frei).
 * Mit full/onToggle kontrolliert (App.jsx): ein Layout-Wechsel beendet Vollbild sauber und keine
 * andere Ansicht erbt den Vollbild-Zustand.
 */
export function FullscreenPanel({ grid = false, sidebarWidth = SIDEBAR_WIDTH, full: controlledFull, onToggle, children }) {
  const tr = useT();
  const [localFull, setLocalFull] = useState(false);
  const full = controlledFull !== undefined ? controlledFull : localFull;
  const toggle = onToggle ?? (() => setLocalFull(f => !f));
  return (
    <div className={full && grid ? "rh-mm-grid" : undefined} style={full
      ? { position: "fixed", top: TOPBAR_HEIGHT, right: 0, bottom: KPIBAR_HEIGHT, left: sidebarWidth, zIndex: 900, background: grid ? undefined : UI.panel }
      : { position: "relative", width: "100%", height: "100%" }}>
      <div style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}>
        <button type="button" onClick={toggle} title={full ? tr("view.exitFullscreen") : tr("view.fullscreen")} style={{
          ...controlStyle, position: "absolute", top: 6, right: 6, zIndex: 10, cursor: "pointer",
          width: 22, height: 22, display: "flex", alignItems: "center", justifyContent: "center", padding: 0,
        }}>
          {full
            ? <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M2.5 2.5L9.5 9.5M9.5 2.5L2.5 9.5" /></svg>
            : <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"><path d="M7.5 1.5H10.5V4.5M4.5 10.5H1.5V7.5M10.5 1.5L6.8 5.2M1.5 10.5L5.2 6.8" /></svg>}
        </button>
        {children}
      </div>
    </div>
  );
}

/**
 * Ziehbarer Trenner (Splitter) zwischen Seitenleiste/Ansichten oder Panel-Zeilen.
 * Doppelklick setzt auf das Standardverhältnis zurück.
 */
export function Splitter({ axis = "x", onDrag, onReset, title }) {
  const [hot, setHot] = useState(false);
  const dragging = useRef(false);
  const last = useRef(0);
  const isX = axis === "x";
  return (
    <div
      role="separator"
      aria-orientation={isX ? "vertical" : "horizontal"}
      title={title}
      onDoubleClick={onReset}
      onPointerEnter={() => setHot(true)}
      onPointerLeave={() => { if (!dragging.current) setHot(false); }}
      onPointerDown={e => {
        e.preventDefault();
        dragging.current = true;
        last.current = isX ? e.clientX : e.clientY;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={e => {
        if (!dragging.current) return;
        const pos = isX ? e.clientX : e.clientY;
        const delta = pos - last.current;
        if (delta !== 0) { last.current = pos; onDrag(delta); }
      }}
      onPointerUp={e => {
        dragging.current = false;
        setHot(false);
        try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      }}
      style={{
        flexShrink: 0,
        width: isX ? 6 : "100%",
        height: isX ? "100%" : 8,
        cursor: isX ? "col-resize" : "row-resize",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        touchAction: "none",
      }}>
      <div style={{
        width: isX ? (hot ? 2 : 1) : (hot ? 48 : 28),
        height: isX ? (hot ? 48 : "100%") : (hot ? 2 : 1),
        borderRadius: 1,
        background: hot ? UI.accent : UI.border,
        transition: "background 0.12s",
      }} />
    </div>
  );
}

const GRID_STEPS_MM = [1, 2, 5, 10, 20, 50, 100, 200];

/**
 * Maßstäbliches SVG-Millimeter-Raster, das mit Pan & Zoom mitwandert und mitschaliert.
 * Verankert im Ursprung (originX, originY) mit adaptiver Schrittweite (5 Feinschritte = 1 Hauptlinie).
 */
export function MillimeterGrid({ id, scale, originX, originY }) {
  if (!(scale > 0)) return null;
  const minorMm = GRID_STEPS_MM.find(mm => mm * scale >= 10) ?? GRID_STEPS_MM[GRID_STEPS_MM.length - 1];
  const minor = minorMm * scale;
  const major = minor * 5;
  const sub = [1, 2, 3, 4].map(i => i * minor);
  return <>
    <defs>
      <pattern id={id} x={originX} y={originY} width={major} height={major} patternUnits="userSpaceOnUse">
        {sub.map(p => <g key={p} stroke="var(--rh-grid-sm)" strokeWidth="1">
          <line x1={p} y1={0} x2={p} y2={major} />
          <line x1={0} y1={p} x2={major} y2={p} />
        </g>)}
        <path d={`M ${major} 0 L 0 0 0 ${major}`} fill="none" stroke="var(--rh-grid-lg)" strokeWidth="1" />
      </pattern>
    </defs>
    <rect width="100%" height="100%" fill={`url(#${id})`} pointerEvents="none" />
  </>;
}

/** Pfeilspitze für Maßlinien (orient="auto-start-reverse": gleiche Form an beiden Enden). */
export function ArrowMarker({ id }) {
  return (
    <marker id={id} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse">
      <path d="M2 1L8 5L2 9" fill="none" stroke={COLOR.dim} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </marker>
  );
}
