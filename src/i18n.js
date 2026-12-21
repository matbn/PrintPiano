// src/i18n.js — tiny internationalization layer for PrintPiano (English + Portuguese).
// Pure ESM, no dependencies. English strings are the fallback for every lookup.

export const SUPPORTED = ['en', 'pt'];
export const DEFAULT_LANG = 'en';

// localStorage key used to remember the user's language choice.
const STORAGE_KEY = 'printpiano.lang';

// All user-facing strings. Both languages must expose the same key set.
export const STRINGS = {
  en: {
    appTitle: 'PrintPiano — AR Paper Piano',
    btnStart: 'Start',
    btnStop: 'Stop',
    btnCalibrate: 'Calibrate',
    sourceLabel: 'Source',
    sourceCamera: 'Camera',
    sourceVideoFile: 'Video file',
    videoFileLabel: 'Pick video',
    btnSample: 'Load sample video',
    trackingLabel: 'Show tracking',
    sensLabel: 'Sensitivity',
    langLabel: 'Language',
    canvasLabel: 'Paper piano area',
    hintSetup:
      'Place the printed keyboard under the camera, click Calibrate, click the 4 corners of the printed keyboard (top-left, top-right, bottom-right, bottom-left), then play by touching the paper keys.',
    statusClickStart: 'Click Start',
    statusStarting: 'Starting...',
    statusCameraOff: 'Camera off',
    statusNeedCalibration: 'Camera running. Click Calibrate to start.',
    statusNeedVideo: 'Select a video file or load the sample video first.',
    statusVideoReady: 'Video running. Click Calibrate to start.',
    statusCalibrating:
      'Click the 4 corners of the printed keyboard: top-left, top-right, bottom-right, bottom-left.',
    statusPlaying: 'Playing — touch the paper keys with your fingers.',
    statusInsecureContext:
      'Camera requires a secure context: open this page via http://localhost or HTTPS.',
    statusError: 'Error: {message}',
    nowPlayingNone: '—',
    footerCredit: 'MediaPipe (Apache-2.0) · Web Audio',
    vst3Label: 'VST3',
    vst3Connect: 'Connect host',
    vst3Disconnect: 'Disconnect host',
    vst3Scan: 'Scan plugins',
    vst3Load: 'Load plugin',
    vst3Editor: 'Open editor',
    vst3HostDisconnected: 'VST3 host not connected. Start the native host and click Connect.',
    vst3HostConnecting: 'Connecting to VST3 host...',
    vst3HostConnected: 'VST3 host connected.',
    vst3HostError: 'VST3 host error: {message}',
    vst3NoPlugins: 'No VST3 plugins found.',
    vst3PluginsFound: '{count} VST3 plugin(s) found.',
    vst3Loaded: 'Loaded VST3 plugin: {name}',
    vst3PluginClosed: 'VST3 plugin closed.',
    vst3EditorUnavailable: 'This plugin has no editor window.',
    vst3Responsibility:
      'Plugins you import are your responsibility. Make sure you have the rights to use them.',
    vst3UsePlugin: 'Use VST3 plugin instead of built-in synth'
  },
  pt: {
    appTitle: 'PrintPiano — Piano de Papel em RA',
    btnStart: 'Iniciar',
    btnStop: 'Parar',
    btnCalibrate: 'Calibrar',
    sourceLabel: 'Fonte',
    sourceCamera: 'Câmera',
    sourceVideoFile: 'Arquivo de vídeo',
    videoFileLabel: 'Escolher vídeo',
    btnSample: 'Carregar vídeo de exemplo',
    trackingLabel: 'Exibir rastreamento',
    sensLabel: 'Sensibilidade',
    langLabel: 'Idioma',
    canvasLabel: 'Área do piano de papel',
    hintSetup:
      'Coloque o teclado impresso sob a câmera, clique em Calibrar, clique nos 4 cantos do teclado impresso (superior esquerdo, superior direito, inferior direito, inferior esquerdo) e toque nas teclas do papel para tocar.',
    statusClickStart: 'Clique em Iniciar',
    statusStarting: 'Iniciando...',
    statusCameraOff: 'Câmera desligada',
    statusNeedCalibration: 'Câmera ativa. Clique em Calibrar para começar.',
    statusNeedVideo: 'Escolha um arquivo de vídeo ou carregue o vídeo de exemplo primeiro.',
    statusVideoReady: 'Vídeo ativo. Clique em Calibrar para começar.',
    statusCalibrating:
      'Clique nos 4 cantos do teclado impresso: superior esquerdo, superior direito, inferior direito, inferior esquerdo.',
    statusPlaying: 'Tocando — toque nas teclas do papel com os dedos.',
    statusInsecureContext:
      'A câmera exige um contexto seguro: abra esta página via http://localhost ou HTTPS.',
    statusError: 'Erro: {message}',
    nowPlayingNone: '—',
    footerCredit: 'MediaPipe (Apache-2.0) · Web Audio',
    vst3Label: 'VST3',
    vst3Connect: 'Conectar host',
    vst3Disconnect: 'Desconectar host',
    vst3Scan: 'Procurar plugins',
    vst3Load: 'Carregar plugin',
    vst3Editor: 'Abrir editor',
    vst3HostDisconnected: 'Host VST3 não conectado. Inicie o host nativo e clique em Conectar.',
    vst3HostConnecting: 'Conectando ao host VST3...',
    vst3HostConnected: 'Host VST3 conectado.',
    vst3HostError: 'Erro no host VST3: {message}',
    vst3NoPlugins: 'Nenhum plugin VST3 encontrado.',
    vst3PluginsFound: '{count} plugin(s) VST3 encontrado(s).',
    vst3Loaded: 'Plugin VST3 carregado: {name}',
    vst3PluginClosed: 'Plugin VST3 fechado.',
    vst3EditorUnavailable: 'Este plugin não possui janela de editor.',
    vst3Responsibility:
      'Os plugins que você importa são de sua responsabilidade. Certifique-se de ter os direitos de usá-los.',
    vst3UsePlugin: 'Usar plugin VST3 em vez do sintetizador embutido'
  }
};

// Module-level current language; initialized to the default until initI18n() runs.
let current = DEFAULT_LANG;

// Accepts "pt", "PT", "pt-BR", etc.; anything unknown falls back to the default.
function normalize(lang) {
  if (typeof lang !== 'string') return DEFAULT_LANG;
  const code = lang.trim().toLowerCase().split('-')[0];
  return SUPPORTED.includes(code) ? code : DEFAULT_LANG;
}

// Core lookup: current language -> English fallback -> the key itself.
function lookup(key, params) {
  const table = STRINGS[current] || {};
  let text = table[key];
  if (typeof text !== 'string') text = STRINGS[DEFAULT_LANG][key];
  if (typeof text !== 'string') return key;
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (match, name) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match
  );
}

// Translate a key, optionally filling {name} placeholders from params.
export function t(key, params) {
  return lookup(key, params);
}

// Current language code.
export function getLang() {
  return current;
}

// Apply a language without side effects other than the module state + <html lang>.
function apply(lang) {
  current = normalize(lang);
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = current;
  }
}

// Switch language, persist it, and notify listeners via a window CustomEvent.
export function setLang(lang) {
  apply(lang);
  try {
    window.localStorage.setItem(STORAGE_KEY, current);
  } catch (_) {
    // localStorage may throw (private mode / disabled) — ignore.
  }
  try {
    window.dispatchEvent(new CustomEvent('languagechange', { detail: { lang: current } }));
  } catch (_) {
    // No window available (e.g. non-browser test env) — ignore.
  }
  return current;
}

// Read the persisted language (default when absent/invalid), apply it silently.
export function initI18n() {
  let stored = null;
  try {
    stored = window.localStorage.getItem(STORAGE_KEY);
  } catch (_) {
    // localStorage may throw — fall back to the default language.
  }
  apply(stored || DEFAULT_LANG);
  return current;
}

// Translate every [data-i18n] / [data-i18n-attr] element inside root (default document).
export function applyToDom(root) {
  const scope = root || (typeof document !== 'undefined' ? document : null);
  if (!scope || typeof scope.querySelectorAll !== 'function') return;

  // Plain text nodes: data-i18n="statusReady"
  scope.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (key) el.textContent = t(key);
  });

  // Attribute targets: data-i18n-attr="aria-label:canvasLabel"
  scope.querySelectorAll('[data-i18n-attr]').forEach((el) => {
    const spec = el.getAttribute('data-i18n-attr') || '';
    const sep = spec.indexOf(':');
    if (sep < 0) return;
    const attr = spec.slice(0, sep).trim();
    const key = spec.slice(sep + 1).trim();
    if (attr && key) el.setAttribute(attr, t(key));
  });
}
