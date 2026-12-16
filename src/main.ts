import {
  app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, nativeTheme, screen, session,
  systemPreferences, Tray, utilityProcess,
} from 'electron';
import type { IpcMainEvent, IpcMainInvokeEvent, UtilityProcess } from 'electron';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { totalmem } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startBridge } from './bridge';
import { startWhisper } from './whisper';
import { downloadModel, models } from './models';
import { defaults, keys, maxSeconds, qwenModel, recommendWhisper, shortcutLabel, whisperModels } from './shared';
import type { Model, Phase, Settings, State, WhisperModel } from './shared';

const dist = dirname(fileURLToPath(import.meta.url));
const bin = app.isPackaged ? join(process.resourcesPath, 'bin') : join(dist, '../bin');
app.setName('Voice Me');
app.setPath('userData', join(app.getPath('appData'), 'Voice Me'));
const settingsPath = join(app.getPath('userData'), 'settings.json');
const modelDir = join(app.getPath('userData'), 'models');
const modelPath = (id: Model) => join(modelDir, models[id].file);
const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);
const memoryGiB = Math.round(totalmem() / 1024 ** 3);
const recommendedWhisper = recommendWhisper(memoryGiB);

let settingsWindow: BrowserWindow | undefined;
let captureWindow: BrowserWindow;
let overlay: BrowserWindow | undefined;
let tray: Tray;
let bridge: ReturnType<typeof startBridge>;
let whisper: ReturnType<typeof startWhisper> | undefined;
let cleanup: UtilityProcess | undefined;
let cleanupId = 0;
let activityTimer: NodeJS.Timeout | undefined;
let captureTimer: NodeJS.Timeout | undefined;
let active: { token: number; settings: Settings; stopping: boolean } | undefined;
let quitting = false;
let updatingSettings = false;

function validate(input: Partial<Settings>): Partial<Settings> {
  const result: Partial<Settings> = {};
  const hotkey = input.hotkey;
  if (hotkey && Object.hasOwn(keys, hotkey.code) &&
      [hotkey.command, hotkey.option, hotkey.shift, hotkey.control].every(value => typeof value === 'boolean') &&
      (hotkey.command || hotkey.option || hotkey.control)) {
    result.hotkey = { ...hotkey };
  }
  if (input.language === 'auto' || input.language === 'en' || input.language === 'hi') result.language = input.language;
  if (input.appearance === 'dark' || input.appearance === 'light' || input.appearance === 'system') {
    result.appearance = input.appearance;
  }
  if (typeof input.whisperModel === 'string' && Object.hasOwn(whisperModels, input.whisperModel)) {
    result.whisperModel = input.whisperModel;
  }
  if (typeof input.deviceId === 'string') result.deviceId = input.deviceId.slice(0, 512);
  if (typeof input.cleanup === 'boolean') result.cleanup = input.cleanup;
  if (typeof input.autoPaste === 'boolean') result.autoPaste = input.autoPaste;
  if (typeof input.vocabulary === 'string') result.vocabulary = input.vocabulary.slice(0, 2000);
  return result;
}

function loadSettings(): Settings {
  const whisperModel = existsSync(modelPath('whisper')) ? 'whisper' : recommendedWhisper;
  try {
    return { ...defaults, whisperModel, ...validate(JSON.parse(readFileSync(settingsPath, 'utf8'))) };
  } catch {
    return { ...defaults, whisperModel };
  }
}
const state: State = {
  settings: loadSettings(),
  phase: 'idle',
  message: '',
  transcript: '',
  hotkeyError: '',
  microphone: 'not-determined',
  accessibility: false,
  memoryGiB,
  recommendedWhisper,
  models: Object.fromEntries((Object.keys(models) as Model[]).map(id =>
    [id, { ready: existsSync(modelPath(id)), progress: null, deleting: false, error: '' }])) as State['models'],
};

function broadcast() {
  for (const window of [settingsWindow, overlay]) {
    if (window && !window.isDestroyed()) window.webContents.send('state', state);
  }
}

function phase(value: Phase, message = '') {
  clearTimeout(activityTimer);
  state.phase = value;
  state.message = message;
  broadcast();
  if (value === 'idle') {
    overlay?.hide();
    return;
  }

  const activity = overlay ?? createActivityWindow();
  const { x, y, width, height } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const [overlayWidth, overlayHeight] = activity.getSize();
  activity.setPosition(Math.round(x + (width - overlayWidth) / 2), y + height - overlayHeight - 22);
  if (!activity.isVisible() && !activity.webContents.isLoadingMainFrame()) activity.showInactive();

  if (value === 'done' || value === 'error') {
    activityTimer = setTimeout(() => {
      state.phase = 'idle';
      overlay?.hide();
      broadcast();
    }, value === 'error' || message !== 'Inserted' ? 4500 : 1300);
  }
}

function createWindow(page: string, options: Electron.BrowserWindowConstructorOptions) {
  const window = new BrowserWindow({
    ...options,
    webPreferences: {
      preload: join(dist, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      ...(page === 'capture' ? { backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' as const } : {}),
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  void window.loadFile(join(dist, page + '.html'));
  return window;
}

function createActivityWindow() {
  const activity = createWindow('activity', {
    width: 352, height: 62, show: false, frame: false, transparent: true, focusable: false,
    alwaysOnTop: true, resizable: false, hasShadow: false, skipTaskbar: true,
    fullscreenable: false,
  });
  activity.setIgnoreMouseEvents(true);
  activity.once('ready-to-show', () => {
    if (state.phase !== 'idle') activity.showInactive();
  });
  overlay = activity;
  return activity;
}

function showSettings() {
  if (!settingsWindow) {
    settingsWindow = createWindow('settings', {
      width: 840, height: 730, minWidth: 680, minHeight: 520, show: false,
      backgroundColor: settingsBackground(), title: 'Voice Me',
    });
    settingsWindow.once('ready-to-show', () => settingsWindow?.show());
    settingsWindow.on('focus', () => void refreshPermissions());
    settingsWindow.on('closed', () => { settingsWindow = undefined; });
  } else {
    if (settingsWindow.isMinimized()) settingsWindow.restore();
    settingsWindow.show();
  }
}

function settingsBackground() {
  return nativeTheme.shouldUseDarkColors ? '#121720' : '#f4f7fb';
}

function updateTray() {
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Voice Me', click: showSettings },
    { label: 'Hold ' + shortcutLabel(state.settings.hotkey) + ' to dictate', enabled: false },
    { label: 'Copy Last Transcript', click: copyTranscript },
    { type: 'separator' },
    { role: 'quit', label: 'Quit Voice Me' },
  ]));
}

function trayIcon() {
  const image = nativeImage.createFromBuffer(readFileSync(join(dist, 'voice-me-tray@2x.png')), { scaleFactor: 2 });
  image.setTemplateImage(true);
  return image;
}

function copyTranscript() {
  if (state.transcript) clipboard.writeText(state.transcript);
}

async function refreshPermissions() {
  state.microphone = systemPreferences.getMediaAccessStatus('microphone');
  try { state.accessibility = await bridge.trusted(); } catch { state.accessibility = false; }
  broadcast();
}

function warmWhisper(model: WhisperModel) {
  if (whisper && !whisper.failed) return whisper;
  whisper = startWhisper(join(bin, 'voice-whisper'), modelPath(model));
  whisper.ready.catch(error => console.error('Whisper startup:', errorMessage(error)));
  return whisper;
}

function cleanupWorker() {
  if (!cleanup) {
    const process = utilityProcess.fork(join(dist, 'cleanup.mjs'), [], { serviceName: 'Voice Me Cleanup' });
    process.once('exit', () => { if (cleanup === process) cleanup = undefined; });
    cleanup = process;
  }
  return cleanup;
}

// Load Qwen ahead of the first dictation so the first cleanup doesn't pay for the model load.
function warmCleanup() {
  if (quitting || !state.settings.cleanup || !state.models.qwen.ready || state.models.qwen.deleting) return;
  cleanupWorker().postMessage({ warm: true, path: modelPath('qwen') });
}

function polish(text: string, vocabulary: string): Promise<string> {
  const worker = cleanupWorker();
  const id = ++cleanupId;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      worker.kill();
      end(new Error('Cleanup timed out.'));
    }, 20_000);
    function onExit() { end(new Error('The cleanup process exited.')); }
    function onMessage(message: { id: number; text?: string; error?: string }) {
      if (message.id !== id) return;
      if (message.error) end(new Error(message.error));
      else end(undefined, message.text);
    }
    function end(error?: Error, result = '') {
      clearTimeout(timeout);
      worker.removeListener('message', onMessage);
      worker.removeListener('exit', onExit);
      if (error) {
        if (cleanup === worker) {
          cleanup = undefined;
          worker.kill();
        }
        reject(error);
      } else resolve(result);
    }
    worker.on('message', onMessage);
    worker.once('exit', onExit);
    worker.postMessage({ id, path: modelPath('qwen'), text, vocabulary });
  });
}

function stopRecording(token: number) {
  if (!active || active.token !== token || active.stopping) return;
  active.stopping = true;
  clearTimeout(captureTimer);
  captureWindow.webContents.send('capture', { action: 'stop', token });
  captureTimer = setTimeout(() => failCapture(token, 'The microphone did not return audio.'), 5000);
}

function failCapture(token: number, message: string) {
  if (!active || active.token !== token) return;
  clearTimeout(captureTimer);
  active = undefined;
  phase('error', message);
}

function onHotkey(event: 'up' | 'down', token: number) {
  if (event === 'up') {
    stopRecording(token);
    return;
  }
  if (active || state.phase === 'transcribing' || state.phase === 'cleaning') return;
  if (updatingSettings) return;
  const { whisperModel } = state.settings;
  if (!state.models[whisperModel].ready) {
    phase('error', 'Download or select a Whisper model in Settings first.');
    return;
  }
  state.microphone = systemPreferences.getMediaAccessStatus('microphone');
  if (state.microphone !== 'granted') {
    phase('error', 'Allow microphone access in Settings first.');
    return;
  }
  warmWhisper(whisperModel);
  warmCleanup();
  active = { token, settings: { ...state.settings }, stopping: false };
  phase('recording', 'Listening');
  captureWindow.webContents.send('capture', { action: 'start', token, deviceId: active.settings.deviceId });
  captureTimer = setTimeout(() => stopRecording(token), maxSeconds * 1000);
}

async function processAudio(token: number, samples: ArrayBuffer) {
  if (!active || active.token !== token || !active.stopping) return;
  const { settings } = active;
  clearTimeout(captureTimer);
  active = undefined;
  if (!(samples instanceof ArrayBuffer) || samples.byteLength % 4 ||
      samples.byteLength < 16000 || samples.byteLength > 16000 * 4 * (maxSeconds + 2)) {
    phase('error', 'Hold the shortcut while speaking.');
    return;
  }

  const audio = new Float32Array(samples);
  const energy = audio.reduce((sum, value) => sum + value * value, 0);
  if (!Number.isFinite(energy) || energy / audio.length < 0.000001) {
    phase('error', 'No speech was detected.');
    return;
  }
  try {
    phase('transcribing', 'Transcribing locally');
    let text = await warmWhisper(settings.whisperModel).transcribe(samples, settings.language);
    if (!text) {
      phase('error', 'No speech was detected.');
      return;
    }

    let note = '';
    if (settings.cleanup && state.models.qwen.ready) {
      phase('cleaning', 'Polishing text');
      try {
        const edited = await polish(text, settings.vocabulary);
        if (edited && edited.length <= text.length * 2 + 20) text = edited;
        else note = 'Raw transcript kept';
      } catch (error) {
        console.error('Cleanup:', errorMessage(error));
        note = 'Cleanup unavailable. Raw transcript kept.';
      }
    }

    state.transcript = text;
    if (settings.autoPaste) {
      try {
        await bridge.paste(text, token);
        phase('done', note || 'Inserted');
      } catch (error) {
        void refreshPermissions();
        phase('done', errorMessage(error));
      }
    } else {
      phase('done', note || 'Transcript ready in Voice Me');
    }
  } catch (error) {
    phase('error', errorMessage(error));
  }
}

function settingsOnly(event: IpcMainInvokeEvent) {
  const window = settingsWindow;
  if (!window || event.sender !== window.webContents) throw new Error('Settings window required.');
  return window;
}

function checkModelId(id: unknown): asserts id is Model {
  if (typeof id !== 'string' || !Object.hasOwn(models, id)) throw new Error('Unknown model.');
}

function checkUnusedModel(id: Model) {
  if (updatingSettings) throw new Error('Wait for the settings update to finish before deleting a model.');
  if (id === state.settings.whisperModel) throw new Error('Switch to another Whisper model before deleting this one.');
  if (id === 'qwen' && state.settings.cleanup) throw new Error('Turn off transcript cleanup before deleting Qwen.');
  if (id === 'qwen' && (active || state.phase === 'transcribing' || state.phase === 'cleaning')) {
    throw new Error('Finish dictating before deleting Qwen.');
  }
}

function stopCleanupWorker() {
  const worker = cleanup;
  if (!worker) return;
  return new Promise<void>((resolve, reject) => {
    const onExit = () => resolve();
    worker.once('exit', onExit);
    if (worker.kill()) return;
    worker.removeListener('exit', onExit);
    if (worker.pid !== undefined) reject(new Error('Could not stop the cleanup model. Please try again.'));
    else resolve();
  });
}
function captureOnly(event: IpcMainEvent) {
  return event.sender === captureWindow.webContents;
}

function wireIPC() {
  ipcMain.handle('get-state', event => {
    if (event.sender !== settingsWindow?.webContents && event.sender !== overlay?.webContents) {
      throw new Error('Voice Me window required.');
    }
    return state;
  });
  ipcMain.handle('settings', async (event, patch: Partial<Settings>) => {
    settingsOnly(event);
    if (updatingSettings || !patch || typeof patch !== 'object') throw new Error('Settings are busy.');
    const previous = state.settings;
    const change = validate(patch);
    const next = { ...previous, ...change };
    const switchingWhisper = next.whisperModel !== previous.whisperModel;
    if (change.hotkey && active) throw new Error('Finish dictating before changing the shortcut.');
    if (switchingWhisper && (active || state.phase === 'transcribing' || state.phase === 'cleaning')) {
      throw new Error('Finish dictating before switching Whisper models.');
    }
    if (switchingWhisper && state.models[next.whisperModel].deleting) {
      throw new Error('This Whisper model is being deleted.');
    }
    if (switchingWhisper && !state.models[next.whisperModel].ready) {
      throw new Error('Download this Whisper model before switching.');
    }
    if (change.cleanup === true && state.models.qwen.deleting) {
      throw new Error('The cleanup model is being deleted.');
    }
    updatingSettings = true;
    try {
      if (change.hotkey) await bridge.bind(next.hotkey);
      const temp = settingsPath + '.tmp';
      writeFileSync(temp, JSON.stringify(next, null, 2), { mode: 0o600 });
      renameSync(temp, settingsPath);
      state.settings = next;
      if (switchingWhisper) {
        const previousWorker = whisper;
        whisper = undefined;
        await previousWorker?.close();
        if (!quitting && !whisper) warmWhisper(next.whisperModel);
      }
      if (change.cleanup === true) warmCleanup();
      if (change.appearance) nativeTheme.themeSource = next.appearance;
      if (change.hotkey) state.hotkeyError = '';
      updateTray();
      broadcast();
      return state;
    } catch (error) {
      if (change.hotkey) {
        try {
          await bridge.bind(previous.hotkey);
        } catch (restoreError) {
          state.hotkeyError = errorMessage(restoreError);
          broadcast();
        }
      }
      throw error;
    } finally {
      updatingSettings = false;
    }
  });
  ipcMain.handle('microphone', async event => {
    settingsOnly(event);
    await systemPreferences.askForMediaAccess('microphone');
    await refreshPermissions();
    return state;
  });
  ipcMain.handle('accessibility', async event => {
    settingsOnly(event);
    state.accessibility = await bridge.trusted(true);
    broadcast();
    return state;
  });
  ipcMain.handle('download', async (event, id: Model) => {
    settingsOnly(event);
    checkModelId(id);
    const status = state.models[id];
    if (status.ready || status.progress !== null || status.deleting) return;
    status.progress = 0;
    status.error = '';
    broadcast();
    try {
      await downloadModel(modelDir, id, value => {
        status.progress = value;
        broadcast();
      });
      status.ready = true;
      if (id === state.settings.whisperModel && !updatingSettings && !quitting) warmWhisper(id);
      if (id === 'qwen') warmCleanup();
    } catch (error) {
      status.error = errorMessage(error);
    } finally {
      status.progress = null;
      broadcast();
    }
  });
  ipcMain.handle('delete-model', async (event, id: Model) => {
    const window = settingsOnly(event);
    checkModelId(id);
    const status = state.models[id];
    if (status.progress !== null) throw new Error('Wait for the download to finish before deleting this model.');
    if (!status.ready || status.deleting) return;
    checkUnusedModel(id);

    status.deleting = true;
    broadcast();
    try {
      const name = id === 'qwen' ? qwenModel.name : whisperModels[id].name;
      const { response } = await dialog.showMessageBox(window, {
        type: 'warning',
        message: `Delete ${name}?`,
        detail: 'This deletes its downloaded model file to free disk space. You can download the model again.',
        buttons: ['Cancel', 'Delete'],
        defaultId: 0,
        cancelId: 0,
      });
      if (response !== 1 || quitting) return;
      checkUnusedModel(id);
      if (id === 'qwen') await stopCleanupWorker();
      await rm(modelPath(id), { force: true });
      status.ready = false;
      status.error = '';
    } finally {
      status.deleting = false;
      broadcast();
    }
  });
  ipcMain.handle('copy', event => { settingsOnly(event); copyTranscript(); });
  ipcMain.on('audio', (event, token, samples) => {
    if (captureOnly(event)) void processAudio(token, samples);
  });
  ipcMain.on('capture-failed', (event, token, message) => {
    if (captureOnly(event)) failCapture(token, message);
  });
  ipcMain.on('meter', (event, token, level) => {
    if (captureOnly(event) && active?.token === token && typeof level === 'number') {
      overlay?.webContents.send('meter', Math.max(0, Math.min(1, level)));
    }
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (tray) showSettings(); });
  app.on('activate', (_event, hasVisibleWindows) => {
    if (tray && !hasVisibleWindows && !settingsWindow) showSettings();
  });
  app.on('window-all-closed', () => {});
  app.on('before-quit', () => {
    quitting = true;
    void whisper?.close();
    cleanup?.kill();
    bridge?.close();
  });

  void app.whenReady().then(async () => {
    nativeTheme.themeSource = state.settings.appearance;
    nativeTheme.on('updated', () => settingsWindow?.setBackgroundColor(settingsBackground()));
    session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
      callback(permission === 'media' && 'mediaTypes' in details && webContents === captureWindow?.webContents &&
        details.mediaTypes?.includes('audio') === true && !details.mediaTypes?.includes('video'));
    });
    wireIPC();
    captureWindow = createWindow('capture', {
      show: false, focusable: false, skipTaskbar: true, paintWhenInitiallyHidden: false,
      backgroundColor: '#171b18',
    });
    captureWindow.setIgnoreMouseEvents(true);
    tray = new Tray(trayIcon());
    tray.setToolTip('Voice Me');
    updateTray();
    bridge = startBridge(join(bin, 'mac-bridge'), onHotkey, error => {
      if (quitting) return;
      state.hotkeyError = error.message;
      if (active) stopRecording(active.token);
      broadcast();
    });
    try {
      await bridge.bind(state.settings.hotkey);
    } catch (error) {
      state.hotkeyError = errorMessage(error);
    }
    void refreshPermissions();
    if (state.models[state.settings.whisperModel].ready && !whisper) warmWhisper(state.settings.whisperModel);
    warmCleanup();
    if (!settingsWindow) showSettings();
  }).catch(error => {
    console.error(error);
    app.exit(1);
  });
}
