# Codexgram

Telegram bot that proxies your local Codex CLI input/output.

## Features
- `/project <path>` sets the working directory
- `/clear` clears the current session and project
- `/resume <id|index>` sets the current Codex session id
- `/new` starts a fresh Codex session on the next message
- `/continue` shows the current session id
- `/status` shows current settings
- Sends images to Telegram when Codex output includes `![caption](image-path-or-url)` or a standalone image URL/path line
- Optional secure URL uploader fallback for local images (only when direct Telegram upload fails)

## Setup

```bash
npm install
cp .env.example .env
```

Fill in `.env`:
- `TELEGRAM_BOT_TOKEN`
- `ALLOWED_USER_IDS` (comma-separated)
- `CODEX_CMD` and `CODEX_ARGS` if needed

Run:

```bash
npm run dev
```

## Notes
- The bot runs `codex exec resume --last` by default (non-interactive).
- If your Codex CLI prints a session id, set `CODEX_SESSION_REGEX` to auto-capture it.
- Default mode is `CODEX_MODE=exec`, which avoids TTY issues and uses Codex's built-in session resume.
- If you switch to `CODEX_MODE=interactive`, keep `CODEX_USE_PTY=true` and `CODEX_USE_SCRIPT=true` to emulate a TTY.
- Use `PROMPT_PREFIX` to steer Codex responses (for example, avoid mentioning sandboxes).
- For image URL fallback, set `IMAGE_URL_UPLOAD_CMD` to a local command that prints a public URL.
- `IMAGE_URL_UPLOAD_CMD` is executed with `spawn` (no shell), and `{path}` can be used as a placeholder for the local image path.
- Keep `IMAGE_URL_REQUIRE_HTTPS=true` (default) to reject non-HTTPS URLs from uploader output.

## Launchctl (macOS)

Build once, then install:

```bash
npm run build
./scripts/launchctl/install.sh
```

Stop/remove:

```bash
./scripts/launchctl/uninstall.sh
```

Logs:
- `~/.codexgram/logs/codexgram.out.log`
- `~/.codexgram/logs/codexgram.err.log`
