// The toolbar's tools, the shapes button's shapes, and the tool lock that keeps a drawing tool picked after each shape.
import type { ElementType, LinearType, ShapeType } from './types.ts';

/** The shapes the toolbar's one shapes button holds: the three shapes, the triangle (a rectangle drawn as one), the block arrow, the freeshape and the brace. */
export type ShapeTool = ShapeType | 'triangle' | 'blockArrow' | 'freeshape' | 'brace';
export const SHAPE_TOOLS: readonly ShapeTool[] = ['rectangle', 'diamond', 'ellipse', 'triangle', 'blockArrow', 'freeshape', 'brace'];
export const isShapeTool = (v: unknown): v is ShapeTool => SHAPE_TOOLS.some((t) => t === v);
/** The kind of element a drawing tool makes: its own name, but for the triangle (a rectangle drawn as one). */
export const elementTypeOf = <T extends string>(tool: T): Exclude<T, 'triangle'> | 'rectangle' => (tool === 'triangle' ? 'rectangle' : tool as Exclude<T, 'triangle'>);

/**
 * What can be picked: a kind of element to draw (a blur too), the selection, the hand, the eraser, or the fill
 * (bucket), which has no toolbar button (the … menu and G pick it).
 */
export type Tool = 'selection' | 'hand' | ShapeTool | LinearType | 'freedraw' | 'highlight' | 'text' | 'note' | 'blur' | 'eraser' | 'fill' | 'effect';
export const TOOLS: readonly Tool[] = ['selection', 'hand', 'rectangle', 'diamond', 'ellipse', 'triangle', 'blockArrow', 'freeshape', 'brace', 'arrow', 'line', 'freedraw', 'highlight', 'text', 'note', 'blur', 'eraser', 'fill', 'effect'];
export const isTool = (v: unknown): v is Tool => TOOLS.some((t) => t === v);

/**
 * The kinds of element that, once drawn, hand back to the selection tool unless the tool is locked. A fill never
 * does: several places are often filled in a row (Esc or another tool ends it).
 */
const HANDS_BACK: readonly string[] = ['rectangle', 'diamond', 'ellipse', 'blockArrow', 'freeshape', 'brace', 'arrow', 'line', 'text', 'note', 'blur', 'effect'];

/** Whether finishing an element of this kind goes back to the selection tool. The pen and the highlighter never do. */
export const returnsToSelection = (kind: string, locked: boolean): boolean => !locked && HANDS_BACK.includes(kind);

/** The saved tool lock; anything but `true` (missing, damaged) is off. */
export const readToolLocked = (prefs: Readonly<Record<string, unknown>>): boolean => prefs.toolLocked === true;

/** The shape the shapes button shows when nothing was saved. */
export const DEFAULT_SHAPE: ShapeTool = 'rectangle';

/** The saved last shape of the shapes button; anything else (missing, damaged, another tool) is the rectangle. */
export const readLastShape = (prefs: Readonly<Record<string, unknown>>): ShapeTool => (isShapeTool(prefs.lastShape) ? prefs.lastShape : DEFAULT_SHAPE);
