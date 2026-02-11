import * as path from 'node:path';
import * as os from 'node:os';
import * as fs from 'node:fs';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const ConfigSchema = z.object({
  TELEGRAM_BOT_TOKEN: z.string().min(1),
  ALLOWED_USER_IDS: z.string().min(1),
  BOT_NAME: z.string().default('Codexgram'),
  STATE_DIR: z.string().optional(),
  CODEX_CMD: z.string().default('codex'),
  CODEX_MODE: z.enum(['exec', 'interactive']).default('exec'),
  CODEX_ARGS: z.string().default(''),
  PROMPT_PREFIX: z.string().optional(),
  CODEX_RESUME_FLAG: z.string().default('--resume'),
  CODEX_PROMPT_MODE: z.enum(['stdin', 'arg']).default('stdin'),
  CODEX_USE_PTY: z.coerce.boolean().default(true),
  CODEX_SEND_EOF: z.coerce.boolean().default(true),
  CODEX_USE_SCRIPT: z.coerce.boolean().default(true),
  CODEX_TIMEOUT_MS: z.coerce.number().int().positive().default(120000),
  CODEX_SESSION_REGEX: z.string().optional(),
  MAX_OUTPUT_CHARS: z.coerce.number().int().positive().default(12000),
  PROJECT_ROOTS: z.string().optional(),
  IMAGE_URL_UPLOAD_CMD: z.string().optional(),
  IMAGE_URL_REQUIRE_HTTPS: z.coerce.boolean().default(true)
});

const raw = ConfigSchema.parse({
  TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
  ALLOWED_USER_IDS: process.env.ALLOWED_USER_IDS,
  BOT_NAME: process.env.BOT_NAME,
  STATE_DIR: process.env.STATE_DIR,
  CODEX_CMD: process.env.CODEX_CMD,
  CODEX_MODE: process.env.CODEX_MODE,
  CODEX_ARGS: process.env.CODEX_ARGS,
  PROMPT_PREFIX: process.env.PROMPT_PREFIX,
  CODEX_RESUME_FLAG: process.env.CODEX_RESUME_FLAG,
  CODEX_PROMPT_MODE: process.env.CODEX_PROMPT_MODE,
  CODEX_TIMEOUT_MS: process.env.CODEX_TIMEOUT_MS,
  CODEX_SESSION_REGEX: process.env.CODEX_SESSION_REGEX,
  MAX_OUTPUT_CHARS: process.env.MAX_OUTPUT_CHARS,
  PROJECT_ROOTS: process.env.PROJECT_ROOTS,
  IMAGE_URL_UPLOAD_CMD: process.env.IMAGE_URL_UPLOAD_CMD,
  IMAGE_URL_REQUIRE_HTTPS: process.env.IMAGE_URL_REQUIRE_HTTPS
});

function resolveStateDir(input?: string): string {
  if (!input) return path.join(os.homedir(), '.codexgram');
  if (input.startsWith('~')) {
    return path.join(os.homedir(), input.slice(1));
  }
  return input;
}

const stateDir = resolveStateDir(raw.STATE_DIR);
if (!fs.existsSync(stateDir)) {
  fs.mkdirSync(stateDir, { recursive: true });
}

const projectRoots = raw.PROJECT_ROOTS
  ? raw.PROJECT_ROOTS.split(',').map((p) => p.trim()).filter(Boolean)
  : [];

export const config = {
  TELEGRAM_BOT_TOKEN: raw.TELEGRAM_BOT_TOKEN,
  ALLOWED_USER_IDS: raw.ALLOWED_USER_IDS.split(',').map((id) => Number(id.trim())).filter((id) => Number.isFinite(id)),
  BOT_NAME: raw.BOT_NAME,
  STATE_DIR: stateDir,
  STATE_PATH: path.join(stateDir, 'state.json'),
  CODEX_CMD: raw.CODEX_CMD,
  CODEX_MODE: raw.CODEX_MODE,
  CODEX_ARGS: raw.CODEX_ARGS,
  PROMPT_PREFIX: raw.PROMPT_PREFIX,
  CODEX_RESUME_FLAG: raw.CODEX_RESUME_FLAG,
  CODEX_PROMPT_MODE: raw.CODEX_PROMPT_MODE,
  CODEX_USE_PTY: raw.CODEX_USE_PTY,
  CODEX_SEND_EOF: raw.CODEX_SEND_EOF,
  CODEX_USE_SCRIPT: raw.CODEX_USE_SCRIPT,
  CODEX_TIMEOUT_MS: raw.CODEX_TIMEOUT_MS,
  CODEX_SESSION_REGEX: raw.CODEX_SESSION_REGEX,
  MAX_OUTPUT_CHARS: raw.MAX_OUTPUT_CHARS,
  PROJECT_ROOTS: projectRoots,
  IMAGE_URL_UPLOAD_CMD: raw.IMAGE_URL_UPLOAD_CMD,
  IMAGE_URL_REQUIRE_HTTPS: raw.IMAGE_URL_REQUIRE_HTTPS
};
