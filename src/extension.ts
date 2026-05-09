import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';

const PLANS_RELATIVE_PATH = path.join('tmp', 'agent-artifacts', 'plans');
const ALL_SUBFOLDERS = ['active', 'backlog', 'completed', 'discarded'] as const;

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('agentPlans.revealInExplorer', revealPlansFolder),
    vscode.commands.registerCommand('agentPlans.openActivePlan', () =>
      pickAndOpenPlan({
        subfolders: ['active'],
        placeholder: 'Plan activo a abrir',
        emptyMessage: 'No hay planes activos.',
      }),
    ),
    vscode.commands.registerCommand('agentPlans.openAnyPlan', () =>
      pickAndOpenPlan({
        subfolders: ALL_SUBFOLDERS,
        placeholder: 'Plan a abrir',
        emptyMessage: 'No hay planes en plans/.',
      }),
    ),
  );
}

export function deactivate(): void {}

async function revealPlansFolder(): Promise<void> {
  const folder = findPlansFolder();
  if (!folder) {
    vscode.window.showWarningMessage(
      `No se encontró ${PLANS_RELATIVE_PATH} en ningún folder del workspace.`,
    );
    return;
  }
  await vscode.commands.executeCommand('revealInExplorer', folder);
}

interface PickAndOpenOptions {
  subfolders: readonly string[];
  placeholder: string;
  emptyMessage: string;
}

async function pickAndOpenPlan(options: PickAndOpenOptions): Promise<void> {
  const plansFolder = findPlansFolder();
  if (!plansFolder) {
    vscode.window.showWarningMessage(
      `No se encontró ${PLANS_RELATIVE_PATH} en ningún folder del workspace.`,
    );
    return;
  }

  const items: PlanQuickPickItem[] = [];
  for (const sub of options.subfolders) {
    const dir = path.join(plansFolder.fsPath, sub);
    if (!fs.existsSync(dir)) {
      continue;
    }
    items.push(...listPlanItems(dir, sub));
  }
  items.sort((a, b) => b.mtimeMs - a.mtimeMs);

  if (items.length === 0) {
    vscode.window.showInformationMessage(options.emptyMessage);
    return;
  }

  const pick = await vscode.window.showQuickPick(items, {
    placeHolder: options.placeholder,
    matchOnDescription: true,
  });
  if (!pick) {
    return;
  }

  const doc = await vscode.workspace.openTextDocument(pick.uri);
  await vscode.window.showTextDocument(doc);
}

interface PlanQuickPickItem extends vscode.QuickPickItem {
  uri: vscode.Uri;
  mtimeMs: number;
}

function listPlanItems(dir: string, subfolder: string): PlanQuickPickItem[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && e.name.endsWith('.md'))
    .map((e) => {
      const fullPath = path.join(dir, e.name);
      const stat = fs.statSync(fullPath);
      return {
        label: e.name.replace(/\.md$/, ''),
        description: `${subfolder} · ${formatRelativeDate(stat.mtimeMs)}`,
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

function findPlansFolder(): vscode.Uri | undefined {
  const folders = vscode.workspace.workspaceFolders ?? [];
  for (const wf of folders) {
    const candidate = path.join(wf.uri.fsPath, PLANS_RELATIVE_PATH);
    if (fs.existsSync(candidate)) {
      return vscode.Uri.file(candidate);
    }
  }
  return undefined;
}
