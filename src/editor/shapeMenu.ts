// The shapes button's list: the shapes (the same menu panel as the right-click one), opened by the
// button's ▾, a right-click on the button or a long press on it. Picking one makes it the tool and the
// button's shape (see editor.setTool).
import { createContextMenu } from '../contextMenu.ts';
import type { MenuItem } from '../contextMenu.ts';
import { SHAPE_TOOLS } from '../core/tools.ts';
import type { ShapeTool } from '../core/tools.ts';
import { $ } from './editor.ts';
import type { Editor } from './editor.ts';

/** How long a press on the shapes button is held before the list opens, in milliseconds. */
const LONG_PRESS = 450;

const LABELS: Readonly<Record<ShapeTool, { label: string; keys: string }>> = {
  rectangle: { label: '四角', keys: 'R' },
  diamond: { label: 'ひし形', keys: 'D' },
  circle: { label: '正円', keys: '' },
  ellipse: { label: '楕円', keys: 'O' },
  triangle: { label: '三角形', keys: '' },
  blockArrow: { label: 'ブロック矢印', keys: '' },
  freeshape: { label: '自由図形', keys: '' },
  brace: { label: '括弧', keys: '' },
};

/** The 表 item's picture: a grid. */
function tableIcon(): Element {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M3 4.5h14v11H3zM3 8.5h14M3 12h14M8 4.5v11M12.5 4.5v11');
  svg.append(path);
  return svg;
}

export function installShapeMenu(editor: Editor): void {
  const { canvas } = editor;
  const button = $('shape-button');
  const chevron = $('shape-menu-button');
  const root = $('shape-menu');
  const menu = createContextMenu(root, {
    onClose: () => {
      chevron.setAttribute('aria-expanded', 'false');
      canvas.focus();
    },
  });

  const items = (): MenuItem[] => SHAPE_TOOLS.map((shape): MenuItem => ({
    id: shape,
    ...LABELS[shape],
    enabled: true,
    run: () => editor.setTool(shape),
    icon: button.querySelector(`svg[data-shape="${shape}"]`) ?? undefined,
  })).concat([{ id: 'table', label: '表', keys: '', enabled: true, run: () => editor.openTableGrid(), icon: tableIcon() }]);

  function open() {
    if (editor.action) return;
    if (editor.editing) editor.finishEditing();
    editor.endNudge();
    const r = button.getBoundingClientRect();
    menu.open(items(), r.left, r.bottom + 8);
    // Below the button, its left edge lined up with the button's.
    root.style.left = `${Math.max(0, Math.min(r.left, window.innerWidth - root.offsetWidth))}px`;
    root.style.top = `${r.bottom + 8}px`;
    chevron.setAttribute('aria-expanded', 'true');
  }

  chevron.addEventListener('click', open);
  button.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    open();
  });

  // A long press opens the list; the click that ends it then picks nothing.
  let timer: number | undefined;
  let opened = false;
  const cancel = () => clearTimeout(timer);
  button.addEventListener('pointerdown', (e) => {
    opened = false;
    if (e.button !== 0) return;
    timer = setTimeout(() => {
      opened = true;
      open();
    }, LONG_PRESS);
  });
  button.addEventListener('pointerup', cancel);
  button.addEventListener('pointerleave', cancel);
  button.addEventListener('click', (e) => {
    if (!opened) return;
    opened = false;
    e.stopPropagation();
  }, { capture: true });
}
