// Builds the file-format sample. `node tests/fixtures/makeAllElements.ts` writes tests/fixtures/all-elements.konai.
// Never edit the .konai by hand: after an intended file-format change, rerun this script and commit the new
// sample on its own.
//
// The sample is written exactly as `serialize` returns it, with no trailing newline, so that the file is
// byte-equal to `serialize(parse(file))`. (tests/fixtures/.gitattributes keeps git from touching line ends.)
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement, createImageElement } from '../../src/core/elements.ts';
import { serialize } from '../../src/core/scene.ts';
import { createNote } from '../../src/core/wrap.ts';
import { createBlur } from '../../src/core/blur.ts';
import { createBlockArrow } from '../../src/core/blockArrow.ts';
import { createBrace } from '../../src/core/brace.ts';
import { createEffect } from '../../src/core/effects.ts';
import { createTable, updateCells } from '../../src/core/table.ts';
import { createHighlight } from '../../src/core/highlight.ts';
import { createMermaidElement } from '../../src/core/mermaidElement.ts';
import type { AppState, BoxShape, BraceDirection, CurveHandle, FillDensity, Port, BlockArrowElement, BlurElement, BraceElement, EffectElement, TableElement, Files, FreedrawElement, FreeshapeElement, HighlightElement, ImageElement, LinearElement, MermaidElement, NoteElement, ShapeElement, TextElement } from '../../src/core/types.ts';

export const SAMPLE_PATH = fileURLToPath(new URL('./all-elements.konai', import.meta.url));

/** A 1x1 PNG. */
const PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const FILE_ID = 'fixture-png-1x1';

export const SAMPLE_APP_STATE: AppState = { viewBackgroundColor: '#fdf6e3', zoom: 1.5, scrollX: -40, scrollY: 25, diagramDirection: 'LR' };
export const SAMPLE_FILES: Files = { [FILE_ID]: { mimeType: 'image/png', dataURL: PNG_DATA_URL } };

/**
 * Every field of an element type, optional ones included, except `groupIds` and `key`: most elements are in no
 * group, have no key and are no special shape, and a file leaves the fields out then. They are filled on some elements (see the entries).
 */
type Full<T> = Required<Omit<T, 'groupIds' | 'key' | 'shape' | 'direction' | 'ports' | 'cornerRadius' | 'pxScale' | 'fillDensity' | 'fillAngle' | 'handles'>> & Pick<T & { groupIds?: string[]; key?: string; shape?: BoxShape; direction?: BraceDirection; ports?: Port[]; cornerRadius?: number; pxScale?: number; fillDensity?: FillDensity; fillAngle?: number; handles?: (CurveHandle | null)[] }, 'groupIds' | 'key' | 'shape' | 'direction' | 'ports' | 'cornerRadius' | 'pxScale' | 'fillDensity' | 'fillAngle' | 'handles'>;

/**
 * One element of each kind with every field filled, optional ones included. Each entry is typed as
 * `Full<...>` of its element type, so adding a field to a type in types.ts breaks this function until
 * the field is filled here (and the round-trip test then checks that `parse` keeps it).
 */
export interface FullElements {
  rectangle: Full<ShapeElement>;
  diamond: Full<ShapeElement>;
  ellipse: Full<ShapeElement>;
  // LinearElement is shared by lines and arrows, and `endArrowhead` is for arrows only: parse (cleanElement)
  // keeps it on arrows and drops it from lines. So a full line is every field except `endArrowhead`.
  line: Full<LinearElement>;
  arrow: Full<LinearElement>;
  arrowNoHead: Full<LinearElement>;
  /** Bound at both ends (to `image` and `rotated`), so it only round-trips together with them. */
  connector: Full<LinearElement>;
  /** An elbow, its turns rounded, turning a third of the way, with heads at both ends. */
  elbow: Full<LinearElement>;
  /** With a fill reaching outside its box; as drawn (no `smooth`: a file leaves it out). */
  freedraw: Omit<Full<FreedrawElement>, 'smooth'>;
  /** なめらか. */
  freedrawSmooth: Full<FreedrawElement>;
  textYuseiMagic: Full<TextElement>;
  textYomogi: Full<TextElement>;
  textZenKurenaido: Full<TextElement>;
  /** With two fills, one with a hole. */
  image: Full<ImageElement>;
  /** Turned, with a fill. */
  rotated: Full<ShapeElement>;
  /** Taller than placed (minHeight), turned, not the default paper or font. */
  note: Full<NoteElement>;
  /** A turned mosaic, not the default way or strength, over the image and the connector. */
  blur: Full<BlurElement>;
  /** Two heads, turned to point down, not the default head or shaft. */
  blockArrow: Full<BlockArrowElement>;
  /** Facing up, turned a little, dashed. */
  brace: Full<BraceElement>;
  /** A thick yellow band behind the first text, drawn after it (multiply keeps the text dark). */
  highlight: Full<HighlightElement>;
  /** A thin, turned, see-through underline in a colour from the colour picker. */
  highlightUnderline: Full<HighlightElement>;
  /** A dented outline, hatched, turned, with a fill. */
  freeshape: Full<FreeshapeElement>;
  /** A see-through outline round the first text and highlight, dashed. */
  freeshapeClear: Full<FreeshapeElement>;
  /** A filled heart, turned a little, not the default line. */
  effect: Full<EffectElement>;
  /** A header row in colour, a cell on two lines, round corners, another font. */
  table: Full<TableElement>;
  /** Enlarged by half, turned a little. (All six kinds: mermaid-six.konai.) */
  mermaid: Full<MermaidElement>;
  /** A curve shaped by its points and handles: a smooth point between a corner end and an end with one handle. */
  curve: Full<LinearElement>;
  /** An outline that is a curve: smooth points and one corner, filled, with texts (it keeps no hand points: its points are its own). */
  freeshapeCurve: Omit<Full<FreeshapeElement>, 'handPoints'>;
  /** A rectangle drawn as a triangle, its point facing down. */
  triangle: Full<ShapeElement>;
}

/** createElement draws ids and seeds from this; every element then gets a fixed id and seed anyway. */
const noRandom = (): number => 0;

/** Text at the middle and two corners of every shape that can carry it (the middle on two lines). */
const SHAPE_LABELS: Required<Pick<ShapeElement, 'labels' | 'labelSize' | 'labelFont'>> = {
  labels: { center: 'D30V30F5\n12V→5V', topRight: 'VOUT', bottomLeft: 'GND' }, labelSize: 20, labelFont: 'konai-font',
};
/** A label on every line and arrow, on the line, in another font. */
const LINE_LABEL: Required<Pick<LinearElement, 'label' | 'labelSide' | 'labelAt' | 'labelSize' | 'labelFont'>> = {
  label: '+12V→VIN', labelSide: 'on', labelAt: 0.4, labelSize: 14, labelFont: 'yomogi',
};

export function fullElements(): FullElements {
  return {
    rectangle: {
      ...createElement('rectangle', 10, 20, { strokeColor: '#e03131', backgroundColor: '#ffc9c9', fillStyle: 'hachure', strokeWidth: 1, strokeStyle: 'solid', roughness: 0, rounded: false, opacity: 100 }, noRandom),
      id: 'rect-1', seed: 101, width: 120, height: 80, fills: [],
      ...SHAPE_LABELS,
      // Connection points: one sharing its side out, one with a place and a name of its own, one with no name shown.
      ports: [{ id: 'VIN', side: 'left' }, { id: 'GND#2', name: 'GND', side: 'left', at: 0.8 }, { id: 'tp', name: '', side: 'bottom' }],
      // In a group inside another (rectangle and diamond), and in the outer one (ellipse).
      groupIds: ['group-inner', 'group-outer'],
      // A lasting name (after the groups, as a file has it).
      key: 'sample-key',
    },
    diamond: {
      ...createElement('diamond', 160, 20, { strokeColor: '#2f9e44', backgroundColor: '#b2f2bb', fillStyle: 'cross-hatch', strokeWidth: 4, strokeStyle: 'dashed', roughness: 2, rounded: true, opacity: 80 }, noRandom),
      id: 'diamond-1', seed: 102, width: 100, height: 100, fills: [],
      ...SHAPE_LABELS,
      // In a group inside another (rectangle and diamond), and in the outer one (ellipse).
      groupIds: ['group-inner', 'group-outer'],
    },
    ellipse: {
      ...createElement('ellipse', 300, 20, { strokeColor: '#1971c2', backgroundColor: '#a5d8ff', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'dotted', roughness: 1, rounded: true, opacity: 60 }, noRandom),
      id: 'ellipse-1', seed: 103, width: 140, height: 90, fills: [],
      ...SHAPE_LABELS,
      // In a group inside another (rectangle and diamond), and in the outer one (ellipse).
      groupIds: ['group-outer'],
    },
    line: {
      ...createElement('line', 10, 160, { strokeColor: '#5f3dc4', strokeWidth: 2, strokeStyle: 'dashed', roughness: 1 }, noRandom),
      id: 'line-1', seed: 104, width: 150, height: 40, points: [[0, 0], [150, 40]], endArrowhead: null, arrowheadSize: 'medium', startBinding: null, endBinding: null,
      ...LINE_LABEL,
    },
    arrow: {
      ...createElement('arrow', 200, 160, { strokeColor: '#1e1e1e', strokeWidth: 2, strokeStyle: 'solid', roughness: 1 }, noRandom),
      id: 'arrow-1', seed: 105, width: 120, height: 60, points: [[0, 0], [60, -20], [120, 40]], endArrowhead: 'arrow', arrowheadSize: 'small', corners: 'smooth',
      startBinding: null, endBinding: null,
      ...LINE_LABEL,
    },
    arrowNoHead: {
      ...createElement('arrow', 360, 160, { strokeColor: '#f08c00', strokeWidth: 1, strokeStyle: 'dotted', roughness: 2 }, noRandom),
      id: 'arrow-2', seed: 106, width: 100, height: 0, points: [[0, 0], [100, 0]], endArrowhead: null, arrowheadSize: 'medium',
      startBinding: null, endBinding: null,
      ...LINE_LABEL,
    },
    freedraw: {
      ...createElement('freedraw', 10, 260, { strokeColor: '#0c8599', strokeWidth: 3, opacity: 90 }, noRandom),
      id: 'freedraw-1', seed: 107, width: 60, height: 20, points: [[0, 0], [10, 5], [25, 18], [40, 20], [60, 12]],
      // Reaches outside the stroke's box (a ring closed by several strokes, held by one of them).
      fills: [{ id: 'fill-1', color: '#ffc9c9', rings: [[[0.1, 0.2], [0.9, 0.3], [1.4, 1.6], [-0.25, 1.2]]] }],
    },
    freedrawSmooth: {
      ...createElement('freedraw', 90, 260, { strokeColor: '#0c8599', strokeWidth: 2 }, noRandom),
      id: 'freedraw-2', seed: 127, width: 60, height: 20, points: [[0, 0], [10, 5], [25, 18], [40, 20], [60, 12]], smooth: true,
      fills: [{ id: 'fill-9', color: '#b2f2bb', rings: [[[0.1, 0.2], [0.9, 0.3], [0.5, 0.9]]] }],
    },
    textYuseiMagic: {
      ...createElement('text', 10, 320, { strokeColor: '#1e1e1e' }, noRandom),
      id: 'text-1', seed: 108, width: 96, height: 50, text: 'マーカー\nline 2', fontSize: 20, textAlign: 'left', fontFamily: 'yusei-magic',
    },
    textYomogi: {
      ...createElement('text', 160, 320, { strokeColor: '#c2255c', opacity: 70 }, noRandom),
      id: 'text-2', seed: 109, width: 84, height: 35, text: 'ペン pen', fontSize: 28, textAlign: 'center', fontFamily: 'yomogi',
    },
    textZenKurenaido: {
      ...createElement('text', 320, 320, { strokeColor: '#364fc7' }, noRandom),
      id: 'text-3', seed: 110, width: 64, height: 20, text: '筆ペン', fontSize: 16, textAlign: 'right', fontFamily: 'zen-kurenaido',
    },
    image: {
      ...createImageElement(FILE_ID, 10, 400, 64, 48, noRandom),
      id: 'image-1', seed: 111, opacity: 85,
      // Two fills, the first with a hole.
      fills: [
        { id: 'fill-2', color: '#a5d8ff', rings: [[[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9]], [[0.4, 0.4], [0.4, 0.6], [0.6, 0.6], [0.6, 0.4]]] },
        { id: 'fill-3', color: '#ffec99', rings: [[[0.2, 0.2], [0.3, 0.2], [0.25, 0.3]]] },
      ],
      ...SHAPE_LABELS,
    },
    rotated: {
      ...createElement('rectangle', 200, 400, { strokeColor: '#e8590c', backgroundColor: '#ffe8cc', fillStyle: 'solid', strokeWidth: 2, roughness: 1, rounded: true, opacity: 100 }, noRandom),
      id: 'rotated-1', seed: 112, width: 90, height: 50, angle: 0.5,
      fills: [{ id: 'fill-4', color: '#b2f2bb', rings: [[[0, 0], [0.5, 0], [0.5, 1], [0, 1]]] }],
      ...SHAPE_LABELS,
      // Drawn as another shape (after its labels, as a file has it).
      shape: 'hexagon',
    },
    // Placed about where updateBoundArrows puts it (the editor recomputes bound ends on opening anyway).
    connector: {
      ...createElement('arrow', 78, 424, { strokeColor: '#495057', strokeWidth: 2, strokeStyle: 'solid', roughness: 1 }, noRandom),
      id: 'connector-1', seed: 113, width: 112, height: 0.5, points: [[0, 0], [112, 0.5]], endArrowhead: 'triangle', arrowheadSize: 'large',
      startBinding: { elementId: 'image-1', side: 'right', at: 0.25 }, endBinding: { elementId: 'rotated-1' },
      ...LINE_LABEL,
    },
    elbow: {
      ...createElement('arrow', 420, 400, { strokeColor: '#1971c2', strokeWidth: 2, strokeStyle: 'dashed', roughness: 1 }, noRandom),
      id: 'elbow-1', seed: 122, width: 120, height: 80, points: [[0, 0], [36, 0], [36, 80], [120, 80]], endArrowhead: 'arrow',
      startArrowhead: 'triangle', arrowheadSize: 'medium', route: 'elbow', corners: 'round', bend: 0.3, startBinding: null, endBinding: null,
      ...LINE_LABEL,
    },
    note: {
      ...createNote(360, 400, { strokeColor: '#c2255c', backgroundColor: '#b2f2bb', fontFamily: 'zen-kurenaido', roughness: 2, rounded: false, opacity: 90 }, Date.UTC(2026, 10, 30, 3, 0), noRandom),
      id: 'note-1', seed: 114, width: 180, height: 240, minHeight: 160, angle: -0.1, text: '付箋 note\nlong text', fontSize: 24,
    },
    blur: {
      ...createBlur(20, 410, { mode: 'mosaic', strength: 'strong' }, noRandom),
      id: 'blur-1', seed: 115, width: 120, height: 30, angle: 0.2,
    },
    blockArrow: {
      ...createBlockArrow(560, 20, { strokeColor: '#c2255c', backgroundColor: '#fcc2d7', fillStyle: 'solid', strokeWidth: 4, strokeStyle: 'solid', roughness: 2, rounded: false, opacity: 90 }, { double: true }, noRandom),
      id: 'block-arrow-1', seed: 116, width: 160, height: 70, angle: Math.PI / 2, headRatio: 0.4, shaftRatio: 0.6, fills: [],
      ...SHAPE_LABELS,
    },
    highlight: {
      ...createHighlight(8, 332, { strokeColor: '#ffd43b', strokeWidth: 28, opacity: 100 }, noRandom),
      id: 'highlight-1', seed: 117, width: 90, height: 2, points: [[0, 0], [30, 1], [60, 2], [90, 0]],
    },
    highlightUnderline: {
      ...createHighlight(160, 358, { strokeColor: '#5c940d', strokeWidth: 8, opacity: 60 }, noRandom),
      id: 'highlight-2', seed: 118, width: 84, height: 0, points: [[0, 0], [84, 0]], angle: 0.05,
    },
    brace: {
      ...createBrace(300, 330, { strokeColor: '#2f9e44', strokeWidth: 2, strokeStyle: 'dashed', roughness: 1, opacity: 90 }, { direction: 'up' }, noRandom),
      id: 'brace-1', seed: 121, width: 160, height: 30, angle: 0.1,
    },
    freeshape: {
      ...createElement('freeshape', 560, 220, { strokeColor: '#1971c2', backgroundColor: '#a5d8ff', fillStyle: 'cross-hatch', strokeWidth: 2, strokeStyle: 'solid', roughness: 2, rounded: true, opacity: 80 }, noRandom),
      id: 'freeshape-1', seed: 119, width: 140, height: 100, angle: 0.3,
      points: [[0, 0], [60, -10], [140, 10], [120, 90], [70, 40], [10, 90]], form: 'straight', roundCorners: true,
      handPoints: [[0, 0], [30, -4], [60, -10], [100, 2], [140, 10], [131, 50], [120, 90], [95, 66], [70, 40], [40, 64], [10, 90], [4, 40]],
      fills: [{ id: 'fill-5', color: '#ffd43b', rings: [[[0.1, 0.2], [0.4, 0.2], [0.3, 0.8]]] }],
      ...SHAPE_LABELS,
    },
    freeshapeClear: {
      ...createElement('freeshape', 0, 312, { strokeColor: '#495057', strokeWidth: 1, strokeStyle: 'dashed', roughness: 0, rounded: false }, noRandom),
      id: 'freeshape-2', seed: 120, width: 120, height: 70, points: [[0, 0], [120, 0], [120, 70], [0, 70]], form: 'orthogonal',
      handPoints: [[0, 0], [120, 4], [116, 70], [4, 66]], fills: [],
      ...SHAPE_LABELS,
    },
    effect: {
      ...createEffect(520, 520, 'heart', { strokeColor: '#c2255c', backgroundColor: '#ffc9c9', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, rounded: false, opacity: 90 }, noRandom),
      id: 'effect-1', seed: 123, width: 64, height: 58, angle: -0.2,
    },
    table: {
      ...updateCells(
        createTable(700, 520, [['Destination', 'Next Hop', 'Interface'], ['192.168.1.0/24', 'Directly Connected', 'eth0'], ['0.0.0.0/0', '192.168.1.1\n(default route)', 'eth0']], true,
          { strokeColor: '#1e1e1e', backgroundColor: '#fff9db', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, rounded: true, opacity: 100 },
          (t, size) => t.length * size * 0.55, 'klee-one', noRandom),
        { r0: 0, c0: 0, r1: 0, c1: 2 }, { fill: '#a5d8ff' }, (t, size) => t.length * size * 0.55),
      id: 'table-1', seed: 124, labelSize: 16, labelFont: 'klee-one', headerColumn: true, headerTextColor: '#1864ab', rowMinHeights: [0, 0, 70],
    },
    mermaid: {
      ...createMermaidElement('flowchart LR\n  web[Web] --> db[(注文)]', { kind: 'flowchart', width: 300, height: 90 }, 560, 820, noRandom),
      id: 'mermaid-1', seed: 128, width: 450, height: 135, angle: 0.1, opacity: 90, kind: 'flowchart',
      look: { box: { strokeColor: '#1864ab', backgroundColor: '#d0ebff', fillStyle: 'pencil', strokeWidth: 2, fillDensity: 3, fillAngle: 45 }, frame: { strokeStyle: 'dashed' }, line: { strokeColor: '#495057' }, text: { strokeColor: '#1e1e1e' }, note: { backgroundColor: '#fff3bf' } }, labelSize: 20, labelFont: 'klee-one',
    },
    curve: {
      ...createElement('arrow', 40, 700, { strokeColor: '#e8590c', strokeWidth: 2, strokeStyle: 'solid', roughness: 1 }, noRandom),
      id: 'curve-1', seed: 125, width: 200, height: 60, points: [[0, 0], [90, -60], [200, 0]], endArrowhead: 'arrow',
      startArrowhead: null, arrowheadSize: 'medium', route: 'curve', corners: 'sharp', bend: 0.5, startBinding: null, endBinding: null,
      handles: [null, [-40, 0, 40, 0], [-30, -40, 0, 0]],
      ...LINE_LABEL,
    },
    freeshapeCurve: {
      ...createElement('freeshape', 320, 680, { strokeColor: '#1971c2', backgroundColor: '#d0ebff', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, rounded: false, opacity: 100 }, noRandom),
      id: 'freeshape-3', seed: 126, width: 200, height: 120, points: [[0, 0], [100, -20], [200, 0], [180, 90], [20, 90]], form: 'curve', roundCorners: false,
      handles: [[-10, 30, 20, -30], [-30, 0, 30, 0], [-20, -30, 10, 30], null, [30, 10, -20, -30]], fills: [],
      ...SHAPE_LABELS,
    },
    triangle: {
      ...createElement('rectangle', 560, 680, { strokeColor: '#e03131', backgroundColor: '#ffc9c9', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, rounded: false, opacity: 100 }, noRandom),
      id: 'triangle-1', seed: 127, width: 140, height: 120, fills: [],
      ...SHAPE_LABELS,
      shape: 'triangle', direction: 'down',
    },
  };
}

/** The sample file's text: every element of `fullElements()` with a fixed appState and one PNG. */
export function makeSample(): string {
  return serialize(Object.values(fullElements()), SAMPLE_APP_STATE, SAMPLE_FILES);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(SAMPLE_PATH, makeSample());
  console.log(`wrote ${SAMPLE_PATH}`);
}
