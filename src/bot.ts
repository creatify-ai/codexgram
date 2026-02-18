import { Bot, Context, InputFile } from 'grammy';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { config } from './config.js';
import { runCodex } from './codex.js';
import { appendSessionId, clearChatState, getChatState, updateChatState } from './state.js';
import { chunkText, escapeMarkdownV2, isWithinRoots, normalizePath, splitArgs } from './utils.js';

const inFlight = new Map<number, boolean>();
const typingIntervals = new Map<number, NodeJS.Timeout>();

function isAllowed(ctx: Context): boolean {
  const userId = ctx.from?.id;
  if (!userId) return false;
  return config.ALLOWED_USER_IDS.includes(userId);
}

async function sendMarkdown(ctx: Context, text: string): Promise<void> {
  const escaped = escapeMarkdownV2(text);
  const chunks = chunkText(escaped, 3500);
  for (const chunk of chunks) {
    await ctx.reply(chunk, { parse_mode: 'MarkdownV2' });
  }
}

type OutgoingImage = {
  source: { type: 'url'; value: string } | { type: 'file'; value: string };
  caption?: string;
};

function isImageUrl(value: string): boolean {
  return /^https?:\/\/\S+\.(?:png|jpe?g|gif|webp)(?:\?\S*)?$/i.test(value);
}

function isLikelyImagePath(value: string): boolean {
  return /^(?:~\/|\.{1,2}\/|\/)?[^\n]+\.(?:png|jpe?g|gif|webp)$/i.test(value);
}

function resolveLocalImagePath(raw: string, cwd?: string): string | null {
  const trimmed = raw.trim();
  const noQuotes = trimmed.replace(/^['"]|['"]$/g, '');
  const expanded = noQuotes.startsWith('~/')
    ? path.join(process.env.HOME ?? '', noQuotes.slice(2))
    : noQuotes;
  const resolved = path.isAbsolute(expanded)
    ? expanded
    : path.resolve(cwd ?? process.cwd(), expanded);
  if (!fs.existsSync(resolved)) return null;
  if (!fs.statSync(resolved).isFile()) return null;
  if (!isLikelyImagePath(resolved)) return null;
  return resolved;
}

function parseMarkdownImageTarget(rawTarget: string): string {
  const target = rawTarget.trim();
  const angleWrapped = target.match(/^<(.+)>$/);
  if (angleWrapped) return angleWrapped[1].trim();

  // Handle optional title: ![alt](path "title") or ![alt](path 'title')
  const withTitle = target.match(/^(.+?)\s+(?:"[^"]*"|'[^']*')$/);
  if (withTitle) return withTitle[1].trim();
  return target;
}

function collectImagesFromOutput(text: string, cwd?: string): { images: OutgoingImage[]; remainingText: string } {
  const images: OutgoingImage[] = [];
  const seen = new Set<string>();
  let remainingText = text;
  const unresolvedMarkdownTargets: Array<{ alt?: string; target: string; raw: string }> = [];

  function addLocalImage(resolvedPath: string, caption?: string): void {
    const key = `file:${resolvedPath}`;
    if (seen.has(key)) return;
    seen.add(key);
    images.push({ source: { type: 'file', value: resolvedPath }, caption });
  }

  const markdownImageRegex = /!\[([^\]]*)\]\(([^)]+)\)/g;
  remainingText = remainingText.replace(markdownImageRegex, (fullMatch: string, alt: string, rawTarget: string) => {
    const candidate = parseMarkdownImageTarget(rawTarget);
    if (isImageUrl(candidate)) {
      const key = `url:${candidate}`;
      if (!seen.has(key)) {
        seen.add(key);
        images.push({ source: { type: 'url', value: candidate }, caption: alt.trim() || undefined });
      }
      return '';
    }

    const resolvedPath = resolveLocalImagePath(candidate, cwd);
    if (resolvedPath) {
      addLocalImage(resolvedPath, alt.trim() || undefined);
      return '';
    }

    unresolvedMarkdownTargets.push({ alt: alt.trim() || undefined, target: candidate, raw: fullMatch });
    return fullMatch;
  });

  // Pick up absolute/backticked paths that appear inline in sentences.
  remainingText = remainingText.replace(/`([^`\n]+\.(?:png|jpe?g|gif|webp))`/gi, (full, candidate: string) => {
    const resolvedPath = resolveLocalImagePath(candidate, cwd);
    if (!resolvedPath) return full;
    addLocalImage(resolvedPath);
    return '';
  });
  remainingText = remainingText.replace(
    /(^|\s)(\/[^\s`'"()<>]+\.(?:png|jpe?g|gif|webp))/gi,
    (full, lead: string, candidate: string) => {
      const resolvedPath = resolveLocalImagePath(candidate, cwd);
      if (!resolvedPath) return full;
      addLocalImage(resolvedPath);
      return lead;
    }
  );

  if (images.length && unresolvedMarkdownTargets.length) {
    const localBasenames = new Set(
      images
        .filter((img) => img.source.type === 'file')
        .map((img) => path.basename(img.source.value))
    );
    for (const unresolved of unresolvedMarkdownTargets) {
      if (!localBasenames.has(path.basename(unresolved.target))) continue;
      if (unresolved.alt) {
        const existing = images.find(
          (img) => img.source.type === 'file' && path.basename(img.source.value) === path.basename(unresolved.target)
        );
        if (existing && !existing.caption) existing.caption = unresolved.alt;
      }
      remainingText = remainingText.replace(unresolved.raw, '');
    }
  }

  const keptLines: string[] = [];
  for (const line of remainingText.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) {
      keptLines.push(line);
      continue;
    }

    if (images.length) {
      if (/^attached above successfully\.?$/i.test(trimmed)) continue;
      if (/^(local file|image file|file path)\s*:?\s*$/i.test(trimmed)) continue;
    }

    if (isImageUrl(trimmed)) {
      const key = `url:${trimmed}`;
      if (!seen.has(key)) {
        seen.add(key);
        images.push({ source: { type: 'url', value: trimmed } });
      }
      continue;
    }

    const resolvedPath = resolveLocalImagePath(trimmed, cwd);
    if (resolvedPath) {
      const key = `file:${resolvedPath}`;
      if (!seen.has(key)) {
        seen.add(key);
        images.push({ source: { type: 'file', value: resolvedPath } });
      }
      continue;
    }

    keptLines.push(line);
  }

  return {
    images,
    remainingText: keptLines.join('\n').replace(/\n{3,}/g, '\n\n').trim()
  };
}

async function sendImages(ctx: Context, images: OutgoingImage[]): Promise<void> {
  for (const image of images) {
    const caption = image.caption?.slice(0, 1000);
    if (image.source.type === 'url') {
      await ctx.replyWithPhoto(image.source.value, { caption });
      continue;
    }
    try {
      await ctx.replyWithPhoto(new InputFile(image.source.value), { caption });
    } catch (directErr) {
      const uploadedUrl = await uploadLocalImageToUrl(image.source.value);
      if (!uploadedUrl) throw directErr;
      await ctx.replyWithPhoto(uploadedUrl, { caption });
    }
  }
}

async function uploadLocalImageToUrl(localPath: string): Promise<string | null> {
  const uploadCmd = config.IMAGE_URL_UPLOAD_CMD?.trim();
  if (!uploadCmd) return null;

  const parts = splitArgs(uploadCmd);
  if (!parts.length) return null;
  const command = parts[0];
  const rawArgs = parts.slice(1);
  const usesPlaceholder = rawArgs.some((arg) => arg.includes('{path}'));
  const args = usesPlaceholder
    ? rawArgs.map((arg) => arg.replaceAll('{path}', localPath))
    : [...rawArgs, localPath];

  const result = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
    let stdout = '';
    let stderr = '';
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    child.on('close', (code) => resolve({ code, stdout, stderr }));
    child.on('error', (err) => resolve({ code: null, stdout, stderr: `${stderr}\n${String(err)}` }));
  });

  if (result.code !== 0) return null;

  const token = result.stdout
    .split(/\s+/)
    .map((s) => s.trim())
    .find((s) => /^https?:\/\/\S+$/i.test(s));
  if (!token) return null;
  if (config.IMAGE_URL_REQUIRE_HTTPS && !token.toLowerCase().startsWith('https://')) return null;
  return token;
}

async function ensureAllowed(ctx: Context): Promise<boolean> {
  if (!isAllowed(ctx)) {
    await ctx.reply('Unauthorized.');
    return false;
  }
  return true;
}

async function handleStart(ctx: Context): Promise<void> {
  if (!(await ensureAllowed(ctx))) return;
  await sendMarkdown(
    ctx,
    `${config.BOT_NAME} ready.\n\nCommands:\n- /project <path>\n- /clear\n- /resume <id|index>\n- /new (start a fresh Codex session)\n- /continue\n- /status`
  );
}

async function handleClear(ctx: Context): Promise<void> {
  if (!(await ensureAllowed(ctx))) return;
  clearChatState(ctx.chat?.id ?? 0);
  await sendMarkdown(ctx, 'Cleared session and working directory.');
}

async function handleStatus(ctx: Context): Promise<void> {
  if (!(await ensureAllowed(ctx))) return;
  const chatId = ctx.chat?.id ?? 0;
  const state = getChatState(chatId);
  const lines = [
    `Working directory: ${state.workingDirectory ?? 'not set'}`,
    `Current session: ${state.currentSessionId ?? 'none'}`,
    `Saved sessions: ${state.sessionIds.length}`,
    `Force new: ${state.forceNew ? 'yes' : 'no'}`,
    `Codex mode: ${config.CODEX_MODE}`,
    `Codex args: ${config.CODEX_ARGS || 'none'}`,
    `Prompt prefix: ${config.PROMPT_PREFIX ? 'set' : 'none'}`
  ];
  await sendMarkdown(ctx, lines.join('\n'));

  // Append Codex /status output (for context window, limits, etc.)
  try {
    const codexStatus = await runCodex('/status', {
      sessionId: state.currentSessionId,
      cwd: state.workingDirectory,
      skipResume: false
    });
    const codexText = codexStatus.output || `No output. Exit code: ${codexStatus.code ?? 'unknown'}`;
    await sendMarkdown(ctx, `Codex /status:\n${codexText}`);
  } catch (err) {
    await sendMarkdown(ctx, `Codex /status failed: ${String(err)}`);
  }
}

async function handleProject(ctx: Context): Promise<void> {
  if (!(await ensureAllowed(ctx))) return;
  const chatId = ctx.chat?.id ?? 0;
  const text = ctx.message?.text ?? '';
  const arg = text.split(' ').slice(1).join(' ').trim();
  if (!arg) {
    const state = getChatState(chatId);
    const roots = config.PROJECT_ROOTS.length ? `\nAllowed roots: ${config.PROJECT_ROOTS.join(', ')}` : '';
    await sendMarkdown(
      ctx,
      `Current project: ${state.workingDirectory ?? 'not set'}\nUsage: /project <path>${roots}`
    );
    return;
  }

  const resolved = normalizePath(arg);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    await sendMarkdown(ctx, `Not a directory: ${resolved}`);
    return;
  }
  if (!isWithinRoots(resolved, config.PROJECT_ROOTS)) {
    await sendMarkdown(ctx, `Path not allowed. Configure PROJECT_ROOTS to permit it.`);
    return;
  }
  updateChatState(chatId, { workingDirectory: resolved });
  await sendMarkdown(ctx, `Project set: ${resolved}`);
}

async function handleResume(ctx: Context): Promise<void> {
  if (!(await ensureAllowed(ctx))) return;
  const chatId = ctx.chat?.id ?? 0;
  const text = ctx.message?.text ?? '';
  const arg = text.split(' ').slice(1).join(' ').trim();
  const state = getChatState(chatId);

  if (!arg) {
    if (!state.sessionIds.length) {
      await sendMarkdown(ctx, 'No saved sessions. Use /resume <id> to set a session id.');
      return;
    }
    const list = state.sessionIds.map((id, idx) => `${idx + 1}. ${id}`).join('\n');
    await sendMarkdown(ctx, `Saved sessions:\n${list}\n\nUse /resume <index> or /resume <id>.`);
    return;
  }

  const maybeIndex = Number(arg);
  const selected = Number.isFinite(maybeIndex) && maybeIndex > 0 && maybeIndex <= state.sessionIds.length
    ? state.sessionIds[maybeIndex - 1]
    : arg;

  appendSessionId(chatId, selected);
  await sendMarkdown(ctx, `Resumed session: ${selected}`);
}

async function handleContinue(ctx: Context): Promise<void> {
  if (!(await ensureAllowed(ctx))) return;
  const chatId = ctx.chat?.id ?? 0;
  const state = getChatState(chatId);
  if (!state.currentSessionId) {
    if (state.sessionIds.length) {
      const next = state.sessionIds[0];
      updateChatState(chatId, { currentSessionId: next });
      await sendMarkdown(ctx, `Continuing session: ${next}`);
      return;
    }
    await sendMarkdown(ctx, 'No current session. Use /resume <id> first.');
    return;
  }
  await sendMarkdown(ctx, `Continuing session: ${state.currentSessionId}`);
}

async function handleNew(ctx: Context): Promise<void> {
  if (!(await ensureAllowed(ctx))) return;
  const chatId = ctx.chat?.id ?? 0;
  updateChatState(chatId, { currentSessionId: undefined, forceNew: true });
  await sendMarkdown(ctx, 'Next message will start a fresh Codex session.');
}

async function handleText(ctx: Context): Promise<void> {
  if (!(await ensureAllowed(ctx))) return;
  const chatId = ctx.chat?.id ?? 0;
  const text = ctx.message?.text ?? '';
  if (!text || text.startsWith('/')) return;

  if (inFlight.get(chatId)) {
    await sendMarkdown(ctx, 'Busy. Please wait for the current response to finish.');
    return;
  }
  inFlight.set(chatId, true);
  if (!typingIntervals.has(chatId)) {
    const interval = setInterval(() => {
      ctx.replyWithChatAction('typing').catch(() => {});
    }, 4000);
    typingIntervals.set(chatId, interval);
  }

  try {
    const state = getChatState(chatId);
    const prompt = config.PROMPT_PREFIX ? `${config.PROMPT_PREFIX}\n\n${text}` : text;
    const result = await runCodex(prompt, {
      sessionId: state.currentSessionId,
      cwd: state.workingDirectory,
      skipResume: state.forceNew === true
    });

    if (state.forceNew) {
      updateChatState(chatId, { forceNew: false });
    }

    if (result.sessionId) {
      appendSessionId(chatId, result.sessionId);
    }

    const output = result.output || `No output. Exit code: ${result.code ?? 'unknown'}`;
    const truncated = output.length > config.MAX_OUTPUT_CHARS
      ? output.slice(0, config.MAX_OUTPUT_CHARS) + '\n...[truncated]'
      : output;
    const { images, remainingText } = collectImagesFromOutput(truncated, state.workingDirectory);

    if (images.length) {
      try {
        await sendImages(ctx, images);
      } catch (imageErr) {
        await sendMarkdown(ctx, `Image send failed: ${String(imageErr)}`);
      }
    }

    if (remainingText) {
      await sendMarkdown(ctx, remainingText);
    } else if (!images.length) {
      await sendMarkdown(ctx, 'No output.');
    }
  } catch (err) {
    await sendMarkdown(ctx, `Error: ${String(err)}`);
  } finally {
    inFlight.set(chatId, false);
    const interval = typingIntervals.get(chatId);
    if (interval) {
      clearInterval(interval);
      typingIntervals.delete(chatId);
    }
  }
}

export function createBot(): Bot {
  const bot = new Bot(config.TELEGRAM_BOT_TOKEN);

  bot.command('start', handleStart);
  bot.command('help', handleStart);
  bot.command('clear', handleClear);
  bot.command('project', handleProject);
  bot.command('resume', handleResume);
  bot.command('continue', handleContinue);
  bot.command('new', handleNew);
  bot.command('status', handleStatus);

  bot.on('message:text', handleText);

  return bot;
}
