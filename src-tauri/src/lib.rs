// Desktop-Hülle für den Radialhorn-Konfigurator. Die gesamte Logik läuft im Frontend;
// Rust stellt das Fenster bereit, speichert die Einstellungen als Datei und holt Updates.

use std::{fs, io::ErrorKind, path::PathBuf, sync::Mutex};
use tauri::{ipc::Channel, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

/// Einstellungsdateien, die das Frontend lesen und schreiben darf – nur diese Namen, keine
/// Pfade von außen. Getrennt für die Entwicklungs-App (`tauri dev`), damit sie die Einstellungen
/// der installierten App nicht verändert.
const SETTINGS_FILES: [&str; 2] = ["einstellungen.json", "einstellungen-dev.json"];

/// Pfad der Einstellungsdatei im Konfigurationsordner der App
/// (Windows: %APPDATA%\com.pilch.radialhorn).
fn settings_path(app: &tauri::AppHandle, name: &str) -> Result<PathBuf, String> {
    if !SETTINGS_FILES.contains(&name) {
        return Err(format!("unbekannte Einstellungsdatei: {name}"));
    }
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(dir.join(name))
}

/// Inhalt der Einstellungsdatei, `None`, wenn es sie (noch) nicht gibt.
#[tauri::command]
async fn load_settings(app: tauri::AppHandle, name: String) -> Result<Option<String>, String> {
    let path = settings_path(&app, &name)?;
    match fs::read_to_string(&path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("{}: {e}", path.display())),
    }
}

/// Einstellungsdatei schreiben: erst in eine Zwischendatei, dann umbenennen – ein Absturz
/// mitten im Schreiben hinterlässt so die alte oder die neue Datei, nie eine halbe.
#[tauri::command]
async fn save_settings(app: tauri::AppHandle, name: String, json: String) -> Result<(), String> {
    let path = settings_path(&app, &name)?;
    let dir = path.parent().ok_or("kein Konfigurationsordner")?;
    fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, json).map_err(|e| format!("{}: {e}", tmp.display()))?;
    fs::rename(&tmp, &path).map_err(|e| format!("{}: {e}", path.display()))
}

/// Update-Quellen je Kanal: `latest.json` am neuesten veröffentlichten Release (stabil) bzw. am
/// Vorab-Release mit dem festen Tag `beta`, den `.github/workflows/beta.yml` bei jedem Push auf
/// master neu baut. Die JS-Seite des Updaters kann den Endpunkt nicht wählen, deshalb hier.
const STABLE_URL: &str = "https://github.com/GurkeBoy/radialhorn/releases/latest/download/latest.json";
const BETA_URL: &str = "https://github.com/GurkeBoy/radialhorn/releases/download/beta/latest.json";

/// Zuletzt gefundenes Update, bis es installiert oder durch eine neue Prüfung ersetzt wird.
#[derive(Default)]
struct PendingUpdate(Mutex<Option<Update>>);

/// Was die Oberfläche über ein gefundenes Update anzeigt.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateInfo {
    version: String,
    current_version: String,
    notes: Option<String>,
}

/// Fortschritt beim Herunterladen: bisher geladene Bytes und Gesamtgröße (falls bekannt).
#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Progress {
    downloaded: u64,
    total: Option<u64>,
}

/// Nach einem Update suchen. `channel`: "stable" oder "beta". Ohne öffentlichen Schlüssel in
/// tauri.conf.json (Updater nicht eingerichtet) Fehler "not-configured".
/// Stabil nimmt auch eine niedrigere Version, solange die laufende eine Vorab-Version ist: wer
/// von Beta zurück auf stabil schaltet, bekommt so die aktuelle stabile Version statt erst die
/// nächste.
#[tauri::command]
async fn check_update(
    app: tauri::AppHandle,
    pending: tauri::State<'_, PendingUpdate>,
    channel: String,
) -> Result<Option<UpdateInfo>, String> {
    let configured = app
        .config()
        .plugins
        .0
        .get("updater")
        .and_then(|u| u.get("pubkey"))
        .and_then(|k| k.as_str())
        .is_some_and(|k| !k.trim().is_empty());
    if !configured {
        return Err("not-configured".into());
    }
    let beta = channel == "beta";
    let url = if beta { BETA_URL } else { STABLE_URL };
    let mut builder = app
        .updater_builder()
        .endpoints(vec![url.parse().map_err(|e| format!("{e}"))?])
        .map_err(|e| e.to_string())?;
    if !beta {
        builder = builder.version_comparator(|current, remote| {
            remote.version > current || (!current.pre.is_empty() && remote.version != current)
        });
    }
    let update = builder
        .build()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())?;
    let info = update.as_ref().map(|u| UpdateInfo {
        version: u.version.clone(),
        current_version: u.current_version.clone(),
        notes: u.body.clone(),
    });
    *pending.0.lock().map_err(|e| e.to_string())? = update;
    Ok(info)
}

/// Das zuletzt gefundene Update herunterladen, installieren und die App neu starten.
/// Unter Windows beendet der Installer die App selbst.
#[tauri::command]
async fn install_update(
    app: tauri::AppHandle,
    pending: tauri::State<'_, PendingUpdate>,
    on_progress: Channel<Progress>,
) -> Result<(), String> {
    let update = pending
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .take()
        .ok_or("kein Update gefunden")?;
    let mut downloaded = 0u64;
    update
        .download_and_install(
            |chunk, total| {
                downloaded += chunk as u64;
                let _ = on_progress.send(Progress { downloaded, total });
            },
            || {},
        )
        .await
        .map_err(|e| e.to_string())?;
    app.restart();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(PendingUpdate::default())
        .invoke_handler(tauri::generate_handler![load_settings, save_settings, check_update, install_update])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
