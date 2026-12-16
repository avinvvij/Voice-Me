export const keys: Record<string, number> = {
  KeyA: 0, KeyS: 1, KeyD: 2, KeyF: 3, KeyH: 4, KeyG: 5, KeyZ: 6,
  KeyX: 7, KeyC: 8, KeyV: 9, KeyB: 11, KeyQ: 12, KeyW: 13, KeyE: 14,
  KeyR: 15, KeyY: 16, KeyT: 17, Digit1: 18, Digit2: 19, Digit3: 20,
  Digit4: 21, Digit6: 22, Digit5: 23, Digit9: 25, Digit7: 26, Digit8: 28,
  Digit0: 29, KeyO: 31, KeyU: 32, KeyI: 34, KeyP: 35, KeyL: 37,
  KeyJ: 38, KeyK: 40, KeyN: 45, KeyM: 46, Space: 49,
};

export type Hotkey = {
  code: string;
  option: boolean;
  shift: boolean;
  command: boolean;
  control: boolean;
};
export const whisperModels = {
  'whisper-tiny': { name: 'Whisper Tiny', detail: 'Lowest memory use · 75 MiB' },
  'whisper-base': { name: 'Whisper Base', detail: 'Low memory use · 142 MiB' },
  'whisper-small': { name: 'Whisper Small', detail: 'Balanced memory and accuracy · 466 MiB' },
  whisper: { name: 'Whisper Large V3 Turbo', detail: 'Highest accuracy of these options · 1.5 GiB' },
};
export const qwenModel = { name: 'Qwen3 4B Instruct', detail: 'Optional cleanup · 2.5 GB' };
export type WhisperModel = keyof typeof whisperModels;
export type Model = WhisperModel | 'qwen';

export function recommendWhisper(memoryGiB: number): WhisperModel {
  if (memoryGiB < 8) return 'whisper-tiny';
  if (memoryGiB < 16) return 'whisper-base';
  if (memoryGiB < 24) return 'whisper-small';
  return 'whisper';
}

export type Settings = {
  hotkey: Hotkey;
  appearance: 'dark' | 'light' | 'system';
  whisperModel: WhisperModel;
  language: 'auto' | 'en' | 'hi';
  deviceId: string;
  cleanup: boolean;
  autoPaste: boolean;
  vocabulary: string;
};
export const defaults: Settings = {
  hotkey: { code: 'Space', option: true, shift: true, command: false, control: false },
  appearance: 'dark',
  whisperModel: 'whisper',
  language: 'auto',
  deviceId: '',
  cleanup: false,
  autoPaste: true,
  vocabulary: '',
};
export const maxSeconds = 120;
export type Phase = 'idle' | 'recording' | 'transcribing' | 'cleaning' | 'done' | 'error';
export type ModelStatus = { ready: boolean; progress: number | null; deleting: boolean; error: string };
export type State = {
  settings: Settings;
  phase: Phase;
  message: string;
  transcript: string;
  hotkeyError: string;
  microphone: string;
  accessibility: boolean;
  memoryGiB: number;
  recommendedWhisper: WhisperModel;
  models: Record<Model, ModelStatus>;
};
export type CaptureCommand = { action: 'start' | 'stop'; token: number; deviceId?: string };

export type VoiceAPI = {
  getState(): Promise<State>;
  updateSettings(patch: Partial<Settings>): Promise<State>;
  microphone(): Promise<State>;
  accessibility(): Promise<State>;
  download(model: Model): Promise<void>;
  deleteModel(model: Model): Promise<void>;
  copy(): Promise<void>;
  onState(listener: (state: State) => void): () => void;
  onCapture(listener: (event: CaptureCommand) => void): void;
  audio(token: number, samples: ArrayBuffer): void;
  failed(token: number, message: string): void;
  meter(token: number, level: number): void;
  onMeter(listener: (level: number) => void): void;
};

export function shortcutLabel(key: Hotkey) {
  return [
    key.control && '⌃',
    key.option && '⌥',
    key.shift && '⇧',
    key.command && '⌘',
    key.code.replace(/^(Key|Digit)/, ''),
  ].filter(Boolean).join(' ');
}

declare global {
  interface Window { voice: VoiceAPI }
}
