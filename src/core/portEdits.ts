// Changes to a shape's connection points that reach the lines tied to them: the ports set anew, one renamed, one
// added, one taken away. Pure, no DOM. Shared by the operations (update's set.ports) and the right-click menu.
import { isLinear } from './bindings.ts';
import { MAX_PORTS, canHoldPorts, freshPortId, makePort, portPlace, withPorts } from './ports.ts';
import type { Binding, DrawElement, Port, Side } from './types.ts';

/** The lines' ends on shape `id` changed by `change` (unchanged elements are the same objects), and the shape by `shape`. */
function rebound(elements: readonly DrawElement[], id: string, shape: (el: DrawElement) => DrawElement, change: (b: Binding) => Binding): DrawElement[] {
  const at = (b: Binding | null | undefined): Binding | null | undefined => (b && b.elementId === id && b.port !== undefined ? change(b) : b);
  return elements.map((el) => {
    if (el.id === id) return shape(el);
    if (!isLinear(el)) return el;
    const start = at(el.startBinding), end = at(el.endBinding);
    return start === el.startBinding && end === el.endBinding ? el : { ...el, startBinding: start, endBinding: end };
  });
}

/**
 * The shape `id` given the ports `next` (none: the field gone). A line on a port that is no longer there stays
 * where it was: tied to that side at that share of it.
 */
export function withPortsSet(elements: readonly DrawElement[], id: string, next: readonly Port[]): DrawElement[] {
  const shape = elements.find((el) => el.id === id);
  if (!shape || !canHoldPorts(shape)) return [...elements];
  const was = shape.ports;
  return rebound(elements, id, (el) => (canHoldPorts(el) ? withPorts(el, next) : el), (b) => {
    if (b.port === undefined || next.some((p) => p.id === b.port)) return b;
    const place = portPlace(was, b.port);
    return place ? { elementId: id, side: place.side, at: place.at } : { elementId: id };
  });
}

/** The shape `id` without its port `portId` (see withPortsSet for the lines on it). */
export function withoutPort(elements: readonly DrawElement[], id: string, portId: string): DrawElement[] {
  const shape = elements.find((el) => el.id === id);
  if (!shape || !canHoldPorts(shape)) return [...elements];
  return withPortsSet(elements, id, (shape.ports ?? []).filter((p) => p.id !== portId));
}

/**
 * The port `portId` of shape `id` named `name`: its id becomes the name too (numbered when another port has it),
 * and the lines on it follow. An empty name shows nothing and keeps the id.
 */
export function renamedPort(elements: readonly DrawElement[], id: string, portId: string, name: string): DrawElement[] {
  const shape = elements.find((el) => el.id === id);
  if (!shape || !canHoldPorts(shape) || !shape.ports?.some((p) => p.id === portId)) return [...elements];
  const others = new Set(shape.ports.filter((p) => p.id !== portId).map((p) => p.id));
  const nextId = name === '' ? portId : freshPortId(name, others);
  const ports = shape.ports.map((p) => (p.id === portId ? makePort(nextId, p.side, name, p.at) : p));
  return rebound(elements, id, (el) => (canHoldPorts(el) ? withPorts(el, ports) : el), (b) => (b.port === portId ? { elementId: id, port: nextId } : b));
}

/**
 * A port added to shape `id` on `side` at `at`, named P1, P2… (the first not taken): the elements and the new
 * port's id; null when the shape cannot have one more.
 */
export function addedPort(elements: readonly DrawElement[], id: string, side: Side, at: number): { elements: DrawElement[]; portId: string } | null {
  const shape = elements.find((el) => el.id === id);
  if (!shape || !canHoldPorts(shape) || (shape.ports?.length ?? 0) >= MAX_PORTS) return null;
  const taken = new Set((shape.ports ?? []).map((p) => p.id));
  let n = 1;
  while (taken.has(`P${n}`)) n++;
  const port = makePort(`P${n}`, side, undefined, at);
  return { elements: elements.map((el) => (el.id === id && canHoldPorts(el) ? withPorts(el, [...(el.ports ?? []), port]) : el)), portId: port.id };
}
