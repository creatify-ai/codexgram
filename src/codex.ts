import { spawn } from 'node:child_process';
import pty from 'node-pty';
import { config } from './config.js';
import { splitArgs } from './utils.js';

export interface CodexResult {
  output: string;
  sessionId?: string;
  code: number | null;
}

export async function runCodex(
  prompt: string,
  options: { sessionId?: string; cwd?: string; skipResume?: boolean }
): Promise<CodexResult> {
  const extraArgs = splitArgs(config.CODEX_ARGS);
  const prefixArgs: string[] = [];
  if (options.cwd) {
    prefixArgs.push('-C', options.cwd);
  }

  const args: string[] = [];
  if (config.CODEX_MODE === 'exec') {
    args.push(...prefixArgs, 'exec', ...extraArgs);
    if (!options.skipResume) {
      args.push('resume');
      if (options.sessionId) {
        args.push(options.sessionId);
      } else {
        args.push('--last');
      }
    }
    args.push(prompt);
  } else {
    args.push(...prefixArgs, ...extraArgs);
    if (options.sessionId) {
      args.push(config.CODEX_RESUME_FLAG, options.sessionId);
    }
    if (config.CODEX_PROMPT_MODE === 'arg') {
      args.push(prompt);
    }
  }

  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let timeout: NodeJS.Timeout | undefined;

    const finalize = (code: number | null) => {
      if (timeout) clearTimeout(timeout);
      const combined = stdout.trim() || stderr.trim();
      let sessionId: string | undefined;
      if (config.CODEX_SESSION_REGEX) {
        try {
          const regex = new RegExp(config.CODEX_SESSION_REGEX);
          const match = combined.match(regex);
          if (match) {
            sessionId = match[1] ?? match[0];
          }
        } catch {
          sessionId = undefined;
        }
      }
      resolve({ output: combined, sessionId, code });
    };

    if (config.CODEX_MODE === 'interactive' && config.CODEX_USE_PTY) {
      try {
        const child = pty.spawn(config.CODEX_CMD, args, {
          cwd: options.cwd,
          cols: 120,
          rows: 30,
          env: process.env as Record<string, string>
        });

        child.onData((data) => {
          stdout += data;
        });

        child.onExit(({ exitCode }) => {
          finalize(exitCode ?? null);
        });

        if (config.CODEX_PROMPT_MODE === 'stdin') {
          child.write(prompt);
          child.write('\r');
          if (config.CODEX_SEND_EOF) {
            child.write('\x04');
          }
        }

        if (config.CODEX_TIMEOUT_MS > 0) {
          timeout = setTimeout(() => {
            child.kill();
          }, config.CODEX_TIMEOUT_MS);
        }
        return;
      } catch (err) {
        const message = `PTY spawn failed: ${String(err)}`;
        stderr += message;
        console.error(message);
      }
    }

    if (config.CODEX_MODE === 'interactive' && config.CODEX_USE_SCRIPT) {
      try {
        const child = spawn('script', ['-q', '/dev/null', config.CODEX_CMD, ...args], {
          cwd: options.cwd,
          stdio: 'pipe'
        });

        if (config.CODEX_PROMPT_MODE === 'stdin') {
          child.stdin.write(prompt);
          child.stdin.end();
        }

        child.stdout.on('data', (chunk) => {
          stdout += chunk.toString();
        });
        child.stderr.on('data', (chunk) => {
          stderr += chunk.toString();
        });

        if (config.CODEX_TIMEOUT_MS > 0) {
          timeout = setTimeout(() => {
            child.kill('SIGTERM');
          }, config.CODEX_TIMEOUT_MS);
        }

        child.on('close', (code) => {
          finalize(code);
        });
        return;
      } catch (err) {
        const message = `script spawn failed: ${String(err)}`;
        stderr += message;
        console.error(message);
      }
    }

    let child;
    try {
      child = spawn(config.CODEX_CMD, args, {
        cwd: options.cwd,
        stdio: 'pipe'
      });
    } catch (err) {
      const message = `Spawn failed: ${String(err)}`;
      stderr += message;
      console.error(message);
      finalize(null);
      return;
    }

    if (config.CODEX_MODE === 'interactive' && config.CODEX_PROMPT_MODE === 'stdin') {
      child.stdin.write(prompt);
      child.stdin.end();
    }

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    if (config.CODEX_TIMEOUT_MS > 0) {
      timeout = setTimeout(() => {
        child.kill('SIGTERM');
      }, config.CODEX_TIMEOUT_MS);
    }

    child.on('close', (code) => {
      finalize(code);
    });
  });
}
