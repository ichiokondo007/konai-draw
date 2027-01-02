// The shapes of the data the app works on. Types only, no code.

/** A point as [x, y]. */
export type Point = [number, number];
/** An axis-aligned box. */
export type Box = { x: number; y: number; width: number; height: number };
export type Size = { width: number; height: number };

export type ShapeType = 'rectangle' | 'diamond' | 'ellipse';
/** A shape a rectangle may be drawn as instead (see shapes.ts): a rectangle in every other way. */
export type BoxShape = 'cylinder' | 'cloud' | 'person' | 'document' | 'hexagon' | 'parallelogram' | 'trapezoid' | 'pill' | 'triangle';
export type LinearType = 'line' | 'arrow';
/** An arrowhead's kind: open (two strokes, ＜), a filled triangle (▲) or a filled dot (●). */
export type Arrowhead = 'arrow' | 'triangle' | 'dot';
/** An arrowhead's size (see ARROWHEAD_SIZES). */
export type ArrowheadSize = 'small' | 'medium' | 'large';
export type ElementType = ShapeType | 'blockArrow' | 'brace' | 'freeshape' | LinearType | 'freedraw' | 'highlight' | 'text' | 'image' | 'note' | 'blur' | 'effect' | 'table' | 'mermaid';

import type { KindRecord } from './kinds.ts';
import type { KeptTemplate } from './templates.ts';
import type { MermaidKind } from './mermaidElement.ts';
import type { MermaidStyle } from './mermaidLook.ts';
import type { RoleStyle, ThemeRole } from './theme.ts';

export type FillStyle = 'hachure' | 'cross-hatch' | 'solid' | 'pencil';
/** How close a hatched or pencil fill's lines lie: 1 (light) to 5 (dense). */
export type FillDensity = 1 | 2 | 3 | 4 | 5;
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
  /** The radius (px) of round corners; left out: worked out from the size, as it always was (see look.ts). Only with `rounded`. */
  cornerRadius?: number;
  /** A hatched or pencil fill's density and direction (degrees); left out: as they always were (see look.ts). */
  fillDensity?: FillDensity;
  fillAngle?: number;
  opacity: number;
}

/** How a blur hides what is under it: a smooth blur or a mosaic. */
export type BlurMode = 'blur' | 'mosaic';
/** How strongly a blur hides (see blur.ts for the sizes). */
export type BlurStrength = 'weak' | 'medium' | 'strong';

/**
 * The style-panel fields: the shared style plus a text's font, a blur's mode and strength, a block arrow's
 * direction and the fill tool's tolerance (the fill tool's colour is its strokeColor row).
 */
export type StyleProp = keyof ElementStyle | 'fontFamily' | 'mode' | 'strength' | 'double' | 'tolerance' | 'form' | 'roundCorners' | 'smooth' | 'direction' | 'route' | 'corners' | 'startArrowhead' | 'endArrowhead' | 'arrowheadSize' | 'labelSize' | 'labelSide' | 'cellAlign' | 'cellBold' | 'cellItalic' | 'tableHeader';
/** Some style-panel fields with their values (copied style, a style to apply). `tolerance` is the fill tool's only. */
export type StylePatch = Partial<ElementStyle> & { fontFamily?: string; mode?: BlurMode; strength?: BlurStrength; double?: boolean; tolerance?: number; form?: FreeshapeForm; roundCorners?: boolean; smooth?: boolean; direction?: BraceDirection;
  route?: LineRoute; corners?: LineCorners; startArrowhead?: Arrowhead | null; endArrowhead?: Arrowhead | null; arrowheadSize?: ArrowheadSize;
  labelSize?: number; labelSide?: 'beside' | 'on';
  /** A table's chosen cells' (or all its cells') alignment, weight and slant: never a next style. */
  cellAlign?: TextAlign; cellBold?: boolean; cellItalic?: boolean;
  /** A table's headers: none, its first row, its first column, or both. */
  tableHeader?: 'none' | 'row' | 'column' | 'both';
  /** Copied from a Mermaid diagram: all of its look, its theme's by role too. For another diagram only. */
  mermaid?: MermaidStyle };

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
  /** The groups it belongs to, innermost first (see groups.ts); left out when none. */
  groupIds?: string[];
  /**
   * A lasting name an agent or a template gave it (see isKey in scene.ts): one per drawing, never on a copy.
   * Operations take it where they take an id. Left out when none.
   */
  key?: string;
  /**
   * What is a fixed number of px on it — the room round its words, its arrowheads, the gap at its ends — is this many
   * times as big: a shape, table or line of a Mermaid diagram that was released bigger or smaller. Left out: 1.
   */
  pxScale?: number;
}

/**
 * A bucket fill held by its owner (see fill.ts): its colour and its region as rings, the outer ring first and
 * then the holes. Each point is a ratio of the owner's unturned box ((0, 0) its top-left, (1, 1) its
 * bottom-right); a region may reach outside the box (files allow -4 to 5). Drawn with multiply right after
 * the owner, so it moves, resizes and turns with it.
 */
export interface Fill {
  id: string;
  /** #rrggbb */
  color: string;
  rings: Point[][];
}

/** The fields of an element that can hold fills (images, pen strokes, rectangles, diamonds, ellipses, block arrows, freeshapes). */
export interface FillHolder {
  /** Bottom to top. */
  fills?: Fill[];
}

/** Where a shape's text sits: the middle, a side, or a corner (see labels.ts). */
export type LabelPos = 'center' | 'top' | 'bottom' | 'left' | 'right' | 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight';

/** The fields of an element that can carry text inside it (shapes, block arrows, freeshapes, pictures). */
export interface LabelHolder {
  /** The text at each position used; none empty. */
  labels?: Partial<Record<LabelPos, string>>;
  /** The middle text's size (the sides' and corners' are smaller); 20 when missing. */
  labelSize?: number;
  /** The texts' font (a FontId); konai-font when missing. */
  labelFont?: string;
}

/**
 * A connection point on a side of a shape (a part's pin): lines are tied to it by its `id` (see ports.ts). It
 * sits `at` along its side (0..1, left to right or top to bottom in the shape's own frame); without `at`, the
 * ports of one side that have none share it out evenly, in their order.
 */
export interface Port {
  /** Its name among the shape's ports: 1 to 64 characters, one of each. */
  id: string;
  /** The text drawn beside it; the id when left out, nothing when "". */
  name?: string;
  side: Side;
  at?: number;
}
/** The fields of an element that can have connection points (rectangles and their shapes, diamonds, ellipses, pictures). */
export interface PortHolder {
  /** Left out when none. */
  ports?: Port[];
}
export interface ShapeElement extends ElementBase, FillHolder, LabelHolder, PortHolder {
  type: ShapeType;
  /**
   * A rectangle only: the shape it is drawn as (a cylinder, a cloud…; see shapes.ts). Left out for a plain
   * rectangle. Its box, text, connections and groups are a rectangle's, so an app that does not know the field
   * shows a rectangle.
   */
  shape?: BoxShape;
  /** A triangle only: where its point faces. Left out: up. */
  direction?: BraceDirection;
}

/**
 * A block arrow: a filled shape drawn pointing along +x inside its box (other directions are its `angle`).
 * Lines and arrows connect to its box, like a rectangle's. See blockArrow.ts.
 */
export interface BlockArrowElement extends ElementBase, FillHolder, LabelHolder {
  type: 'blockArrow';
  /** The head's length over the whole length, 0.1 to 0.9 (two heads are shrunk so they never overlap). */
  headRatio: number;
  /** The shaft's thickness over the whole thickness, 0.1 to 1. */
  shaftRatio: number;
  /** A head at both ends. */
  double: boolean;
}

/**
 * A point's two handles on a curve shaped by its points (see bezier.ts): where the curve comes in from and where
 * it goes out to, as offsets from the point — [in dx, in dy, out dx, out dy].
 */
export type CurveHandle = [number, number, number, number];

/** A line's route: straight through its points, an elbow (level and upright sections) or a curve. */
export type LineRoute = 'straight' | 'elbow' | 'curve';
/** A line's turns: sharp, rounded, or smooth (a curve pulled toward each turn). */
export type LineCorners = 'sharp' | 'round' | 'smooth';

/** A side of a shape, in its own (unturned) frame. */
export type Side = 'top' | 'right' | 'bottom' | 'left';

/**
 * Which shape an end of a line is connected to. With a `side`, the end sits on that side, at `at` along it
 * (0..1, left to right or top to bottom; when left out, ends on the same side share it out evenly); without
 * one, the end goes where the line meets the outline. With a `port`, the end sits on that connection point of
 * the shape (and has no side or place of its own). With an `anchor`, on that very point of the shape.
 * An end may also be tied to another line or arrow (a shared rail): then there is no side, and `at` is the share
 * of the way along that line (0..1, from its start); left out, the end goes to the nearest point of it.
 */
export interface Binding {
  elementId: string;
  side?: Side;
  at?: number;
  port?: string;
  /**
   * The end fixed on one point of its shape: shares of the shape's width and height (0..1 each, in its own
   * unturned frame), on its outline or inside it. Then there is no side, place or port. Never on a line.
   */
  anchor?: Point;
  /**
   * The end on a row of a table: at the middle of that row (0 the first), on `side` (left or right). It follows
   * the row as rows are put in, taken out or grow. Then there is no place, port or anchor. Only on a table.
   */
  row?: number;
}

export interface LinearElement extends ElementBase {
  type: LinearType;
  /** Relative to x, y; the first is [0, 0] once drawn. */
  points: Point[];
  /** An arrowhead at the last point, or none. An arrow starts with one; a line without. */
  endArrowhead?: Arrowhead | null;
  /** An arrowhead at the first point, or none. */
  startArrowhead: Arrowhead | null;
  /** How big both arrowheads are (left out: medium; see arrowheads.ts). */
  arrowheadSize?: ArrowheadSize;
  /** How it runs from end to end: straight through its points, or worked out from its ends (see route.ts). */
  route: LineRoute;
  /** How its turns are drawn (an elbow's, or a straight line's at its waypoints). */
  corners: LineCorners;
  /** Where an elbow turns: a share of the way from start to end (0..1). */
  bend: number;
  /**
   * A curve only, once it is shaped by hand: its points are then the points it runs through, and these their
   * handles (as many as the points; null: a corner). Left out, a curve is worked out from its ends.
   */
  handles?: (CurveHandle | null)[];
  /** The shape the first point is connected to, or null. */
  startBinding?: Binding | null;
  /** The shape the last point is connected to, or null (never the start's shape). */
  endBinding?: Binding | null;
  /** A text at the middle of the line (see labels.ts); none empty. */
  label?: string;
  /** Beside the line (above a level stretch, right of an upright one), or on it, cutting it. */
  labelSide?: 'beside' | 'on';
  /** Where along the line the label is: a share of its length from the start (0..1); at its middle when missing. */
  labelAt?: number;
  /** The label's size; 14 when missing. */
  labelSize?: number;
  /** The label's font (a FontId); konai-font when missing. */
  labelFont?: string;
}

export interface FreedrawElement extends ElementBase, FillHolder {
  type: 'freedraw';
  /** As drawn. Two points in a row that are the same are a corner: the stroke is straight up to it (see pen.ts). */
  points: Point[];
  /** なめらか: drawn through fewer points, the hand's shake taken out (see pen.ts). Left out: as drawn. */
  smooth?: boolean;
}

/**
 * A freeshape: a closed outline drawn by hand, like a pen stroke whose end joins its start. The last point is
 * never the first again: the type says it is closed. Its background is drawn inside the outline; lines and
 * arrows connect to its box, like a rectangle's (see freeshape.ts).
 */
export interface FreeshapeElement extends ElementBase, FillHolder, LabelHolder {
  type: 'freeshape';
  /** Relative to x, y; the first is [0, 0] once drawn. At least three. The shape as it is seen. */
  points: Point[];
  /** As drawn by hand, its corners made straight, level and upright, or an ellipse (see freeshapeForm.ts). */
  form: FreeshapeForm;
  /** Straight or level and upright: its corners rounded as a rectangle's are. Not `rounded`, which it carries unused. */
  roundCorners: boolean;
  /** The points as drawn by hand, relative to x, y; kept while the form is not 'hand', to go back to. */
  handPoints?: Point[];
  /** The form 'curve' only: its points' handles (as many as the points; null: a corner). Left out: all corners. */
  handles?: (CurveHandle | null)[];
}

/** Where a brace's point faces: ｛ left, ｝ right, ︷ up, ︸ down. */
export type BraceDirection = 'left' | 'right' | 'up' | 'down';

/**
 * A brace: one curly bracket filling its box, its point facing `direction` (see brace.ts). A line only: the
 * background fields are carried but not used. Lines and arrows connect to its box, like a rectangle's.
 */
export interface BraceElement extends ElementBase {
  type: 'brace';
  direction: BraceDirection;
}

/** 'curve': an outline shaped by its points and their handles (see bezier.ts). */
export type FreeshapeForm = 'hand' | 'straight' | 'orthogonal' | 'ellipse' | 'curve';

/**
 * A highlighter stroke: a smooth band drawn once with multiply, so what is under it shows through
 * (see highlight.ts). `strokeWidth` is one of HIGHLIGHT_WIDTHS; the other line and fill fields are carried
 * but not used. It never takes a line end.
 */
export interface HighlightElement extends ElementBase {
  type: 'highlight';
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

export interface ImageElement extends ElementBase, FillHolder, LabelHolder, PortHolder {
  type: 'image';
  /** Key into the file store. */
  fileId: string;
}

/**
 * A sticky note: a filled paper with wrapped text and the day it was made. `strokeColor` is the text's
 * colour, `backgroundColor` the paper's; the fill is always solid. The height is
 * max(minHeight, what the wrapped text needs) (see wrap.ts).
 */
export interface NoteElement extends ElementBase {
  type: 'note';
  text: string;
  fontSize: number;
  /** A bundled font id (see fonts.ts). */
  fontFamily: string;
  /** When the note was made, in ms since the epoch; 0 when unknown (no date is shown). */
  createdAt: number;
  /** The height the note was placed (or last resized) at; the text can only make it taller. */
  minHeight: number;
}

/**
 * A blur: a rectangle that blurs (or turns to a mosaic) whatever was drawn under it, as drawn and as
 * exported. The picture under it is left as it is, so the saved file still holds it. The colour and line
 * fields are carried but not used, and it is always opaque (opacity 100).
 */
export interface BlurElement extends ElementBase {
  type: 'blur';
  mode: BlurMode;
  strength: BlurStrength;
}

/** An effect's kind (see effects.ts). */
export type EffectKind = 'exclaim' | 'sparkle' | 'burst' | 'accent' | 'bars' | 'heart' | 'check' | 'swoosh' | 'scribble' | 'puff';

/**
 * An effect (効果線): one of ten hand-drawn marks stretched to fill its box (see effects.ts). Its closed marks
 * take the background colour; lines never connect to it, and it holds no text.
 */
export interface EffectElement extends ElementBase {
  type: 'effect';
  kind: EffectKind;
}

/** One cell of a table: its text, and its own colour and look when it has them (see table.ts). */
export interface TableCell {
  text: string;
  /** The cell's background colour; none when missing. */
  fill?: string;
  /** Its text's alignment; left (a header row's: centre) when missing. */
  align?: TextAlign;
  bold?: true;
  italic?: true;
}

/**
 * A table: rows of cells, drawn with rough lines (see table.ts). `columnWidths` are set by the user (or fitted
 * when made); `rowHeights` follow the wrapped text and are kept so it draws without measuring. width and height
 * are their sums. Lines and arrows connect to its box, like a rectangle's.
 */
export interface TableElement extends ElementBase {
  type: 'table';
  columnWidths: number[];
  rowHeights: number[];
  /** cells[row][col]; every row as long as columnWidths, as many rows as rowHeights. */
  cells: TableCell[][];
  /** The first row is a header: bold, centred, a thick line under it. */
  header: boolean;
  /** The first column is a header too: bold, centred, a thick line on its right. Left out when not. */
  headerColumn?: true;
  /** The header cells' text colour; the lines' colour when missing. */
  headerTextColor?: string;
  /** Each row's least height (0: as its text needs); left out when every row follows its text. */
  rowMinHeights?: number[];
  /** The text size; 16 when missing. */
  labelSize?: number;
  /** The text font (a FontId); konai-font when missing. */
  labelFont?: string;
}

/**
 * A Mermaid diagram, kept as its text and drawn from it each time (see mermaidEngine.ts, mermaidParts.ts): what is
 * drawn is not in the file. Its colours, fill and line are those of its parts that the text writes none for (see
 * mermaidPaint.ts).
 */
export interface MermaidElement extends ElementBase {
  type: 'mermaid';
  /** Its text, as written: kept even when it cannot be drawn. */
  code: string;
  /** What the text's first line says it is; left out when that is none of the kinds drawn. */
  kind?: MermaidKind;
  /** Its size drawn at 1:1: width / naturalWidth is how much it is enlarged. */
  naturalWidth: number;
  naturalHeight: number;
  /** What a theme gave its parts, by the roles they play: goes before the element's own colours, fill and line. */
  look?: Partial<Record<MermaidRole, RoleStyle>>;
  /** The size of its boxes' words at 1:1 (its lines' are 14/20 of it); left out: 14, all of them. */
  labelSize?: number;
  /** Its words' font (a FontId); konai-font when missing. */
  labelFont?: string;
}
/** The roles the parts of a Mermaid diagram play (see mermaidPaint.ts). */
export type MermaidRole = Exclude<ThemeRole, 'accent'>;

export type DrawElement = ShapeElement | BlockArrowElement | BraceElement | FreeshapeElement | LinearElement | FreedrawElement | HighlightElement | TextElement | ImageElement | NoteElement | BlurElement | EffectElement | TableElement | MermaidElement;
/** Elements drawn from a list of points. */
export type PointsElement = LinearElement | FreedrawElement | FreeshapeElement | HighlightElement;

/** One picture, inline as a data URL. */
export interface FileEntry {
  mimeType: string;
  dataURL: string;
}
/** fileId to picture. */
export type Files = Record<string, FileEntry>;

/** The way a laid-out drawing's ranks run: top to bottom, left to right, bottom to top, right to left. */
export type FlowDirection = 'TB' | 'LR' | 'BT' | 'RL';

export interface AppState {
  viewBackgroundColor: string;
  zoom: number;
  scrollX: number;
  scrollY: number;
  /** The direction the diagram operation last laid this drawing out in (see diagram.ts); left out when none. */
  diagramDirection?: FlowDirection;
  /** The drawing's theme (its id, see theme.ts): what is made in it takes that theme's look; left out when none. */
  theme?: string;
  /** The diagram kinds the drawing holds (a sequence diagram, an ER diagram…; see kinds.ts); left out when none. */
  kinds?: KindRecord[];
  /** What the file says of itself as a template (see templates.ts), when it is one: it stays in it. In the file it is not in appState but beside it. */
  template?: KeptTemplate;
  /** Which template the drawing was opened from, or saved as, and what that one says of itself: the 保存 window is filled with it. Beside appState too, under a name of its own: the drawing is no template for that. */
  templateMemo?: KeptTemplate;
}
/** The view transform: screen = (scene + scroll) * zoom. */
export type View = Pick<AppState, 'zoom' | 'scrollX' | 'scrollY'>;
