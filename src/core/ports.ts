// Connection points (ports): named places on the sides of a shape that lines are tied to — a part's pins in a
// wiring sketch. A port belongs to its shape (`ports`); a line's end names it (`Binding.port`). Where a port sits
// is a side and a share of the way along it, like an end tied to a side, so it follows the shape when it is
// resized or turned. Pure, no DOM. Where the point is on the outline is worked out in bindings.ts.
import { SIDES } from './route.ts';
import type { DrawElement, ImageElement, Port, ShapeElement, Side } from './types.ts';

/** At most this many ports on one shape. */
export const MAX_PORTS = 64;
/** A port's id and name are at most this long. */
export const MAX_PORT_NAME = 64;
/** The size a port's name is written in. */
export const PORT_NAME_SIZE = 12;
/** The room each port of a left or right side needs, for a shape sized to hold its ports. */
export const PORT_PITCH = 28;
/** The radius of the dot drawn at a port. */
export const PORT_DOT = 3;
/** Between a port's dot and its name. */
export const PORT_NAME_GAP = 7;

export type PortHolderElement = ShapeElement | ImageElement;
export function canHoldPorts(el: DrawElement): el is PortHolderElement {
  return el.type === 'rectangle' || el.type === 'diamond' || el.type === 'ellipse' || el.type === 'image';
}

/** A port's id: 1 to MAX_PORT_NAME characters, none of them a control character. */
export const isPortId = (v: unknown): v is string => typeof v === 'string' && v.length >= 1 && v.length <= MAX_PORT_NAME && !/[\u0000-\u001f\u007f]/.test(v);
const isPortName = (v: unknown): v is string => typeof v === 'string' && v.length <= MAX_PORT_NAME && !/[\u0000-\u001f\u007f]/.test(v);
const isShare = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;

/** One port as it is kept: its fields in one order, a name only when it differs from the id. */
export function makePort(id: string, side: Side, name?: string, at?: number): Port {
  return { id, ...(name !== undefined && name !== id ? { name } : {}), side, ...(at === undefined ? {} : { at }) };
}

/** The `ports` field read from a file: the good ones, each id once, at most MAX_PORTS; nothing when none is left. */
export function readPorts(raw: Readonly<Record<string, unknown>>): { ports?: Port[] } {
  const given: unknown = raw.ports;
  if (!Array.isArray(given)) return {};
  const list: readonly unknown[] = given;
  const seen = new Set<string>();
  const ports: Port[] = [];
  for (const p of list) {
    if (ports.length >= MAX_PORTS) break;
    if (!p || typeof p !== 'object') continue;
    const r: Readonly<Record<string, unknown>> = { ...p };
    const side = SIDES.find((s) => s === r.side);
    if (!isPortId(r.id) || seen.has(r.id) || !side) continue;
    seen.add(r.id);
    ports.push(makePort(r.id, side, isPortName(r.name) ? r.name : undefined, isShare(r.at) ? r.at : undefined));
  }
  return ports.length ? { ports } : {};
}

/** What is written beside a port: its name, else its id. */
export const portName = (p: Port): string => p.name ?? p.id;

/** Each port with the share of its side it sits at: its own `at`, or an even share among the side's ports without one. */
export function portPlaces(ports: readonly Port[] | undefined): { port: Port; side: Side; at: number }[] {
  if (!ports?.length) return [];
  const free = new Map<Side, number>();
  for (const p of ports) if (p.at === undefined) free.set(p.side, (free.get(p.side) ?? 0) + 1);
  const nth = new Map<Side, number>();
  return ports.map((port) => {
    if (port.at !== undefined) return { port, side: port.side, at: port.at };
    const i = nth.get(port.side) ?? 0;
    nth.set(port.side, i + 1);
    return { port, side: port.side, at: (i + 1) / ((free.get(port.side) ?? 1) + 1) };
  });
}

/** Where the port `id` sits: its side and its share of it; null when there is no such port. */
export function portPlace(ports: readonly Port[] | undefined, id: string): { side: Side; at: number } | null {
  const found = portPlaces(ports).find((p) => p.port.id === id);
  return found ? { side: found.side, at: found.at } : null;
}

/** An id for a port named `name` that none of `taken` has: the name, then name#2, name#3… */
export function freshPortId(name: string, taken: ReadonlySet<string>): string {
  const base = (name === '' ? 'port' : name).slice(0, MAX_PORT_NAME - 4);
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}#${i}`)) return `${base}#${i}`;
}

/** The ports a name means: the one with that id, else all whose name it is. */
export function portsNamed(ports: readonly Port[] | undefined, name: string): Port[] {
  const list = ports ?? [];
  const exact = list.find((p) => p.id === name);
  return exact ? [exact] : list.filter((p) => portName(p) === name);
}

/** The element with these ports (none: without the field). */
export function withPorts<T extends PortHolderElement>(el: T, ports: readonly Port[]): T {
  if (ports.length) return { ...el, ports: [...ports] };
  if (el.ports === undefined) return el;
  const copy: T = { ...el };
  delete copy.ports;
  return copy;
}
