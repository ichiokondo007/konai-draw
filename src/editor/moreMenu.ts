// The "…" button at the right end of the toolbar and its menu (the same menu panel as the right-click one).
import { createContextMenu } from '../contextMenu.ts';
import type { MenuEntry } from '../contextMenu.ts';
import { BUILD, buildLabel, buildReport } from '../core/buildInfo.ts';
import { $ } from './editor.ts';
import type { Editor } from './editor.ts';

export function installMoreMenu(editor: Editor): void {
  const { canvas } = editor;
  const button = $('more-button');
  const root = $('more-menu');
  const menu = createContextMenu(root, {
    onClose: () => {
      button.setAttribute('aria-expanded', 'false');
      canvas.focus();
    },
  });

  // The last item says which build this is; pressing it copies the same as one line, to paste into a report.
  async function copyBuild() {
    const text = buildReport(BUILD);
    const copied = window.konai ? await window.konai.copyText(text).catch(() => false) : await navigator.clipboard.writeText(text).then(() => true, () => false);
    editor.toast(copied ? `バージョンをコピーしました：${text}` : 'バージョンをコピーできませんでした');
  }

  const items = (): MenuEntry[] => [
    { id: 'insertImage', label: '画像を挿入', keys: 'Ctrl+I', enabled: true, run: () => { editor.insertImage(); } },
    { id: 'fill', label: '塗りつぶし', keys: 'G', enabled: true, run: () => { editor.setTool('fill'); } },
    { id: 'tableData', label: 'データから表を作成…', keys: '', enabled: true, run: () => { editor.openTableData(null); } },
    { id: 'mermaid', label: 'Mermaid を取り込む…', keys: '', enabled: true, run: () => { editor.openMermaidImport(); } },
    { id: 'mermaidEdit', label: editor.mermaidPaneOpen() ? 'Mermaid で編集を閉じる' : 'Mermaid で編集', keys: '', enabled: true, run: () => { editor.toggleMermaidPane(); } },
    { id: 'paper', label: '紙の色…', keys: '', enabled: true, run: () => { editor.openPaper(); } },
    { id: 'settings', label: '設定…', keys: '', enabled: true, run: () => { editor.openSettings(); } },
    { id: 'kinds', label: '型から作る…', keys: '', enabled: true, run: () => { editor.openKinds(); } },
    { id: 'templates', label: 'テンプレートから作る…', keys: '', enabled: true, run: () => { editor.openTemplates(); } },
    { id: 'saveTemplate', label: editor.state.selectedIds.size ? '選んだものをテンプレートに保存…' : 'この図をテンプレートに保存…', keys: '', enabled: editor.state.elements.length > 0, run: () => { editor.openSaveTemplate(); } },
    { id: 'effects', label: editor.state.effectsOpen ? '効果線を閉じる' : '効果線を開く', keys: 'K', enabled: true, run: () => { editor.toggleEffects(); } },
    'separator',
    { id: 'build', label: `バージョン ${buildLabel(BUILD)}`, keys: 'コピー', enabled: true, tip: 'バージョンとビルドをコピー', run: () => { void copyBuild(); } },
  ];

  button.addEventListener('click', () => {
    if (editor.action) return;
    if (editor.editing) editor.finishEditing();
    editor.endNudge();
    const r = button.getBoundingClientRect();
    menu.open(items(), r.right, r.bottom + 8);
    // Below the button, its right edge lined up with the button's.
    root.style.left = `${Math.max(0, r.right - root.offsetWidth)}px`;
    button.setAttribute('aria-expanded', 'true');
  });
}
