# Winterlight

Plain HTML, CSS and JavaScript. No build step.

## Spotify setup (once)
1. developer.spotify.com/dashboard > Create app. Tick **Web API** and **Web Playback SDK**.
2. Add redirect URIs, exactly, with the trailing slash:
   - `http://127.0.0.1:5500/` (local)
   - `https://<user>.github.io/<repo>/` (GitHub Pages)
   - `https://<project>.vercel.app/` (Vercel, later)
3. User Management: add each account that will sign in (max 5; the app owner needs Premium).
4. Paste the Client ID into `config.js`.

## Run in VS Code
Open this folder, then use the Live Server extension, or run:

    python -m http.server 5500 --bind 127.0.0.1

Open http://127.0.0.1:5500/ (not `localhost`, Spotify rejects it).

## Deploy
- GitHub Pages: push these files, then Settings > Pages > Deploy from a branch > main / root.
- Vercel: import the repo, Framework Preset "Other", no build command.
