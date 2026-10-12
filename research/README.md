# research/

Gitignored working area for the reference-app investigation. Only this README and `evidence-summary/` are committed.

- `reference-copy/` — copy of `app.asar`, `app.asar.unpacked`, `Info.plist` from `/Applications/Wispr Flow.app` (proprietary; never commit or ship).
- `extracted/` — `@electron/asar extract` of the copy, used for reading minified bundles (proprietary; never commit or ship).
- `rea-output/` — raw REA Evidence JSON (42 MB) and stderr progress log.
- `evidence-summary/` — small, non-proprietary summaries (hashes, REA evidence IDs, coverage and limitations).

Reproduce:

```bash
cp -R "/Applications/Wispr Flow.app/Contents/Resources/app.asar" "/Applications/Wispr Flow.app/Contents/Resources/app.asar.unpacked" research/reference-copy/
PATH="$HOME/.nvm/versions/node/v22.23.3/bin:$PATH" npx -y rea-agents@6.4.0 analyze-javascript-application "$PWD/research/reference-copy/app.asar" \
  --integrity-policy record-and-continue --format json --full-output --max-heap-mb 6144 > research/rea-output/analyze-js-full.json
```
