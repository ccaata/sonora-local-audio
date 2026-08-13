<div align="center">
  <img src="docs/assets/sonora-mark.svg" width="88" alt="Sonora logo" />
  <h1>Sonora</h1>
  <p><strong>Turn authorized YouTube links into a clean, tagged local music library.</strong></p>
  <p>Artwork embedded. Metadata editable. Playlists zipped. Nothing uploaded to a third-party server.</p>

  <p>
    <img alt="Node 22+" src="https://img.shields.io/badge/Node.js-22.12%2B-5FA04E?logo=nodedotjs&logoColor=white" />
    <img alt="Windows" src="https://img.shields.io/badge/Windows-supported-0078D4?logo=windows&logoColor=white" />
    <img alt="macOS" src="https://img.shields.io/badge/macOS-supported-111111?logo=apple&logoColor=white" />
    <img alt="Linux" src="https://img.shields.io/badge/Linux-supported-FCC624?logo=linux&logoColor=111111" />
    <img alt="MIT License" src="https://img.shields.io/badge/license-MIT-c7ff42?labelColor=111111" />
  </p>
</div>

![Sonora interface showing detected artwork and editable metadata](docs/assets/sonora-preview.png)

## Why Sonora?

Most download tools make you choose between an intimidating terminal command and a website full of ads. Sonora is a focused local web app: paste a permitted YouTube link, review the metadata, and save the result.

- **Actually local** — the API binds to `127.0.0.1`; your link is never sent to a Sonora-owned service.
- **Library-ready output** — MP3 export with embedded cover art and ID3 tags.
- **Metadata you control** — edit title, artist, and album before exporting a track.
- **Playlist workflow** — process up to 100 public items and download one ZIP.
- **Fast clipboard flow** — click the URL field to detect and scan a copied YouTube link automatically.
- **No duplicate loop** — the same clipboard URL is dropped after it has already been auto-scanned.
- **Portable setup** — Windows, macOS, and Linux installers prepare yt-dlp and FFmpeg for you.

## Quick start

You need [Node.js 22.12+](https://nodejs.org/). No Python, Homebrew, apt, or winget is required on the automatically supported platforms.

### Windows PowerShell

```powershell
git clone https://github.com/ccaata/sonora-local-audio.git sonora
cd sonora
powershell -ExecutionPolicy Bypass -File .\setup.ps1
npm run dev
```

### macOS / Linux

```bash
git clone https://github.com/ccaata/sonora-local-audio.git sonora
cd sonora
chmod +x setup.sh
./setup.sh
npm run dev
```

Open **http://127.0.0.1:5173**.

Already cloned? The universal command is:

```bash
npm run setup
npm run dev
```

## What gets installed?

Sonora does not silently modify system packages.

1. `npm ci` installs the locked JavaScript dependencies.
2. `ffmpeg-static` provides the FFmpeg build for the current platform.
3. The official yt-dlp release for the detected OS and CPU is downloaded into `.runtime/tools`.
4. The yt-dlp binary is checked against the release's official SHA-256 list before execution.
5. `npm run doctor` executes both tools and reports their real versions and paths.

Use your own binaries by setting `YT_DLP_PATH` and `FFMPEG_PATH` to absolute paths.

## Platform support

| Platform | Automatic setup | Notes |
|---|:---:|---|
| Windows 10/11 x64 | ✅ | PowerShell installer included |
| Windows x86 | ✅ | yt-dlp x86 release selected automatically |
| Windows ARM64 | 🟡 | yt-dlp native; set `FFMPEG_PATH` if npm has no native FFmpeg |
| macOS 10.15+ Intel / Apple Silicon | ✅ | universal yt-dlp binary |
| Linux glibc x64 / ARM64 | ✅ | architecture detected automatically |
| Linux musl / Alpine | 🟡 | supported best-effort; `FFMPEG_PATH` fallback available |

GitHub Actions tests Windows, Ubuntu, and macOS with Node.js 22 and 24.

## Output

| Input | Output |
|---|---|
| One video or YouTube Music track | `.mp3` with cover and editable ID3 tags |
| Public playlist | ordered `.mp3` files inside one `.zip` |
| Public mix exposed as a playlist | `.zip`, subject to what YouTube exposes publicly |

Available MP3 export bitrates: **192**, **256**, and **320 kbps**. The selected bitrate describes the encoded output; it cannot restore detail that is absent from the source stream.

## Commands

```text
npm run setup        Install npm dependencies, yt-dlp, and FFmpeg
npm run doctor       Verify Node.js, yt-dlp, and FFmpeg
npm run dev          Start the Vite UI and local API
npm run check        Run syntax checks and the production build
npm run build        Build the frontend
```

Force-refresh yt-dlp without reinstalling npm packages:

```bash
node scripts/setup.mjs --skip-install --force-tools
```

## How it works

```text
Browser UI (React + Vite)
        │
        │ localhost API
        ▼
Node.js / Express ── validates YouTube URLs and limits playlists
        │
        ├── yt-dlp ── source metadata + best available audio
        ├── FFmpeg ── MP3 conversion + artwork embedding
        └── node-id3 ── user-corrected title / artist / album
                            │
                            ▼
                   Local MP3 or playlist ZIP
```

Completed jobs live under the ignored `.runtime/jobs` directory and can be restored after a server restart until cleanup expires them.

## Privacy and scope

- Sonora does **not** read cookies, passwords, browser profiles, or Safari/Chrome sessions.
- It does **not** expose its API to the LAN by default.
- Personalized `RD…` mixes that YouTube does not expose publicly cannot be fetched without account state.
- It accepts only HTTPS YouTube and YouTube Music video/playlist URLs; channel-wide downloads are intentionally blocked.

## Roadmap

- [ ] Optional FLAC/M4A export without unnecessary transcoding
- [ ] Per-track metadata review for playlists
- [ ] Download history and retry controls
- [ ] Packaged desktop builds
- [ ] Expanded ARM64 CI coverage

Have a good idea? Open an issue. Focused pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

## Troubleshooting

Run the built-in diagnostic first:

```bash
npm run doctor
```

| Symptom | Fix |
|---|---|
| Node is too old | Install the current Node.js LTS release |
| Setup was interrupted | Run `npm run setup` again; partial yt-dlp files are never activated |
| Port 5173 or 8787 is busy | Stop the existing Sonora/dev-server instance |
| Clipboard access is blocked | Use `Ctrl+V` / `⌘V` or allow clipboard access for localhost |
| A personalized mix is unavailable | Save it as a public playlist or paste a public playlist URL |

## Responsible use

Sonora is intended for content you own, content published with a compatible download license, or content you have explicit permission to download. You are responsible for complying with copyright law and the terms that apply to the source.

A YouTube Premium subscription enables official offline playback inside YouTube's apps; it does not automatically grant redistribution or MP3-export rights.

## License

Sonora's source code is released under the [MIT License](LICENSE). yt-dlp, FFmpeg, their builds, and other dependencies retain their own licenses. Review the [yt-dlp license](https://github.com/yt-dlp/yt-dlp/blob/master/LICENSE) and [FFmpeg legal information](https://ffmpeg.org/legal.html) before redistributing bundled binaries.

---

<div align="center">
  <strong>If Sonora saves you time, consider starring the repository.</strong><br />
  It helps other people discover a clean local alternative.
</div>
