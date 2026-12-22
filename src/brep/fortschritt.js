/**
 * Fortschritt langer Bau- und Prüfläufe: meldet die Etappe an einen Haken, falls einer gesetzt ist (globalThis.__radialhornFortschritt –
 * die Testvorbereitung fortschritt-setup.js schreibt damit eine Datei für den Anzeiger, Skripte geben sie aus). Im Export ohne Wirkung.
 */
export const step = text => globalThis.__radialhornFortschritt?.(text);
