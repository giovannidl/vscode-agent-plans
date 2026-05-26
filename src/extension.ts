import * as vscode from 'vscode';
import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs';

const DEFAULT_WORKSPACE_PATH = '';
const DEFAULT_PLANS_PATH = path.join('docs', 'plans');
const DEFAULT_EPICS_PATH = path.join('docs', 'epics');
const DEFAULT_IDEAS_PATH = path.join('docs', 'ideas');
const PLAN_SUBFOLDERS = ['active', 'backlog', 'completed', 'discarded'] as const;

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('agentPlans.openWorkspace', openWorkspace),
    vscode.commands.registerCommand('agentPlans.openActivePlan', () =>
      pickAndOpenPlan({
        subfolders: ['active'],
        placeholder: 'Plan activo a abrir',
        emptyMessage: 'No hay planes activos.',
      }),
    ),
    vscode.commands.registerCommand('agentPlans.openAnyPlan', () =>
      pickAndOpenPlan({
        subfolders: PLAN_SUBFOLDERS,
        placeholder: 'Plan a abrir',
        emptyMessage: 'No hay planes en plans/.',
      }),
    ),
    vscode.commands.registerCommand('agentPlans.openAnyEpic', openAnyEpic),
    vscode.commands.registerCommand('agentPlans.openAnyIdea', openAnyIdea),
  );
}

export function deactivate(): void {}

async function openWorkspace(): Promise<void> {
  const configured = getConfiguredPath('workspacePath', DEFAULT_WORKSPACE_PATH);
  if (!configured) {
    vscode.window.showWarningMessage(
      'Configura agentPlans.workspacePath con la ruta al workspace que contiene los planes.',
    );
    return;
  }
  const folder = findConfiguredFolder('workspacePath', DEFAULT_WORKSPACE_PATH);
  if (!folder) {
    vscode.window.showWarningMessage(notFoundMessage('workspacePath', DEFAULT_WORKSPACE_PATH));
    return;
  }
  await vscode.commands.executeCommand('vscode.openFolder', folder, {
    forceNewWindow: true,
  });
}

interface PickAndOpenPlanOptions {
  subfolders: readonly string[];
  placeholder: string;
  emptyMessage: string;
}

async function pickAndOpenPlan(options: PickAndOpenPlanOptions): Promise<void> {
  const plansFolder = findConfiguredFolder('plansPath', DEFAULT_PLANS_PATH);
  if (!plansFolder) {
    vscode.window.showWarningMessage(notFoundMessage('plansPath', DEFAULT_PLANS_PATH));
    return;
  }

  const items: DocQuickPickItem[] = [];
  for (const sub of options.subfolders) {
    const dir = path.join(plansFolder.fsPath, sub);
    if (!fs.existsSync(dir)) {
      continue;
    }
    items.push(...listMarkdownItems(dir, sub));
  }
  await showPickerAndOpen(items, options.placeholder, options.emptyMessage);
}

async function openAnyEpic(): Promise<void> {
  const epicsFolder = findConfiguredFolder('epicsPath', DEFAULT_EPICS_PATH);
  if (!epicsFolder) {
    vscode.window.showWarningMessage(notFoundMessage('epicsPath', DEFAULT_EPICS_PATH));
    return;
  }
  const items = listMarkdownItems(epicsFolder.fsPath);
  await showPickerAndOpen(items, 'Épica a abrir', 'No hay épicas en epics/.');
}

async function openAnyIdea(): Promise<void> {
  const ideasFolder = findConfiguredFolder('ideasPath', DEFAULT_IDEAS_PATH);
  if (!ideasFolder) {
    vscode.window.showWarningMessage(notFoundMessage('ideasPath', DEFAULT_IDEAS_PATH));
    return;
  }
  const items = listMarkdownItems(ideasFolder.fsPath);
  await showPickerAndOpen(items, 'Idea a abrir', 'No hay ideas en ideas/.');
}

async function showPickerAndOpen(
  items: DocQuickPickItem[],
  placeholder: string,
  emptyMessage: string,
): Promise<void> {
  items.sort((a, b) => b.mtimeMs - a.mtimeMs);

  if (items.length === 0) {
    vscode.window.showInformationMessage(emptyMessage);
    return;
  }

  const pick = await vscode.window.showQuickPick(items, {
    placeHolder: placeholder,
    matchOnDescription: true,
    matchOnDetail: true,
  });
  if (!pick) {
    return;
  }

  const doc = await vscode.workspace.openTextDocument(pick.uri);
  await vscode.window.showTextDocument(doc);
}

interface DocQuickPickItem extends vscode.QuickPickItem {
  uri: vscode.Uri;
  mtimeMs: number;
}

function listMarkdownItems(dir: string, subfolder?: string): DocQuickPickItem[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && e.name.endsWith('.md'))
    .map((e) => {
      const fullPath = path.join(dir, e.name);
      const stat = fs.statSync(fullPath);
      const dateLabel = formatRelativeDate(stat.mtimeMs);
      return {
        label: e.name.replace(/\.md$/, ''),
        description: subfolder ? `${subfolder} · ${dateLabel}` : dateLabel,
        detail: fullPath.replace(os.homedir(), '~'),
        uri: vscode.Uri.file(fullPath),
        mtimeMs: stat.mtimeMs,
      };
    });
}

function formatRelativeDate(mtimeMs: number): string {
  const diffMs = Date.now() - mtimeMs;
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return 'recién';
  if (diffMin < 60) return `hace ${diffMin} min`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `hace ${diffHr} h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `hace ${diffDay} d`;
  return new Date(mtimeMs).toISOString().slice(0, 10);
}

function getConfiguredPath(configKey: string, defaultPath: string): string {
  const configured = vscode.workspace
    .getConfiguration('agentPlans')
    .get<string>(configKey);
  const value = configured?.trim();
  return value && value.length > 0 ? value : defaultPath;
}

function expandHome(p: string): string {
  if (p === '~') return os.homedir();
  if (p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return p;
}

function findConfiguredFolder(
  configKey: string,
  defaultPath: string,
): vscode.Uri | undefined {
  const configured = expandHome(getConfiguredPath(configKey, defaultPath));

  if (path.isAbsolute(configured)) {
    return fs.existsSync(configured) ? vscode.Uri.file(configured) : undefined;
  }

  const folders = vscode.workspace.workspaceFolders ?? [];
  for (const wf of folders) {
    const candidate = path.join(wf.uri.fsPath, configured);
    if (fs.existsSync(candidate)) {
      return vscode.Uri.file(candidate);
    }
  }
  return undefined;
}

function notFoundMessage(configKey: string, defaultPath: string): string {
  const configured = expandHome(getConfiguredPath(configKey, defaultPath));
  if (path.isAbsolute(configured)) {
    return `No se encontró ${configured}.`;
  }
  return `No se encontró ${configured} en ningún folder del workspace.`;
}
