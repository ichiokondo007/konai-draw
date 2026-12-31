// The fill tool (bucket): a click recolours or takes away the fill under it, or fills the region round it.
// The region is found on a picture of the view drawn without the editor's marks, the existing fills and the
// shapes' backgrounds (as the eyedropper draws its own picture), and is kept in the element that holds it.
import rough from 'roughjs';
import { randomId } from '../core/elements.ts';
import { returnsToSelection } from '../core/tools.ts';
import {
  chooseOwner, fillAt, fillRatios, floodRegion, ownersInView, pixelBoxToScene, pixelToScene, probeScale, recolorFill, traceRings, withFill, withoutFill,
  FILL_DILATE, FILL_GROW, MAX_FILLS,
} from '../core/fill.ts';
import type { FillOwner } from '../core/fill.ts';
import type { Box, DrawElement, Point } from '../core/types.ts';
import { drawScene } from '../render.ts';
import type { Editor } from './editor.ts';

const NOT_CLOSED = '線で囲まれていないため塗れません';
const NO_OWNER = '塗れる図形の中をクリックしてください';
const TOO_MANY = 'この図形にはこれ以上塗れません';

export function installFill(editor: Editor): void {
  const { state, canvas } = editor;

  /** The picture searched, a canvas of our own read back once per click. */
  const probe = document.createElement('canvas');
  const probeCtx = probe.getContext('2d', { willReadFrequently: true });
  const probeRc = rough.canvas(probe);

  /** Put `owner` (changed) in place of the element with its id, as one undo step; then the tool hands back unless locked. */
  function replace(owner: DrawElement) {
    editor.setElements(state.elements.map((el) => (el.id === owner.id ? owner : el)));
    editor.commit();
    if (returnsToSelection('fill', state.toolLocked)) editor.setTool('selection');
  }

  function fillClick(e: MouseEvent) {
    if (!probeCtx) return;
    const dpr = window.devicePixelRatio || 1;
    const { view } = state;
    const r = canvas.getBoundingClientRect();
    const { width, height } = editor.visibleSize();
    // The part of the scene in view (left of the asset drawer when it is open).
    const seen: Box = { x: -view.scrollX, y: -view.scrollY, width: width / view.zoom, height: height / view.zoom };
    const owners: FillOwner[] = ownersInView(state.elements, seen);
    const point = editor.scenePoint(e);

    // On an existing fill (the topmost owner's first): recolour it, or with Shift take it away.
    for (let i = owners.length - 1; i >= 0; i--) {
      const owner = owners[i];
      const hit = fillAt(owner, point);
      if (!hit) continue;
      if (e.shiftKey) replace(withoutFill(owner, hit.id));
      else if (hit.color !== state.currentFillStyle.color) replace(recolorFill(owner, hit.id, state.currentFillStyle.color));
      return;
    }

    // The view drawn plainly (see SceneOptions.plain), as device pixels, or fewer on a large sharp view
    // (see probeScale) so the search stays quick.
    const scale = probeScale(width, height, dpr);
    const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
    probe.width = w;
    probe.height = h;
    drawScene(probeCtx, probeRc, state.elements, view, { background: state.background, dpr: scale, images: editor.images, mermaids: editor.mermaids, plain: true });
    const pixels = probeCtx.getImageData(0, 0, w, h).data;
    const seed: Point = [Math.floor((e.clientX - r.left) * scale), Math.floor((e.clientY - r.top) * scale)];
    const region = floodRegion(pixels, w, h, seed, state.currentFillStyle.tolerance, FILL_DILATE * scale);
    if (region.open || !region.box) {
      editor.toast(NOT_CLOSED);
      return;
    }
    const owner = chooseOwner(owners, pixelBoxToScene(view, scale, region.box), view.zoom);
    const rings = owner && traceRings(region.mask, w, h, FILL_GROW * scale).map((ring) => ring.map((p) => pixelToScene(view, scale, p)));
    const ratios = owner && rings?.length ? fillRatios(owner, rings) : null;
    if (!owner || !ratios) {
      editor.toast(NO_OWNER);
      return;
    }
    if ((owner.fills?.length ?? 0) >= MAX_FILLS) {
      editor.toast(TOO_MANY);
      return;
    }
    replace(withFill(owner, { id: randomId(), color: state.currentFillStyle.color, rings: ratios }));
  }

  editor.fillClick = fillClick;
}
