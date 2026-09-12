import { useEffect, useRef, useState, useCallback } from 'react';
import type {
  Health, Settings, StreamEvent, Turn, SaathiApi,
} from '../shared/types.ts';
import type { JSX, KeyboardEvent } from 'react';

declare global {
  interface Window { saathi: SaathiApi }
}

const api = window.saathi;

type View = 'chat' | 'settings';

interface Line extends Turn {
  streaming?: boolean;
  error?: string;
  tool?: string;
}

export function App(): JSX.Element {
  const [view, setView] = useState<View>('chat');
  const [lines, setLines] = useState<Line[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [elevated, setElevated] = useState(false);
  const [stripDismissed, setStripDismissed] = useState(false);
  const [health, setHealth] = useState<Health>();

  const threadRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Open a session and find out whether we even have a key yet.
  useEffect(() => {
    void (async () => {
      const [session, h] = await Promise.all([api.open(), api.getHealth()]);
      setLines(session.transcript);
      setHealth(h);
      if (!h.authOk) setView('settings');
    })();
  }, []);

  useEffect(() => api.onFocusInput(() => inputRef.current?.focus()), []);

  // Stick to the bottom as the reply streams in.
  useEffect(() => {
    const el = threadRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines]);

  useEffect(() => {
    return api.onStream((ev: StreamEvent) => {
      setLines((prev) => {
        const next = [...prev];
        const tail = next[next.length - 1];

        switch (ev.type) {
          case 'text': {
            if (tail?.role === 'assistant' && tail.streaming) {
              next[next.length - 1] = { ...tail, text: tail.text + ev.delta, tool: undefined };
            } else {
              next.push({
                role: 'assistant', text: ev.delta,
                createdAt: Date.now(), streaming: true,
              });
            }
            return next;
          }
          case 'tool': {
            if (ev.phase !== 'start') return next;
            const label = ev.name === 'search_memory' ? 'thinking back…'
              : ev.name === 'read_journal' ? 'looking at the last few days…'
              : 'checking…';
            if (tail?.role === 'assistant' && tail.streaming) {
              next[next.length - 1] = { ...tail, tool: label };
            } else {
              next.push({
                role: 'assistant', text: '', createdAt: Date.now(),
                streaming: true, tool: label,
              });
            }
            return next;
          }
          case 'safety':
            setElevated(true);
            setStripDismissed(false);
            return next;
          case 'error':
            next.push({
              role: 'assistant', text: '', createdAt: Date.now(), error: ev.message,
            });
            return next;
          case 'done':
            if (tail?.streaming) {
              next[next.length - 1] = { ...tail, streaming: false, tool: undefined };
            }
            return next;
        }
      });

      if (ev.type === 'done' || ev.type === 'error') {
        setBusy(false);
        void api.getHealth().then(setHealth);
      }
    });
  }, []);

  const submit = useCallback(() => {
    const text = draft.trim();
    if (!text || busy) return;
    setLines((prev) => [...prev, { role: 'user', text, createdAt: Date.now() }]);
    setDraft('');
    setBusy(true);
    api.send(text);
  }, [draft, busy]);

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
    if (e.key === 'Escape') api.hide();
  };

  return (
    <div className="app">
      <div className="bar">
        <h1>Saathi</h1>
        {view === 'chat'
          ? <button onClick={() => setView('settings')}>settings</button>
          : <button onClick={() => setView('chat')}>done</button>}
      </div>

      {view === 'settings'
        ? <SettingsPane health={health} onHealth={setHealth} />
        : (
          <>
            <div className="thread" ref={threadRef}>
              {lines.length === 0 && (
                <div className="empty">
                  Kuch bhi bol.{'\n'}
                  Whatever's on your mind.
                </div>
              )}
              {lines.map((l, i) => <Message key={i} line={l} />)}
            </div>

            {elevated && !stripDismissed && (
              <HelplineStrip onClose={() => setStripDismissed(true)} />
            )}

            <div className="composer">
              <textarea
                ref={inputRef}
                rows={1}
                value={draft}
                placeholder={busy ? '…' : 'bol kya hua'}
                onChange={(e) => {
                  setDraft(e.target.value);
                  e.target.style.height = 'auto';
                  e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
                }}
                onKeyDown={onKeyDown}
                autoFocus
              />
              {busy
                ? <button className="go" onClick={() => api.stop()}>stop</button>
                : <button className="go" disabled={!draft.trim()} onClick={submit}>↵</button>}
            </div>
          </>
        )}
    </div>
  );
}

function Message({ line }: { line: Line }): JSX.Element {
  if (line.error) return <div className="msg from-saathi"><div className="err">{line.error}</div></div>;

  const mine = line.role === 'user';
  return (
    <div className={`msg ${mine ? 'from-me' : 'from-saathi'}`}>
      <div className="body">
        {line.tool && !line.text && <span className="tool">{line.tool}</span>}
        {line.text}
        {line.streaming && line.text && <span className="caret" />}
      </div>
    </div>
  );
}

function HelplineStrip({ onClose }: { onClose: () => void }): JSX.Element {
  const [items, setItems] = useState<Array<{ name: string; numbers: string[] }>>([]);
  useEffect(() => { void api.getResources().then(setItems); }, []);

  return (
    <div className="strip">
      <div className="nums">
        {items.slice(0, 3).map((r) => (
          <div key={r.name}><b>{r.name}</b> {r.numbers.join(' · ')}</div>
        ))}
      </div>
      <button className="close" onClick={onClose} title="hide">×</button>
    </div>
  );
}

function SettingsPane({
  health, onHealth,
}: { health?: Health; onHealth: (h: Health) => void }): JSX.Element {
  const [settings, setSettings] = useState<Settings>();
  const [key, setKey] = useState('');
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<string>();

  useEffect(() => { void api.getSettings().then(setSettings); }, []);

  const saveKey = async (): Promise<void> => {
    setChecking(true);
    setResult(undefined);
    const r = await api.setApiKey(key);
    setChecking(false);
    setResult(r.ok ? 'Key works.' : (r.error ?? 'Key was rejected.'));
    if (r.ok) {
      setKey('');
      onHealth(await api.getHealth());
    }
  };

  return (
    <div className="pane">
      {!health?.authOk && (
        <>
          <h2>One thing before we start</h2>
          <p>
            Saathi needs its own Anthropic API key — your Claude subscription can't be
            used by a separate app. Create one at{' '}
            <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">
              console.anthropic.com
            </a>{' '}
            and paste it here. It's stored in your macOS Keychain and never written to
            disk in plaintext.
          </p>
        </>
      )}

      <div className="field">
        <label>Anthropic API key</label>
        <input
          type="password"
          placeholder={health?.authOk ? '•••• already set — paste a new one to replace' : 'sk-ant-…'}
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
      </div>
      <button className="primary" disabled={!key.trim() || checking} onClick={() => void saveKey()}>
        {checking ? 'checking…' : 'save key'}
      </button>
      {result && <p style={{ marginTop: 8 }} className={result === 'Key works.' ? 'ok' : 'bad'}>{result}</p>}

      {settings && (
        <>
          <h2>Model</h2>
          <div className="field">
            <select
              value={settings.model}
              onChange={(e) => {
                const model = e.target.value as Settings['model'];
                setSettings({ ...settings, model });
                void api.setSettings({ model });
              }}
            >
              <option value="claude-opus-5">Opus 5 — deepest, ~$10–20/mo</option>
              <option value="claude-sonnet-5">Sonnet 5 — balanced, ~$4–8/mo</option>
              <option value="claude-haiku-4-5">Haiku 4.5 — cheapest</option>
            </select>
          </div>

          <h2>Startup</h2>
          <div className="field">
            <label style={{ textTransform: 'none', letterSpacing: 0 }}>
              <input
                type="checkbox"
                style={{ marginRight: 8, width: 'auto' }}
                checked={settings.openAtLogin}
                onChange={(e) => {
                  const openAtLogin = e.target.checked;
                  setSettings({ ...settings, openAtLogin });
                  void api.setSettings({ openAtLogin });
                }}
              />
              Start Saathi when I log in
            </label>
          </div>
        </>
      )}

      <div className="rows">
        <div className="row"><span>Spent today</span><b>${(health?.spendUsdToday ?? 0).toFixed(3)}</b></div>
        <div className="row"><span>Spent all time</span><b>${(health?.spendUsd ?? 0).toFixed(2)}</b></div>
        <div className="row"><span>Things remembered</span><b>{health?.turnsStored ?? 0}</b></div>
        <div className="row"><span>Your data</span><b>{health?.dbPath ?? ''}</b></div>
      </div>
      <p style={{ marginTop: 10, fontSize: 12 }}>
        ⌥Space opens Saathi from anywhere. Esc hides it.
      </p>
    </div>
  );
}
