// The shapes of the data the app works on. Types only, no code.

/** A point as [x, y]. */
export type Point = [number, number];
/** An axis-aligned box. */
export type Box = { x: number; y: number; width: number; height: number };
export type Size = { width: number; height: number };

export type ShapeType = 'rectangle' | 'diamond' | 'ellipse';
export type LinearType = 'line' | 'arrow';
export type ElementType = ShapeType | LinearType | 'freedraw' | 'text' | 'image';

export type FillStyle = 'hachure' | 'cross-hatch' | 'solid';
export type StrokeStyle = 'solid' | 'dashed' | 'dotted';
export type Roughness = 0 | 1 | 2;
export type TextAlign = 'left' | 'center' | 'right';

/** The style every element carries (a picture's colours are carried but not shown). */
export interface ElementStyle {
  strokeColor: string;
  backgroundColor: string;
  fillStyle: FillStyle;
  strokeWidth: number;
  strokeStyle: StrokeStyle;
  roughness: Roughness;
  rounded: boolean;
  opacity: number;
}

/** The style-panel fields: the shared style plus a text's font. */
export type StyleProp = keyof ElementStyle | 'fontFamily';
/** Some style-panel fields with their values (copied style, a style to apply). */
export type StylePatch = Partial<ElementStyle> & { fontFamily?: string };

export interface ElementBase extends ElementStyle {
  id: string;
  type: ElementType;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Radians, clockwise on screen. */
  angle: number;
  seed: number;
}

export interface ShapeElement extends ElementBase {
  type: ShapeType;
}

/** A line or arrow end connected to a shape (see bindings.ts). */
export interface Binding {
  elementId: string;
}

export interface LinearElement extends ElementBase {
  type: LinearType;
  /** Relative to x, y; the first is [0, 0] once drawn. */
  points: Point[];
  /** Arrows only: 'arrow', or null for none. */
  endArrowhead?: 'arrow' | null;
  /** The shape the first point is connected to, or null. */
  startBinding?: Binding | null;
  /** The shape the last point is connected to, or null (never the start's shape). */
  endBinding?: Binding | null;
}

export interface FreedrawElement extends ElementBase {
  type: 'freedraw';
  points: Point[];
}

export interface TextElement extends ElementBase {
  type: 'text';
  text: string;
  fontSize: number;
  textAlign: TextAlign;
  /** A bundled font id (see fonts.ts). */
  fontFamily: string;
}

export interface ImageElement extends ElementBase {
  type: 'image';
  /** Key into the file store. */
  fileId: string;
}

export type DrawElement = ShapeElement | LinearElement | FreedrawElement | TextElement | ImageElement;
/** Elements drawn from a list of points. */
export type PointsElement = LinearElement | FreedrawElement;

/** One picture, inline as a data URL. */
export interface FileEntry {
  mimeType: string;
  dataURL: string;
}
/** fileId to picture. */
export type Files = Record<string, FileEntry>;

export interface AppState {
  viewBackgroundColor: string;
  zoom: number;
  scrollX: number;
  scrollY: number;
}
/** The view transform: screen = (scene + scroll) * zoom. */
export type View = Pick<AppState, 'zoom' | 'scrollX' | 'scrollY'>;
