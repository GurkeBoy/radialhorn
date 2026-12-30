import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";

// Regeln des Projekts, die sonst nur als Text in CLAUDE.md und docs/ stünden. Die Meldung sagt, was stattdessen gilt.
const COLOR = "/^(#[0-9a-fA-F]{3,8}|(rgb|hsl)a?\\(.*)$/";
const UI_RULES = [
  { selector: `Literal[value=${COLOR}], Literal[raw=/^0x[0-9a-fA-F]{6}$/], TemplateElement[value.raw=/#[0-9a-fA-F]{6}|rgba?\\(/]`, message: "Farben nur aus theme.js (UI, COLOR, THEME_HEX, SCENE, shadow)." },
  { selector: "JSXText[value=/\\p{L}{3,}/u]:not([value=/^\\s*RADIALHORN\\s*$/])", message: "Keine Texte im Code: Schlüssel in locales/de.js und en.js, hier t(\"…\")." },
];
const INPUT_RULE = { selector: "JSXAttribute[name.name='type'] > Literal[value=/^(range|checkbox)$/]", message: "Regler und Schalter aus components/ui.jsx (Slider, Toggle)." };
const LT_RULE = { selector: "BinaryExpression[operator=/^[<>]=?$/]:has(> MemberExpression[property.name='Lt']):has(> Literal[value!=0])", message: "hasTraktrix(s) statt eines Vergleichs mit s.Lt (Schwelle LT_MIN)." };
const TEST_RULES = [
  { selector: ":matches(FunctionDeclaration, VariableDeclarator)[id.name=/^(edgeCheck|signedVolume|meshVolume)$/]", message: "Netzprüfung nur aus test-helpers.js, keine Kopien." },
  { selector: "MemberExpression[object.name=/^(Date|performance)$/][property.name='now']", message: "Keine Zeitmessung als Prüfung: sie wackelt auf langsamen Rechnern." },
  { selector: "CallExpression:matches([callee.name=/^(it|test)$/], [callee.object.name=/^(it|test)$/], [callee.callee.object.name=/^(it|test)$/])[arguments.length=3] > Literal.arguments:last-child[value<=60000]", message: "Einzel-Timeouts nur über 60 s, sonst gilt testTimeout aus vite.config.js." },
];

export default [
  // validation/prototyp/out: lokale Wegwerf-Skripte (in .gitignore), nicht im Repo – lokal dasselbe prüfen wie die CI
  { ignores: ["dist", "src-tauri", "validation/prototyp/out"] },
  {
    files: ["**/*.{js,jsx,mjs}"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: { ...globals.browser, ...globals.node },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    plugins: { "react-hooks": reactHooks, "react-refresh": reactRefresh },
    rules: {
      ...js.configs.recommended.rules,
      ...reactHooks.configs.recommended.rules,
      "no-unused-vars": ["error", { varsIgnorePattern: "^[A-Z_]" }],
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
    },
  },
  { files: ["src/**/*.{js,jsx}"], ignores: ["src/**/*.test.{js,jsx}", "src/horn-math.js"], rules: { "no-restricted-syntax": ["error", LT_RULE] } },
  {
    files: ["src/App.jsx", "src/components/**/*.jsx"], ignores: ["src/**/*.test.jsx"],
    rules: {
      "no-restricted-syntax": ["error", LT_RULE, INPUT_RULE, ...UI_RULES],
      "no-restricted-imports": ["error", { patterns: [{ group: ["**/brep/**", "**/wavefront/**", "replicad*"], message: "Körper, OpenCascade und Wellenfronten rechnen in Workern, nicht in Komponenten." }] }],
    },
  },
  { files: ["src/components/ui.jsx"], rules: { "no-restricted-syntax": ["error", LT_RULE, ...UI_RULES] } },
  { files: ["src/**/*.test.{js,jsx}", "validation/**/*.test.js"], rules: { "no-restricted-syntax": ["error", ...TEST_RULES] } },
];
