// The 効果線 window: ten buttons, one per kind of effect, each showing its marks. A click picks the effect tool
// with that kind (see pointer.ts for placing); the button stays pressed while it is the tool. Opened and closed
// from the … menu, K, or its ×; open or not and the kind are saved.
import { EFFECT_KINDS, EFFECT_NAMES, createEffect, effectParts, partPath } from '../core/effects.ts';
import { $ } from './editor.ts';
import type { Editor } from './editor.ts';

const SVG = 'http://www.w3.org/2000/svg';

/** The kind's marks drawn plainly in a 40 px square (inside 2 px), as the button's picture. */
function preview(kind: (typeof EFFECT_KINDS)[number]): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 40 40');
  svg.setAttribute('aria-hidden', 'true');
  const el = { ...createEffect(4, 4, kind, {}, () => 0.5), width: 32, height: 32 };
  for (const part of effectParts(el)) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', partPath(part));
    if (part.ink) path.setAttribute('class', 'ink');
    svg.append(path);
  }
  return svg;
}

export function installEffects(editor: Editor): void {
  const { state, canvas } = editor;
  const panel = $('effects');
  const grid = $('effects-grid');

  for (const kind of EFFECT_KINDS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.effect = kind;
    b.dataset.tip = EFFECT_NAMES[kind];
    b.setAttribute('aria-label', EFFECT_NAMES[kind]);
    b.append(preview(kind));
    b.addEventListener('click', () => {
      state.currentEffectKind = kind;
      editor.savePrefs();
      editor.setTool('effect');
      canvas.focus();
    });
    grid.append(b);
  }

  // Called on every update of the page: attributes are only touched when they change.
  function show() {
    if (panel.hidden !== !state.effectsOpen) panel.hidden = !state.effectsOpen;
    for (const b of grid.querySelectorAll<HTMLButtonElement>('button')) {
      const pressed = String(state.tool === 'effect' && b.dataset.effect === state.currentEffectKind);
      if (b.getAttribute('aria-pressed') !== pressed) b.setAttribute('aria-pressed', pressed);
    }
  }

  function toggle(open: boolean) {
    state.effectsOpen = open;
    // Closing the window while its tool is picked goes back to the selection.
    if (!open && state.tool === 'effect') editor.setTool('selection');
    editor.savePrefs();
    show();
    editor.placeWindows();
    // (The draw looks at what is chosen: the window may lie over it — navigator.ts.)
    editor.requestDraw();
    canvas.focus();
  }

  panel.querySelector('.float-close')?.addEventListener('click', () => toggle(false));

  // The pressed kind follows the tool, wherever it is changed (keys, toolbar, after placing).
  const update = editor.updateUi;
  editor.updateUi = () => {
    update();
    show();
  };
  editor.showEffects = show;
  editor.toggleEffects = () => toggle(!state.effectsOpen);
}
