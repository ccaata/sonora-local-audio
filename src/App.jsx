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
    return count === 1 ? '1 track' : `${count} tracks`;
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
      if (!response.ok) throw new Error(data.error || 'The link could not be analyzed.');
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
        setClipboardStatus('The clipboard does not contain a YouTube link.');
        return;
      }
      if (autoScannedUrlsRef.current.has(clipboardUrl)) {
        setClipboardStatus('Link already scanned — ignored.');
        return;
      }

      const parsed = new URL(clipboardUrl);
      const inferredMode = parsed.pathname === '/playlist' ? 'playlist' : mode;
      setUrl(clipboardUrl);
      if (inferredMode !== mode) setMode(inferredMode);
      setClipboardStatus('Link detected. Starting analysis…');
      const succeeded = await runInspect(clipboardUrl, inferredMode, 'clipboard');
      setClipboardStatus(succeeded ? 'Link detected and analyzed automatically.' : 'Link detected, but analysis failed.');
    } catch (err) {
      if (err?.name === 'NotAllowedError') {
        setClipboardStatus('Clipboard access was denied. Use Ctrl+V / ⌘V.');
      } else {
        setClipboardStatus('The clipboard could not be read. Use Ctrl+V / ⌘V.');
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
      if (!response.ok) throw new Error(data.error || 'The download could not start.');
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
        setError(data.error || 'The download stopped.');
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
      <nav className="nav shell" aria-label="Main navigation">
        <a className="brand" href="#top" aria-label="Sonora — home">
          <span className="brand-mark"><Icon name="music" size={18} /></span>
          <span>SONORA</span>
        </a>
        <div className="local-badge"><span /> running locally</div>
      </nav>

      <section className="hero shell" id="top">
        <div className="eyebrow"><Icon name="spark" size={15} /> Local audio desk</div>
        <h1>From link to<br/><em>library.</em></h1>
        <p className="hero-copy">Clean audio, embedded artwork, and tags you can correct before export.</p>

        <div className="workspace-card">
          <div className="mode-switch" role="tablist" aria-label="Download type">
            <button className={mode === 'single' ? 'active' : ''} onClick={() => selectMode('single')} role="tab" aria-selected={mode === 'single'}>Single track</button>
            <button className={mode === 'playlist' ? 'active' : ''} onClick={() => selectMode('playlist')} role="tab" aria-selected={mode === 'playlist'}>Playlist / Mix</button>
          </div>

          <form onSubmit={inspect}>
            <label className="field-label" htmlFor="youtube-url">YouTube or YouTube Music link</label>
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
              {url && <button type="button" className="clear-button" onClick={() => { setUrl(''); resetResult(); }} aria-label="Clear link"><Icon name="x" size={17} /></button>}
            </div>
            <p className={`clipboard-hint${clipboardStatus ? ' has-status' : ''}`} aria-live="polite">
              {clipboardStatus || 'Click the field to detect and analyze a YouTube link from your clipboard.'}
            </p>

            <div className="options-row">
              <div>
                <label className="field-label" htmlFor="quality">Export quality</label>
                <select id="quality" value={quality} onChange={(e) => setQuality(e.target.value)}>
                  <option value="320">MP3 · 320 kbps</option>
                  <option value="256">MP3 · 256 kbps</option>
                  <option value="192">MP3 · 192 kbps</option>
                </select>
              </div>
              {mode === 'playlist' && (
                <div>
                  <label className="field-label" htmlFor="limit">Track limit</label>
                  <select id="limit" value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
                    <option value="10">First 10</option>
                    <option value="25">First 25</option>
                    <option value="50">First 50</option>
                    <option value="100">First 100</option>
                  </select>
                </div>
              )}
              <button className="inspect-button" type="submit" disabled={!canInspect}>
                {phase === 'inspecting' ? <span className="spinner" /> : <Icon name="arrow" />}
                {phase === 'inspecting' ? 'Analyzing…' : 'Analyze'}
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
                    <p className="kicker">{mode === 'single' ? 'Metadata detected' : 'Collection detected'}</p>
                    <h2>{preview.title}</h2>
                    <p>{preview.artist || preview.channel || 'Unknown artist'}</p>
                  </div>
                  <span className="verified"><Icon name="check" size={14} /> ready</span>
                </div>

                {mode === 'single' ? (
                  <div className="metadata-grid">
                    <label>Title<input value={metadata.title} onChange={(e) => setMetadata({ ...metadata, title: e.target.value })} maxLength={160} /></label>
                    <label>Artist<input value={metadata.artist} onChange={(e) => setMetadata({ ...metadata, artist: e.target.value })} maxLength={120} /></label>
                    <label>Album <span>optional</span><input value={metadata.album} onChange={(e) => setMetadata({ ...metadata, album: e.target.value })} maxLength={120} /></label>
                  </div>
                ) : preview.entries?.length > 0 && (
                  <ol className="track-list">
                    {preview.entries.slice(0, 4).map((entry, index) => <li key={entry.id || index}><span>{String(index + 1).padStart(2, '0')}</span><b>{entry.title}</b><small>{entry.artist || entry.channel || ''}</small></li>)}
                    {preview.entries.length > 4 && <li className="more-row">+ {preview.entries.length - 4} more tracks</li>}
                  </ol>
                )}

                {phase !== 'downloading' && phase !== 'complete' && (
                  <button className="download-button" onClick={startDownload} disabled={mode === 'single' && (!metadata.title.trim() || !metadata.artist.trim())}>
                    <Icon name="download" /> Download {mode === 'single' ? 'MP3' : 'playlist'}
                  </button>
                )}

                {(phase === 'downloading' || phase === 'complete') && job && (
                  <div className="progress-area" aria-live="polite">
                    <div className="progress-copy"><span>{phase === 'complete' ? 'Export complete' : job.message || 'Preparing audio…'}</span><b>{Math.round(job.progress || 0)}%</b></div>
                    <div className="progress-track"><span style={{ width: `${job.progress || 0}%` }} /></div>
                    {phase === 'complete' && <a className="download-button success" href={`/api/downloads/${job.id}/file`}><Icon name="download" /> Save {job.kind === 'zip' ? 'ZIP' : 'MP3'}</a>}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="trust-strip shell" aria-label="Export details">
        <div><span>01</span><strong>Artwork included</strong><p>The available cover is embedded directly in the file.</p></div>
        <div><span>02</span><strong>Editable tags</strong><p>Correct title, artist, and album before export.</p></div>
        <div><span>03</span><strong>Only on your device</strong><p>The server listens exclusively on 127.0.0.1.</p></div>
      </section>

      <footer className="shell">
        <p>Use Sonora only for content you own, license, or have permission to download.</p>
        <p>320 kbps is the output bitrate; actual quality remains limited by the YouTube source.</p>
      </footer>
    </main>
  );
}

export default App;
