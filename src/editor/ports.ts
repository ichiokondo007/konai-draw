// A shape's connection points by hand: the right-click menu's items (add one where the outline was clicked,
// rename or remove the one clicked) and the small box a port's name is typed in. The data is core/ports.ts and
// core/portEdits.ts; tying a line's end to a port is pointer.ts.
import { bindEndTo, bindingOf, endPoints, isBindable, placeOnOutline, portAt, portPoint } from '../core/bindings.ts';
import { MAX_PORTS, MAX_PORT_NAME, canHoldPorts, portName } from '../core/ports.ts';
import { addedPort, renamedPort, withoutPort } from '../core/portEdits.ts';
import { toScreen } from '../core/view.ts';
import type { MenuEntry, MenuItem } from '../contextMenu.ts';
import type { DrawElement, Point } from '../core/types.ts';
import type { Editor } from './editor.ts';

/** How near (screen pixels) the outline or a port a right click must be to mean it. */
const REACH = 10;

export function installPorts(editor: Editor): void {
  const { state, canvas } = editor;
  const input = document.createElement('input');
  input.id = 'port-name';
  input.type = 'text';
  input.maxLength = MAX_PORT_NAME;
  input.spellcheck = false;
  input.hidden = true;
  input.setAttribute('aria-label', '接続点の名前');
  document.body.append(input);
  /** The port whose name is being typed; `fresh`: it was added just now and is not yet an undo step. */
  let naming: { shape: string; port: string; fresh: boolean } | null = null;

  function close(keep: boolean) {
    const now = naming;
    if (!now) return;
    naming = null;
    input.hidden = true;
    const shape = state.elements.find((el) => el.id === now.shape);
    const port = shape && canHoldPorts(shape) ? shape.ports?.find((p) => p.id === now.port) : undefined;
    const name = input.value.trim();
    const changed = keep && port !== undefined && name !== portName(port);
    if (changed) editor.setElements(renamedPort(state.elements, now.shape, now.port, name));
    // A port added just now is one undo step with the name it was given.
    if (changed || now.fresh) editor.commit();
    editor.requestDraw();
    canvas.focus();
  }

  function startNaming(shapeId: string, portId: string, fresh: boolean) {
    const shape = state.elements.find((el) => el.id === shapeId);
    const port = shape && canHoldPorts(shape) ? shape.ports?.find((p) => p.id === portId) : undefined;
    const at = shape && isBindable(shape) ? portPoint(shape, portId, 0) : null;
    if (!port || !at) return;
    naming = { shape: shapeId, port: portId, fresh };
    const r = canvas.getBoundingClientRect();
    const [sx, sy] = toScreen(state.view, at[0], at[1]);
    input.value = portName(port);
    input.hidden = false;
    input.style.left = `${Math.round(r.left + sx - 60)}px`;
    input.style.top = `${Math.round(r.top + sy - 14)}px`;
    input.focus();
    input.select();
  }

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); close(true); }
    else if (e.key === 'Escape') { e.preventDefault(); close(false); }
    e.stopPropagation();
  });
  input.addEventListener('blur', () => close(true));

  editor.portItems = (hit, at) => {
    const reach = REACH / state.view.zoom;
    const item = (id: string, label: string, enabled: boolean, run: () => void): MenuItem => ({ id, label, keys: '', enabled, run });
    // The end of the lone selected line, when it has a place of its own (an anchor, a side, a port): back to where
    // the line meets the shape by itself.
    const line = editor.selectedLine();
    const ends = line && hit?.id === line.id ? endPoints(line) : null;
    const placedEnd = line && ends ? (['start', 'end'] as const).find((end, i) => {
      const b = bindingOf(line, end);
      return !!b && (b.anchor !== undefined || b.side !== undefined || b.port !== undefined || b.at !== undefined) && Math.hypot(ends[i][0] - at[0], ends[i][1] - at[1]) <= reach;
    }) : undefined;
    const endItems: MenuEntry[] = line && placedEnd ? [
      item('autoEnd', 'つなぐ位置を自動に戻す', true, () => {
        const b = bindingOf(line, placedEnd);
        if (!b) return;
        editor.setElements(state.elements.map((el) => (el.id === line.id ? bindEndTo(line, placedEnd, { elementId: b.elementId }) : el)));
        editor.commit();
        editor.requestDraw();
      }),
      'separator',
    ] : [];
    // A port under the pointer, of the shape clicked or (a wire's end lies on its port) of any shape there.
    const holders = hit && canHoldPorts(hit) && isBindable(hit) ? [hit] : [...state.elements].reverse().filter((el) => canHoldPorts(el) && isBindable(el));
    for (const el of holders) {
      const port = isBindable(el) ? portAt(el, at, reach) : null;
      if (!port) continue;
      return [
        ...endItems,
        item('renamePort', '接続点の名前を変える…', true, () => startNaming(el.id, port.id, false)),
        item('removePort', '接続点を消す', true, () => {
          editor.setElements(withoutPort(state.elements, el.id, port.id));
          editor.commit();
          editor.requestDraw();
        }),
        'separator',
      ];
    }
    // A new port: where the outline of the lone selected shape was clicked.
    const sel = editor.selected();
    const shape = hit && canHoldPorts(hit) && isBindable(hit) && sel.length === 1 && sel[0].id === hit.id ? hit : null;
    const place = shape ? placeOnOutline(shape, at, reach) : null;
    if (!shape || !place) return endItems;
    return [
      item('addPort', 'ここに接続点を足す', (shape.ports?.length ?? 0) < MAX_PORTS, () => {
        const added = addedPort(state.elements, shape.id, place.side, place.at);
        if (!added) return;
        editor.setElements(added.elements);
        editor.requestDraw();
        startNaming(shape.id, added.portId, true);
      }),
      'separator',
    ];
  };
}
