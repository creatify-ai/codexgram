import * as path from 'node:path';

export function escapeMarkdownV2(text: string): string {
  return text.replace(/([_\-*\[\]()~`>#+=|{}.!])/g, '\\$1');
}

export function chunkText(text: string, maxLen: number): string[] {
  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    chunks.push(text.slice(start, start + maxLen));
    start += maxLen;
  }
  return chunks;
}

export function splitArgs(input: string): string[] {
  const args: string[] = [];
  let current = '';
  let quote: '"' | '\'' | null = null;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else if (ch === '\\' && i + 1 < input.length) {
        i += 1;
        current += input[i];
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === '\'') {
      quote = ch;
      continue;
    }
    if (ch === ' ') {
      if (current) {
        args.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current) args.push(current);
  return args;
}

export function normalizePath(input: string): string {
  if (input.startsWith('~')) {
    return path.join(process.env.HOME ?? '', input.slice(1));
  }
  return path.resolve(input);
}

export function isWithinRoots(target: string, roots: string[]): boolean {
  if (!roots.length) return true;
  return roots.some((root) => {
    const resolvedRoot = path.resolve(root);
    const resolvedTarget = path.resolve(target);
    return resolvedTarget === resolvedRoot || resolvedTarget.startsWith(resolvedRoot + path.sep);
  });
}

export function extractFinalResponse(output: string): string | null {
  const trimmed = output.trim();
  if (!trimmed) return null;

  const finalTagMatch = trimmed.match(/<final>([\s\S]*?)<\/final>/i);
  if (finalTagMatch && finalTagMatch[1].trim()) {
    return finalTagMatch[1].trim();
  }

  const finalRegex = /(?:^|\n)\s*(final|final answer)\s*:\s*/gi;
  let lastIndex = -1;
  let match: RegExpExecArray | null;
  while ((match = finalRegex.exec(trimmed))) {
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex !== -1) {
    const candidate = trimmed.slice(lastIndex).trim();
    if (candidate) return candidate;
  }

  const jsonFinalMatch = trimmed.match(/"final"\s*:\s*"([\s\S]*?)"/i);
  if (jsonFinalMatch && jsonFinalMatch[1].trim()) {
    return jsonFinalMatch[1].trim();
  }

  return null;
}
