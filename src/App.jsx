import { useEffect, useMemo, useRef, useState } from 'react';

const initialMetadata = { title: '', artist: '', album: '' };

function extractYouTubeUrl(text) {
  if (typeof text !== 'string') return '';
  const match = text.match(/https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)\/[^\s<>'"]+/i);
  if (!match) return '';
  try {
    const parsed = new URL(match[0].replace(/[),.;!?]+$/, ''));
    parsed.hash = '';
    ['feature', 'si', 'pp', 'utm_source', 'utm_medium', 'utm_campaign'].forEach((key) => parsed.searchParams.delete(key));
    return parsed.toString();
  } catch {
    return '';
  }
}

const Icon = ({ name, size = 20 }) => {
  const paths = {
    arrow: <><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></>,
    check: <path d="m5 12 4 4L19 6"/>,
    download: <><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></>,
    link: <><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></>,
    music: <><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></>,
    spark: <path d="m12 3 1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3Z"/>,
    x: <><path d="m6 6 12 12"/><path d="m18 6-12 12"/></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
};

function App() {
  const [mode, setMode] = useState('single');
  const [url, setUrl] = useState('');
  const [limit, setLimit] = useState(25);
  const [quality, setQuality] = useState('320');
  const [preview, setPreview] = useState(null);
  const [metadata, setMetadata] = useState(initialMetadata);
  const [phase, setPhase] = useState('idle');
  const [error, setError] = useState('');
  const [job, setJob] = useState(null);
  const [clipboardStatus, setClipboardStatus] = useState('');
  const pollRef = useRef(null);
  const autoScannedUrlsRef = useRef(new Set());
  const clipboardInFlightRef = useRef(false);

  const isBusy = phase === 'inspecting' || phase === 'downloading';
  const canInspect = url.trim().length > 8 && !isBusy;
  const itemLabel = useMemo(() => {
    if (!preview) return '';
    const count = preview.count || 1;
    return count === 1 ? '1 piesă' : `${count} piese`;
  }, [preview]);

  useEffect(() => () => clearInterval(pollRef.current), []);

  const resetResult = () => {
    clearInterval(pollRef.current);
    setPreview(null);
    setJob(null);
    setError('');
    setPhase('idle');
  };

  const selectMode = (nextMode) => {
    setMode(nextMode);
    resetResult();
  };

  const runInspect = async (targetUrl, targetMode = mode, source = 'manual') => {
    setPhase('inspecting');
    setError('');
    setPreview(null);
    setJob(null);
    try {
      const response = await fetch('/api/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: targetUrl.trim(), mode: targetMode, limit }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Linkul nu a putut fi analizat.');
      setPreview(data);
      setMetadata({
        title: data.title || '',
        artist: data.artist || '',
        album: data.album || '',
      });
      setPhase('ready');
      if (source === 'clipboard') autoScannedUrlsRef.current.add(targetUrl);
      return true;
    } catch (err) {
      setError(err.message);
      setPhase('error');
      return false;
    }
  };

  const inspect = (event) => {
    event.preventDefault();
    setClipboardStatus('');
    runInspect(url, mode, 'manual');
  };

  const inspectClipboard = async () => {
    if (isBusy || clipboardInFlightRef.current || !navigator.clipboard?.readText) return;
    clipboardInFlightRef.current = true;
    try {
      const clipboardText = await navigator.clipboard.readText();
      const clipboardUrl = extractYouTubeUrl(clipboardText);
      if (!clipboardUrl) {
        setClipboardStatus('Clipboard-ul nu conține un link YouTube.');
        return;
      }
      if (autoScannedUrlsRef.current.has(clipboardUrl)) {
        setClipboardStatus('Link deja scanat — ignorat.');
        return;
      }

      const parsed = new URL(clipboardUrl);
      const inferredMode = parsed.pathname === '/playlist' ? 'playlist' : mode;
      setUrl(clipboardUrl);
      if (inferredMode !== mode) setMode(inferredMode);
      setClipboardStatus('Link preluat. Pornesc analiza…');
      const succeeded = await runInspect(clipboardUrl, inferredMode, 'clipboard');
      setClipboardStatus(succeeded ? 'Link preluat și analizat automat.' : 'Link preluat, dar analiza a eșuat.');
    } catch (err) {
      if (err?.name === 'NotAllowedError') {
        setClipboardStatus('Accesul la clipboard nu este permis. Folosește ⌘V.');
      } else {
        setClipboardStatus('Nu am putut citi clipboard-ul. Folosește ⌘V.');
      }
    } finally {
      clipboardInFlightRef.current = false;
    }
  };

  const startDownload = async () => {
    setPhase('downloading');
    setError('');
    try {
      const response = await fetch('/api/downloads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: url.trim(),
          mode,
          limit,
          quality,
          metadata: mode === 'single' ? metadata : null,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Descărcarea nu a putut porni.');
      setJob(data);
      pollRef.current = setInterval(() => pollJob(data.id), 800);
      pollJob(data.id);
    } catch (err) {
      setError(err.message);
      setPhase('error');
    }
  };

  const pollJob = async (id) => {
    try {
      const response = await fetch(`/api/downloads/${id}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Nu pot citi progresul.');
      setJob(data);
      if (data.status === 'complete') {
        clearInterval(pollRef.current);
        setPhase('complete');
      }
      if (data.status === 'error') {
        clearInterval(pollRef.current);
        setError(data.error || 'Descărcarea s-a oprit.');
        setPhase('error');
      }
    } catch (err) {
      clearInterval(pollRef.current);
      setError(err.message);
      setPhase('error');
    }
  };

  return (
    <main>
      <nav className="nav shell" aria-label="Navigare principală">
        <a className="brand" href="#top" aria-label="Sonora — început">
          <span className="brand-mark"><Icon name="music" size={18} /></span>
          <span>SONORA</span>
        </a>
        <div className="local-badge"><span /> rulează local</div>
      </nav>

      <section className="hero shell" id="top">
        <div className="eyebrow"><Icon name="spark" size={15} /> Local audio desk</div>
        <h1>Din link în<br/><em>bibliotecă.</em></h1>
        <p className="hero-copy">Audio curat, artwork încorporat și taguri pe care le poți corecta înainte de export.</p>

        <div className="workspace-card">
          <div className="mode-switch" role="tablist" aria-label="Tip descărcare">
            <button className={mode === 'single' ? 'active' : ''} onClick={() => selectMode('single')} role="tab" aria-selected={mode === 'single'}>O piesă</button>
            <button className={mode === 'playlist' ? 'active' : ''} onClick={() => selectMode('playlist')} role="tab" aria-selected={mode === 'playlist'}>Playlist / Mix</button>
          </div>

          <form onSubmit={inspect}>
            <label className="field-label" htmlFor="youtube-url">Link YouTube sau YouTube Music</label>
            <div className="url-field">
              <Icon name="link" />
              <input
                id="youtube-url"
                type="url"
                inputMode="url"
                placeholder={mode === 'single' ? 'https://youtube.com/watch?v=…' : 'https://youtube.com/playlist?list=…'}
                value={url}
                onChange={(e) => { setUrl(e.target.value); if (phase !== 'idle') resetResult(); }}
                onClick={inspectClipboard}
                required
                autoComplete="off"
              />
              {url && <button type="button" className="clear-button" onClick={() => { setUrl(''); resetResult(); }} aria-label="Șterge linkul"><Icon name="x" size={17} /></button>}
            </div>
            <p className={`clipboard-hint${clipboardStatus ? ' has-status' : ''}`} aria-live="polite">
              {clipboardStatus || 'Click în câmp: preiau și analizez automat linkul YouTube din clipboard.'}
            </p>

            <div className="options-row">
              <div>
                <label className="field-label" htmlFor="quality">Calitate export</label>
                <select id="quality" value={quality} onChange={(e) => setQuality(e.target.value)}>
                  <option value="320">MP3 · 320 kbps</option>
                  <option value="256">MP3 · 256 kbps</option>
                  <option value="192">MP3 · 192 kbps</option>
                </select>
              </div>
              {mode === 'playlist' && (
                <div>
                  <label className="field-label" htmlFor="limit">Limită piese</label>
                  <select id="limit" value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
                    <option value="10">Primele 10</option>
                    <option value="25">Primele 25</option>
                    <option value="50">Primele 50</option>
                    <option value="100">Primele 100</option>
                  </select>
                </div>
              )}
              <button className="inspect-button" type="submit" disabled={!canInspect}>
                {phase === 'inspecting' ? <span className="spinner" /> : <Icon name="arrow" />}
                {phase === 'inspecting' ? 'Analizez…' : 'Analizează'}
              </button>
            </div>
          </form>

          {error && <div className="error-box" role="alert">{error}</div>}

          {preview && (
            <div className="preview-panel">
              <div className="cover-wrap">
                {preview.thumbnail ? <img src={preview.thumbnail} alt="Artwork detectat" /> : <div className="cover-fallback"><Icon name="music" size={28} /></div>}
                <span>{itemLabel}</span>
              </div>
              <div className="preview-body">
                <div className="preview-head">
                  <div>
                    <p className="kicker">{mode === 'single' ? 'Metadate detectate' : 'Colecție detectată'}</p>
                    <h2>{preview.title}</h2>
                    <p>{preview.artist || preview.channel || 'Artist necunoscut'}</p>
                  </div>
                  <span className="verified"><Icon name="check" size={14} /> gata</span>
                </div>

                {mode === 'single' ? (
                  <div className="metadata-grid">
                    <label>Titlu<input value={metadata.title} onChange={(e) => setMetadata({ ...metadata, title: e.target.value })} maxLength={160} /></label>
                    <label>Artist<input value={metadata.artist} onChange={(e) => setMetadata({ ...metadata, artist: e.target.value })} maxLength={120} /></label>
                    <label>Album <span>opțional</span><input value={metadata.album} onChange={(e) => setMetadata({ ...metadata, album: e.target.value })} maxLength={120} /></label>
                  </div>
                ) : preview.entries?.length > 0 && (
                  <ol className="track-list">
                    {preview.entries.slice(0, 4).map((entry, index) => <li key={entry.id || index}><span>{String(index + 1).padStart(2, '0')}</span><b>{entry.title}</b><small>{entry.artist || entry.channel || ''}</small></li>)}
                    {preview.entries.length > 4 && <li className="more-row">+ încă {preview.entries.length - 4} piese</li>}
                  </ol>
                )}

                {phase !== 'downloading' && phase !== 'complete' && (
                  <button className="download-button" onClick={startDownload} disabled={mode === 'single' && (!metadata.title.trim() || !metadata.artist.trim())}>
                    <Icon name="download" /> Descarcă {mode === 'single' ? 'MP3' : 'playlistul'}
                  </button>
                )}

                {(phase === 'downloading' || phase === 'complete') && job && (
                  <div className="progress-area" aria-live="polite">
                    <div className="progress-copy"><span>{phase === 'complete' ? 'Export terminat' : job.message || 'Pregătesc audio…'}</span><b>{Math.round(job.progress || 0)}%</b></div>
                    <div className="progress-track"><span style={{ width: `${job.progress || 0}%` }} /></div>
                    {phase === 'complete' && <a className="download-button success" href={`/api/downloads/${job.id}/file`}><Icon name="download" /> Salvează {job.kind === 'zip' ? 'ZIP-ul' : 'MP3-ul'}</a>}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="trust-strip shell" aria-label="Detalii export">
        <div><span>01</span><strong>Artwork inclus</strong><p>Coperta disponibilă este scrisă direct în fișier.</p></div>
        <div><span>02</span><strong>Taguri editabile</strong><p>Titlu, artist și album corectabile înainte de export.</p></div>
        <div><span>03</span><strong>Doar pe dispozitivul tău</strong><p>Serverul ascultă exclusiv pe 127.0.0.1.</p></div>
      </section>

      <footer className="shell">
        <p>Folosește Sonora numai pentru conținut propriu, licențiat sau pentru care ai permisiune.</p>
        <p>320 kbps este formatul exportului; calitatea reală rămâne limitată de sursa YouTube.</p>
      </footer>
    </main>
  );
}

export default App;
