# Kona's Toolbox

A small bilingual collection of browser-based utilities built with React and Vite.

Deployed at [tools.konakona.dev](https://tools.konakona.dev).

- Convert between plain UESTC URLs and WebVPN URLs, download PDFs embedded in announcements, and export course calendars.
- Export public ChatGPT shared conversations as Markdown, self-contained HTML, or ZIP.
- Preview Markdown with GFM, KaTeX, syntax highlighting, and Mermaid.

## Development

```bash
npm install
npm run dev
```

Run `npm run build:api && npm run start:api` in another terminal to enable the API and URL imports. The API requires Node.js 22 or later; saved HTML imports work without it. Run `npm run lint` and `npm run build` before sharing changes. See [DEPLOY.md](DEPLOY.md) for the production setup.


## HTTP API

The tools can be called directly with no API key, browser session, or `Origin` header. See [`public/llms.txt`](public/llms.txt) for concise instructions and [`public/openapi.json`](public/openapi.json) for the full contract, including formats, limits, and error codes. They are served at `/llms.txt` and `/openapi.json`.

```bash
# Export a public ChatGPT share (format: markdown, html, or zip)
curl --fail-with-body https://tools.konakona.dev/api/chatgpt-share/export \
  -H 'Content-Type: application/json' \
  --data '{"url":"https://chatgpt.com/share/<UUID>","format":"markdown"}' \
  -o conversation.md

# Convert a UESTC URL (direction: encode or decode)
curl --fail-with-body https://tools.konakona.dev/api/webvpn/convert \
  -H 'Content-Type: application/json' \
  --data '{"direction":"encode","url":"https://www.uestc.edu.cn/"}'
```

Exports return file bytes, not a JSON wrapper. Errors return a non-2xx status and JSON such as `{"error":"invalid_url"}`, so check the status before treating an output file as an export. Nothing is stored. For local calls, use `http://127.0.0.1:8765`; Vite proxies `/api/*` there during development.

The application is licensed under the [MIT License](LICENSE). The separately served UESTC calendar export script is provided under [GPL-3.0](public/licenses/uestc-course2ics-GPL-3.0.txt).
