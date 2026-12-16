import { contextBridge, ipcRenderer } from 'electron';
import type { VoiceAPI } from './shared';

const api: VoiceAPI = {
  getState: () => ipcRenderer.invoke('get-state'),
  updateSettings: patch => ipcRenderer.invoke('settings', patch),
  microphone: () => ipcRenderer.invoke('microphone'),
  accessibility: () => ipcRenderer.invoke('accessibility'),
  download: model => ipcRenderer.invoke('download', model),
  deleteModel: model => ipcRenderer.invoke('delete-model', model),
  copy: () => ipcRenderer.invoke('copy'),
  onState(listener) {
    const receiver = (_event: unknown, state: Parameters<typeof listener>[0]) => listener(state);
    ipcRenderer.on('state', receiver);
    return () => ipcRenderer.removeListener('state', receiver);
  },
  onCapture: listener => { ipcRenderer.on('capture', (_event, command) => listener(command)); },
  audio: (token, samples) => { ipcRenderer.send('audio', token, samples); },
  failed: (token, message) => { ipcRenderer.send('capture-failed', token, message); },
  meter: (token, level) => { ipcRenderer.send('meter', token, level); },
  onMeter: listener => { ipcRenderer.on('meter', (_event, level) => listener(level)); },
};
contextBridge.exposeInMainWorld('voice', api);
