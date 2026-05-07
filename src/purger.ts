const LANGUAGE_MAP: Record<string, string> = {
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.js': 'javascript',
  '.jsx': 'javascript',
  '.py': 'python',
  '.rb': 'ruby',
  '.go': 'go',
  '.rs': 'rust',
  '.java': 'java',
  '.kt': 'kotlin',
  '.cs': 'csharp',
  '.cpp': 'cpp',
  '.c': 'c',
  '.h': 'c',
  '.hpp': 'cpp',
  '.swift': 'swift',
  '.php': 'php',
  '.html': 'html',
  '.css': 'css',
  '.scss': 'scss',
  '.less': 'less',
  '.json': 'json',
  '.yaml': 'yaml',
  '.yml': 'yaml',
  '.xml': 'xml',
  '.sql': 'sql',
  '.sh': 'bash',
  '.bash': 'bash',
  '.zsh': 'bash',
  '.md': 'markdown',
  '.vue': 'vue',
  '.svelte': 'svelte',
  '.dart': 'dart',
  '.lua': 'lua',
  '.r': 'r',
  '.R': 'r',
  '.toml': 'toml',
  '.ini': 'ini',
  '.env': 'dotenv',
  '.dockerfile': 'dockerfile',
  '.tf': 'hcl',
};

const HASH_COMMENT_EXTS = new Set([
  '.py', '.rb', '.sh', '.bash', '.zsh', '.yaml', '.yml',
  '.toml', '.r', '.R', '.dockerfile', '.tf', '.ini', '.env',
]);

const C_STYLE_COMMENT_EXTS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.go', '.rs', '.java', '.kt', '.cs',
  '.cpp', '.c', '.h', '.hpp', '.swift', '.php', '.css', '.scss',
  '.less', '.dart', '.lua', '.sql', '.vue', '.svelte',
]);

const HTML_COMMENT_EXTS = new Set(['.html', '.xml', '.vue', '.svelte', '.md']);

function removeCStyleComments(code: string): string {
  // Matches string literals (preserved) or comments (removed).
  // Handles double-quoted, single-quoted, and template literal strings
  // so URLs like https:// inside strings are never touched.
  const re = /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;
  return code.replace(re, (_, kept) => kept || '');
}

function removeHashComments(code: string): string {
  return code
    .split('\n')
    .map((line) => {
      if (line.startsWith('#!')) {
        return line;
      }

      let inSingle = false;
      let inDouble = false;

      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        const prev = i > 0 ? line[i - 1] : '';

        if (ch === '"' && !inSingle && prev !== '\\') {
          inDouble = !inDouble;
        } else if (ch === "'" && !inDouble && prev !== '\\') {
          inSingle = !inSingle;
        } else if (ch === '#' && !inSingle && !inDouble) {
          return line.substring(0, i);
        }
      }

      return line;
    })
    .join('\n');
}

function removeHtmlComments(code: string): string {
  return code.replace(/<!--[\s\S]*?-->/g, '');
}

function removeEmptyLines(code: string): string {
  return code
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => line.trimEnd())
    .join('\n')
    .trim();
}

export function getLanguageId(ext: string): string {
  return LANGUAGE_MAP[ext] || 'text';
}

export function purgeContent(content: string, ext: string): string {
  let result = content;

  if (C_STYLE_COMMENT_EXTS.has(ext)) {
    result = removeCStyleComments(result);
  }
  if (HASH_COMMENT_EXTS.has(ext)) {
    result = removeHashComments(result);
  }
  if (HTML_COMMENT_EXTS.has(ext)) {
    result = removeHtmlComments(result);
  }

  return removeEmptyLines(result);
}

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}
