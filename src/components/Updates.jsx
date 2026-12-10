// Automatische Updates der Desktop-App: beim Start (und auf Knopfdruck) nach einer neueren
// Version suchen, vor dem Installieren nachfragen. Die Prüfung und das Installieren laufen in
// Rust (check_update, install_update in src-tauri/src/lib.rs), weil nur dort der Kanal – stabil
// oder Beta – den Endpunkt wählen kann. Die Web-Version ruft davon nichts auf.

import { useCallback, useEffect, useRef, useState } from "react";
import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { Button, Card, Note, Prompt, Toggle, Warn } from "./ui.jsx";
import { usePersistentState } from "../hooks.js";
import { useT } from "../i18n.js";

const START_DELAY = 3000;   // ms nach dem Start, damit die erste Rechnung nicht wartet

/**
 * Zustand der Updates: `status` idle | checking | none | available | installing | error | off
 * (Updater nicht eingerichtet), `info` = { version, currentVersion, notes }.
 */
function useUpdater(beta) {
  const [state, setState] = useState({ status: "idle" });
  const [dismissed, setDismissed] = useState(null);   // „Später“: diese Version in dieser Sitzung nicht mehr fragen
  const run = useRef(0);

  const check = useCallback(async manual => {
    const id = ++run.current;
    setState({ status: "checking" });
    try {
      const info = await invoke("check_update", { channel: beta ? "beta" : "stable" });
      if (id !== run.current) return;
      setState(info ? { status: "available", info } : { status: "none" });
      if (manual) setDismissed(null);
    } catch (err) {
      if (id !== run.current) return;
      const msg = String(err?.message ?? err);
      setState(msg === "not-configured" ? { status: "off" } : { status: "error", error: msg });
    }
  }, [beta]);

  const install = useCallback(async () => {
    const info = state.info;
    setState({ status: "installing", info, progress: null });
    const channel = new Channel();
    channel.onmessage = ({ downloaded, total }) =>
      setState(s => s.status === "installing" ? { ...s, progress: total ? downloaded / total : null } : s);
    try {
      await invoke("install_update", { onProgress: channel });   // startet die App neu, kehrt im Erfolgsfall nicht zurück
    } catch (err) {
      setState({ status: "error", error: String(err?.message ?? err) });
    }
  }, [state.info]);

  // beim Start und nach dem Umschalten des Kanals
  useEffect(() => {
    const timer = setTimeout(() => check(false), START_DELAY);
    return () => clearTimeout(timer);
  }, [check]);

  return { ...state, check, install, dismissed, dismiss: () => setDismissed(state.info?.version) };
}

/** Karte „Updates“ in der Seitenleiste – nur in der Desktop-App, die Web-Version zeigt nichts. */
export function UpdatesCard() {
  return isTauri() ? <Updates /> : null;
}

/** Karte und Rückfrage, wenn eine neue Version da ist. */
function Updates() {
  const tr = useT();
  const [beta, setBeta] = usePersistentState("updateBeta", false);
  const [version, setVersion] = useState(null);
  const u = useUpdater(beta);
  useEffect(() => { getVersion().then(setVersion, () => {}); }, []);

  const ask = (u.status === "available" && u.dismissed !== u.info.version) || u.status === "installing";
  const status = {
    checking: tr("update.checking"),
    none: tr("update.none"),
    available: u.info && tr("update.available", { version: u.info.version }),
    installing: u.info && tr("update.installing", { version: u.info.version }),
    off: tr("update.off"),
  }[u.status];

  return (
    <>
      <Card title={tr("card.updates")} id="updates" info={tr("update.info")}>
        {version && <Note>{tr("update.current", { version })}</Note>}
        <Toggle label={tr("update.beta")} checked={beta} onChange={setBeta} info={tr("update.betaInfo")} />
        {status && <Note>{status}</Note>}
        {u.status === "error" && <Warn>{tr("update.error", { msg: u.error })}</Warn>}
        {u.status === "available" && u.dismissed === u.info.version
          ? <Button primary onClick={u.install}>{tr("update.install")}</Button>
          : <Button onClick={() => u.check(true)} disabled={u.status === "checking" || u.status === "installing"}>{tr("update.check")}</Button>}
      </Card>
      {ask && (
        <Prompt
          text={u.status === "installing" ? tr("update.installing", { version: u.info.version }) : tr("update.prompt", { version: u.info.version, current: u.info.currentVersion })}
          detail={u.status === "available" ? u.info.notes : null}
          progress={u.status === "installing" ? u.progress : undefined}
          actions={u.status === "installing" ? [] : [
            { label: tr("update.install"), primary: true, onClick: u.install },
            { label: tr("update.later"), onClick: u.dismiss },
          ]}
        />
      )}
    </>
  );
}
