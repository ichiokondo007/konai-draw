// The 形 row of the style panel: the box shapes (core/shapes.ts) as buttons, to change the chosen boxes' shape
// through the operations entry point (one undo step). Nothing about a shape is written here or in the page:
// the names, what a person reads and the little pictures all come from the catalogue, so this row can be moved
// or rebuilt (or the catalogue grown) without touching the shapes.
import { SHAPE_CATALOG, shapeIconBox, shapeOf, shapeParts } from '../core/shapes.ts';
import type { ShapeName } from '../core/shapes.ts';
import { $ } from './editor.ts';
import type { Editor } from './editor.ts';

const SVG = 'http://www.w3.org/2000/svg';

/** A shape's picture: the shape itself, drawn small from what core/shapes.ts draws for it. */
function shapeIcon(name: ShapeName): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  // The box each shape's picture takes is the catalogue's too (a pill long and low, a person tall).
  for (const part of shapeParts(name, shapeIconBox(name))) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', part.d);
    svg.append(path);
  }
  return svg;
}

export function installShapePicker(editor: Editor): void {
  const { state, canvas } = editor;
  const row = $('shape-row');
  for (const shape of SHAPE_CATALOG) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.shapeName = shape.name;
    button.dataset.tip = shape.label;
    button.setAttribute('aria-label', shape.label);
    button.setAttribute('aria-pressed', 'false');
    button.append(shapeIcon(shape.name));
    row.append(button);
  }

  /** The shape of what is chosen: one name when they are all that shape, 'mixed' when they differ, null when something chosen is no box shape (or nothing is chosen). */
  editor.shapeChoice = () => {
    const chosen = editor.selected();
    if (!chosen.length) return null;
    const shapes = chosen.map((el) => shapeOf(el));
    if (shapes.some((s) => s === null)) return null;
    return shapes.every((s) => s === shapes[0]) ? shapes[0] : 'mixed';
  };

  // A triangle's direction, under the shapes (shown by the panel while triangles are chosen).
  $('triangle-direction-row').addEventListener('click', (e) => {
    const button = e.target instanceof Element ? e.target.closest('button') : null;
    const direction = button instanceof HTMLButtonElement ? button.dataset.direction : undefined;
    if (!direction || editor.action) return;
    if (editor.editing) editor.finishEditing();
    const r = editor.applyOps([...state.selectedIds].map((id) => ({ op: 'update', id, set: { direction } })));
    if (!r.ok) editor.toast('向きを変えられませんでした');
    editor.updateUi();
    editor.requestDraw();
    canvas.focus();
  });

  row.addEventListener('click', (e) => {
    const button = e.target instanceof Element ? e.target.closest('button') : null;
    const name = button instanceof HTMLButtonElement ? button.dataset.shapeName : undefined;
    if (!name || editor.action) return;
    if (editor.editing) editor.finishEditing();
    // Every chosen box in one list: one undo step, and none when they are that shape already.
    const r = editor.applyOps([...state.selectedIds].map((id) => ({ op: 'update', id, set: { shape: name } })));
    if (!r.ok) editor.toast('形を変えられませんでした');
    editor.updateUi();
    editor.requestDraw();
    canvas.focus();
  });
}
