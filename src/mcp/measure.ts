// Text width without a canvas, for the MCP server: the bundled fonts' own widths from a table, and an estimate
// for what the table does not hold (core/textWidth.ts). The app measures with its canvas; the table is that
// measure written down, so a text or a box made here is as wide in the app.
export { tableMeasure, estimateMeasure as approxMeasure } from '../core/textWidth.ts';
