import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { keys, qwenModel, shortcutLabel, whisperModels } from './shared';
import type { Hotkey, Model, ModelStatus, Settings, State, WhisperModel } from './shared';

const whisperOptions = Object.keys(whisperModels) as WhisperModel[];
const tabs = ['Dictation', 'Models', 'Vocabulary'] as const;
type Tab = typeof tabs[number];

function Mark() {
  return <img className="mark" src="voice-me-mark.png" alt="" width="36" height="36" />;
}

function Toggle({ checked, onChange, label, disabled = false }: {
  checked: boolean; onChange(value: boolean): void; label: string; disabled?: boolean;
}) {
  return <button type="button" className="switch" role="switch" aria-label={label}
    aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}><span /></button>;
}

function App() {
  const [state, setState] = useState<State>();
  const [tab, setTab] = useState<Tab>('Dictation');
  const [editingKey, setEditingKey] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const shortcutButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const unsubscribe = window.voice.onState(setState);
    void window.voice.getState().then(setState).catch(failed);
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (state?.microphone !== 'granted') return;
    let live = true;
    const refresh = () => {
      void navigator.mediaDevices.enumerateDevices().then(all => {
        if (live) setDevices(all.filter(device => device.kind === 'audioinput' &&
          device.deviceId && device.deviceId !== 'default'));
      }).catch(() => {});
    };
    refresh();
    navigator.mediaDevices.addEventListener('devicechange', refresh);
    return () => {
      live = false;
      navigator.mediaDevices.removeEventListener('devicechange', refresh);
    };
  }, [state?.microphone]);

  function failed(reason: unknown) {
    setError(String(reason instanceof Error ? reason.message : reason).replace(/^.*?: Error: /, ''));
  }

  function run(action: () => Promise<unknown>) {
    setError('');
    void action().catch(failed);
  }

  function save(patch: Partial<Settings>) {
    run(() => window.voice.updateSettings(patch));
  }

  function handleKey(event: React.KeyboardEvent) {
    if (!editingKey) return;
    event.preventDefault();
    if (event.repeat) return;
    if (event.code === 'Escape') {
      setEditingKey(false);
      return;
    }
    if (!Object.hasOwn(keys, event.code)) return;
    if (!(event.metaKey || event.altKey || event.ctrlKey)) {
      setError('Include ⌘, ⌥, or ⌃ in the shortcut.');
      return;
    }
    const hotkey: Hotkey = {
      code: event.code, command: event.metaKey, option: event.altKey,
      shift: event.shiftKey, control: event.ctrlKey,
    };
    setEditingKey(false);
    save({ hotkey });
  }

  if (!state) return <main className="loading"><Mark />{error || 'Opening Voice Me…'}</main>;
  const { settings } = state;
  const readyForDictation = state.models[settings.whisperModel].ready;
  const dictating = state.phase === 'recording' || state.phase === 'transcribing' || state.phase === 'cleaning';
  const download = (id: Model) => run(() => window.voice.download(id));
  const deleteModel = (id: Model) => run(() => window.voice.deleteModel(id));
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand"><Mark /><span>Voice Me</span></div>
        <nav aria-label="Settings">
          {tabs.map(item => <button key={item} type="button" className={tab === item ? 'selected' : ''}
            aria-current={tab === item ? 'page' : undefined} onClick={() => { setTab(item); setError(''); }}>
            <span className="nav-symbol" data-icon={item.toLowerCase()} aria-hidden="true" />
            {item}
          </button>)}
        </nav>
        <div className="sidebar-footer">
          <label htmlFor="appearance">Appearance</label>
          <select id="appearance" value={settings.appearance}
            onChange={event => save({ appearance: event.target.value as Settings['appearance'] })}>
            <option value="dark">Dark</option>
            <option value="light">Light</option>
            <option value="system">System</option>
          </select>
          <div className="sidebar-foot"><span />Local processing</div>
        </div>
      </aside>

      <main className="workspace">
        <header>
          <h1>{tab}</h1>
          <p>{tab === 'Dictation' ? 'Speak into the app you’re already using.' :
            tab === 'Models' ? 'Download once, then dictate offline.' : 'Give transcript cleanup the spellings you use.'}</p>
        </header>
        {(error || state.hotkeyError) && <p className="notice" role="alert">{error || state.hotkeyError}</p>}

        {tab === 'Dictation' && <>
          {!readyForDictation && <div className="setup">
            <div><strong>Set up speech recognition</strong><p>Download or select a Whisper model to begin dictating.</p></div>
            <button className="solid" type="button" onClick={() => setTab('Models')}>View models</button>
          </div>}
          <section className="shortcut-card" aria-labelledby="shortcut-heading">
            <div><h2 id="shortcut-heading">Hold to talk</h2><p>Release the shortcut to transcribe.</p></div>
            <button type="button" className="shortcut" ref={shortcutButton}
              aria-label={editingKey ? 'Press a shortcut' : 'Change shortcut, currently ' + shortcutLabel(settings.hotkey)}
              onClick={() => { setEditingKey(!editingKey); setError(''); shortcutButton.current?.focus(); }}
              onKeyDown={handleKey} onBlur={() => setEditingKey(false)}>
              {editingKey ? 'Press a shortcut…' : shortcutLabel(settings.hotkey).split(' ').map(key => <kbd key={key}>{key}</kbd>)}
            </button>
          </section>

          <h2 className="group-title" id="input-heading">Audio input</h2>
          <section className="card" aria-labelledby="input-heading">
            <div className="row">
              <label htmlFor="input"><strong>Microphone</strong><span>Audio input for dictation.</span></label>
              <select id="input" value={settings.deviceId} onChange={e => save({ deviceId: e.target.value })}>
                <option value="">System default</option>
                {settings.deviceId && !devices.some(item => item.deviceId === settings.deviceId) &&
                  <option value={settings.deviceId}>Saved microphone</option>}
                {devices.map((item, i) => <option key={item.deviceId} value={item.deviceId}>{item.label || `Microphone ${i + 1}`}</option>)}
              </select>
            </div>
            <div className="row">
              <label htmlFor="language"><strong>Spoken language</strong><span>Use auto-detect for multilingual dictation.</span></label>
              <select id="language" value={settings.language}
                onChange={e => save({ language: e.target.value as Settings['language'] })}>
                <option value="auto">Auto-detect</option><option value="en">English</option><option value="hi">Hindi</option>
              </select>
            </div>
            {readyForDictation && <div className="row">
              <div><h2>Speech model</h2><p>{whisperModels[settings.whisperModel].name}</p></div>
              <button type="button" className="outline" onClick={() => setTab('Models')}>Change model</button>
            </div>}
          </section>

          <h2 className="group-title" id="output-heading">Text output</h2>
          <section className="card" aria-labelledby="output-heading">
            <div className="row">
              <div><h2>Clean up transcript</h2><p>{state.models.qwen.ready
                ? 'Remove fillers and polish punctuation with Qwen.' : 'Available after downloading Qwen in Models.'}</p></div>
              <Toggle checked={settings.cleanup && state.models.qwen.ready} disabled={!state.models.qwen.ready}
                onChange={value => save({ cleanup: value })} label="Clean up transcript" />
            </div>
            <div className="row">
              <div><h2>Paste automatically</h2><p>Insert into the field you dictated from.</p></div>
              <Toggle checked={settings.autoPaste} onChange={value => save({ autoPaste: value })} label="Paste automatically" />
            </div>
          </section>

          {(state.microphone !== 'granted' || !state.accessibility) && <section className="card" aria-label="Permissions">
            {state.microphone !== 'granted' && <div className="row">
              <div><h2>Microphone access</h2><p>{state.microphone === 'denied' ?
                'Enable Voice Me in System Settings → Privacy & Security → Microphone.' :
                'Allow Voice Me to listen when you hold the shortcut.'}</p></div>
              <button className="outline" type="button" disabled={state.microphone === 'denied'}
                onClick={() => run(window.voice.microphone)}>Allow</button>
            </div>}
            {!state.accessibility && <div className="row">
              <div><h2>Accessibility access</h2><p>Allow Voice Me to paste in other apps.</p></div>
              <button className="outline" type="button" onClick={() => run(window.voice.accessibility)}>Enable</button>
            </div>}
          </section>}

          {state.transcript && <section className="card transcript">
            <div className="row"><div><h2>Last transcript</h2>{state.message && <p>{state.message}</p>}</div>
              <button type="button" className="outline" onClick={() => run(async () => {
                await window.voice.copy();
                setCopied(true);
                setTimeout(() => setCopied(false), 1200);
              })}>{copied ? 'Copied' : 'Copy'}</button>
            </div>
            <p className="transcript-text">{state.transcript}</p>
          </section>}
        </>}

        {tab === 'Models' && <>
          <h2 className="group-title" id="recognition-models">Speech recognition</h2>
          <p className="model-hint">{whisperModels[state.recommendedWhisper].name} is recommended for this Mac’s {state.memoryGiB} GB of memory. You can use any installed model.</p>
          <section className="card" aria-labelledby="recognition-models">
            {whisperOptions.map(id => <ModelRow key={id} {...whisperModels[id]}
              status={state.models[id]} recommended={id === state.recommendedWhisper}
              active={id === settings.whisperModel}
              onDownload={() => download(id)}
              onSelect={() => save({ whisperModel: id })}
              onDelete={() => deleteModel(id)}
              switchingDisabled={dictating} />)}
          </section>
          <h2 className="group-title" id="cleanup-models">Transcript cleanup</h2>
          <section className="card" aria-labelledby="cleanup-models">
            <ModelRow {...qwenModel} status={state.models.qwen} active={settings.cleanup}
              onDownload={() => download('qwen')} onDelete={() => deleteModel('qwen')}
              deletionDisabled={dictating} />
          </section>
        </>}

        {tab === 'Vocabulary' && <Vocabulary initial={settings.vocabulary} save={value => save({ vocabulary: value })} />}
      </main>
    </div>
  );
}

function ModelRow({
  name, detail, status, recommended, active, onDownload, onSelect, onDelete,
  switchingDisabled, deletionDisabled,
}: {
  name: string;
  detail: string;
  status: ModelStatus;
  recommended?: boolean;
  active?: boolean;
  onDownload(): void;
  onSelect?: () => void;
  onDelete(): void;
  switchingDisabled?: boolean;
  deletionDisabled?: boolean;
}) {
  let action: React.ReactNode;
  if (status.deleting) {
    action = <span role="status">Deleting…</span>;
  } else if (status.ready) {
    action = <div className="model-actions">
      {onSelect && !active
        ? <button type="button" className="outline" disabled={switchingDisabled}
            aria-label={'Use ' + name} onClick={onSelect}>Use model</button>
        : <span className="installed"><span />{active ? 'In use' : 'Installed'}</span>}
      {!active && <button type="button" className="outline model-delete" disabled={deletionDisabled}
        aria-label={'Delete ' + name} onClick={onDelete}>Delete</button>}
    </div>;
  } else if (status.progress === null) {
    action = <button type="button" className={recommended ? 'solid' : 'outline'}
      aria-label={'Download ' + name} onClick={onDownload}>Download</button>;
  } else {
    action = <span role="status">{status.progress}%</span>;
  }
  return <div className="model">
    <div className="row">
      <div><h3>{name}</h3><p>{detail}</p></div>
      {action}
    </div>
    {status.progress !== null && <progress aria-label={name} max="100" value={status.progress} />}
    {status.error && <p className="model-error" role="alert">{status.error}</p>}
  </div>;
}

function Vocabulary({ initial, save }: { initial: string; save(value: string): void }) {
  const [draft, setDraft] = useState(initial);
  return <section className="card vocabulary">
    <label htmlFor="words"><strong>Preferred spellings</strong></label>
    <p id="words-help">Enter names, product names, and technical terms, one per line. Applies when cleanup is enabled.</p>
    <textarea id="words" aria-describedby="words-help" rows={7} maxLength={2000}
      placeholder={'MaxScripts\nBamboo Twist\nPostgreSQL'} value={draft} onChange={event => setDraft(event.target.value)} />
    <button type="button" className="solid" disabled={initial === draft} onClick={() => save(draft)}>Save vocabulary</button>
  </section>;
}

createRoot(document.getElementById('root')!).render(<App />);
