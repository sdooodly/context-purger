import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { purgeContent, getLanguageId, estimateTokens } from './purger';

const IGNORED_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', '.next', '.nuxt',
  '__pycache__', '.venv', 'venv', '.cache', 'coverage',
]);

const IGNORED_FILES = new Set([
  'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml',
  'composer.lock', 'Gemfile.lock', 'Cargo.lock',
  'poetry.lock', 'Pipfile.lock',
]);

const BINARY_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.bmp', '.ico', '.svg',
  '.woff', '.woff2', '.ttf', '.eot', '.otf',
  '.zip', '.tar', '.gz', '.rar', '.7z',
  '.exe', '.dll', '.so', '.dylib',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx',
  '.mp3', '.mp4', '.avi', '.mov', '.wav',
  '.db', '.sqlite', '.sqlite3', '.wasm', '.map',
]);

interface FileEntry {
  relativePath: string;
  absolutePath: string;
}

// --- File Walker ---

async function walkDirectory(dirPath: string, basePath: string): Promise<FileEntry[]> {
  const entries: FileEntry[] = [];
  const items = await fs.promises.readdir(dirPath, { withFileTypes: true });

  for (const item of items) {
    const fullPath = path.join(dirPath, item.name);

    if (item.isDirectory()) {
      if (!IGNORED_DIRS.has(item.name)) {
        entries.push(...await walkDirectory(fullPath, basePath));
      }
    } else if (item.isFile()) {
      const ext = path.extname(item.name).toLowerCase();
      if (!IGNORED_FILES.has(item.name) && !BINARY_EXTS.has(ext)) {
        entries.push({ relativePath: path.relative(basePath, fullPath), absolutePath: fullPath });
      }
    }
  }

  return entries;
}

async function collectFiles(uris: vscode.Uri[]): Promise<FileEntry[]> {
  const allFiles: FileEntry[] = [];

  for (const uri of uris) {
    const stat = await fs.promises.stat(uri.fsPath);

    if (stat.isDirectory()) {
      allFiles.push(...await walkDirectory(uri.fsPath, uri.fsPath));
    } else if (stat.isFile()) {
      allFiles.push({ relativePath: path.basename(uri.fsPath), absolutePath: uri.fsPath });
    }
  }

  return allFiles;
}

// --- ASCII Tree Builder ---

interface TreeNode {
  name: string;
  children: Map<string, TreeNode>;
  isFile: boolean;
}

function buildAsciiTree(files: FileEntry[]): string {
  const root: TreeNode = { name: '', children: new Map(), isFile: false };

  for (const file of files) {
    const parts = file.relativePath.split(/[/\\]/);
    let current = root;

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (!current.children.has(part)) {
        current.children.set(part, { name: part, children: new Map(), isFile: i === parts.length - 1 });
      }
      current = current.children.get(part)!;
    }
  }

  const lines: string[] = [];

  function render(node: TreeNode, prefix: string, isLast: boolean, isRoot: boolean): void {
    if (!isRoot) {
      lines.push(prefix + (isLast ? '└── ' : '├── ') + node.name);
    }

    const children = Array.from(node.children.values()).sort((a, b) => {
      if (a.isFile !== b.isFile) { return a.isFile ? 1 : -1; }
      return a.name.localeCompare(b.name);
    });

    for (let i = 0; i < children.length; i++) {
      const newPrefix = isRoot ? '' : prefix + (isLast ? '    ' : '│   ');
      render(children[i], newPrefix, i === children.length - 1, false);
    }
  }

  render(root, '', true, true);
  return lines.join('\n');
}

// --- Core Processing ---

async function processFiles(
  files: FileEntry[],
  includeTree: boolean,
  progress: vscode.Progress<{ message?: string; increment?: number }>
): Promise<string> {
  const sections: string[] = [];

  if (includeTree && files.length > 0) {
    sections.push('## File Structure\n\n```\n' + buildAsciiTree(files) + '\n```\n');
  }

  const increment = 100 / files.length;

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    progress.report({ message: `${file.relativePath} (${i + 1}/${files.length})`, increment });

    try {
      const content = await fs.promises.readFile(file.absolutePath, 'utf-8');
      const ext = path.extname(file.relativePath).toLowerCase();
      const purged = purgeContent(content, ext);

      if (purged.length > 0) {
        sections.push(`## ${file.relativePath}\n\n\`\`\`${getLanguageId(ext)}\n${purged}\n\`\`\``);
      }
    } catch {
      // Skip unreadable files
    }
  }

  return sections.join('\n\n');
}

// --- Command Handler ---

async function runPurger(uris: vscode.Uri[], includeTree: boolean): Promise<void> {
  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: 'Context Purger', cancellable: false },
    async (progress) => {
      progress.report({ message: 'Collecting files...' });
      const files = await collectFiles(uris);

      if (files.length === 0) {
        vscode.window.showWarningMessage('No processable files found.');
        return;
      }

      const result = await processFiles(files, includeTree, progress);
      await vscode.env.clipboard.writeText(result);

      // Token estimation
      const originalSize = (await Promise.all(
        files.map((f) => fs.promises.readFile(f.absolutePath, 'utf-8').catch(() => ''))
      )).join('').length;
      const saved = estimateTokens(String(originalSize)) - estimateTokens(result);

      vscode.window.showInformationMessage(
        `Purger complete: ${files.length} file${files.length !== 1 ? 's' : ''} minified and copied to clipboard.`
      );

      // Temporary status bar token savings indicator
      const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
      statusBar.text = `$(zap) ~${Math.max(0, saved)} tokens saved`;
      statusBar.tooltip = `Original: ~${estimateTokens(String(originalSize))} | Purged: ~${estimateTokens(result)}`;
      statusBar.show();
      setTimeout(() => statusBar.dispose(), 10_000);
    }
  );
}

// --- Activation ---

export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.commands.registerCommand('context-purger.copyForAI', (uri: vscode.Uri, uris: vscode.Uri[]) => {
      const selected = uris?.length ? uris : uri ? [uri] : [];
      if (!selected.length) { return vscode.window.showWarningMessage('No files or folders selected.'); }
      return runPurger(selected, false);
    }),
    vscode.commands.registerCommand('context-purger.copyForAIWithStructure', (uri: vscode.Uri, uris: vscode.Uri[]) => {
      const selected = uris?.length ? uris : uri ? [uri] : [];
      if (!selected.length) { return vscode.window.showWarningMessage('No files or folders selected.'); }
      return runPurger(selected, true);
    })
  );
}

export function deactivate() {}
