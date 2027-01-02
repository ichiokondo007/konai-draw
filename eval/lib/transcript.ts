// The steps an LLM took in one headless session, read from its record (the CLI's stream-json: one JSON object a
// line): how often it applied operations and was refused, which operations, how often it looked, and what the
// session cost. Lines that are no JSON are skipped; a record that stops early is counted as far as it goes.

export interface Steps {
  /** The session ended by itself, without an error. */
  finished: boolean;
  /** How it ended, as the CLI says it (`success`, `error_max_budget_usd`, …); null when the record has no end. */
  stop: string | null;
  model: string | null;
  cli: string | null;
  applyOps: number;
  /** apply_ops calls that were refused (nothing changed). */
  refused: number;
  /** Operations written in all apply_ops calls, and how many of each. */
  ops: number;
  opKinds: Record<string, number>;
  /** Warnings the answers to apply_ops carried, all calls together. */
  warningsSeen: number;
  render: number;
  /** Of the renders, those with id tags. */
  renderIds: number;
  describe: number;
  undo: number;
  listIcons: number;
  /** list_templates calls. */
  listTemplates: number;
  /** guide calls, and what each asked for ('': all of it). Not in older results. */
  guide?: number;
  guideTopics?: string[];
  /** Live sync: how often the server told the agent what the person has selected, and what the person changed (in a describe's answer, a change's note, or a change held back). */
  selectedSaid: number;
  userChangesSaid: number;
  /** export calls, and those of them that were refused. */
  exports: number;
  exportsRefused: number;
  otherTools: number;
  turns: number | null;
  seconds: number | null;
  costUsd: number | null;
  tokens: { input: number; output: number; cacheRead: number; cacheWrite: number } | null;
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const parseLine = (line: string): Json | null => {
  try {
    const v: unknown = JSON.parse(line);
    return isObject(v) ? v : null;
  } catch {
    return null;
  }
};
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
/** The content blocks of a message line. */
const blocks = (msg: Json): Json[] => {
  const message = msg.message;
  const content = isObject(message) ? message.content : undefined;
  return Array.isArray(content) ? content.filter(isObject) : [];
};

export function stepsOf(lines: readonly string[]): Steps {
  const out: Steps = {
    finished: false, stop: null, model: null, cli: null, applyOps: 0, refused: 0, ops: 0, opKinds: {}, warningsSeen: 0,
    render: 0, renderIds: 0, describe: 0, undo: 0, listIcons: 0, listTemplates: 0, guide: 0, guideTopics: [], selectedSaid: 0, userChangesSaid: 0, exports: 0, exportsRefused: 0, otherTools: 0, turns: null, seconds: null, costUsd: null, tokens: null,
  };
  /** Which tool each call was, to read its answer by. */
  const calls = new Map<string, string>();
  for (const line of lines) {
    const msg = parseLine(line);
    if (!msg) continue;
    if (msg.type === 'system' && msg.subtype === 'init') {
      out.model = str(msg.model);
      out.cli = str(msg.claude_code_version);
    } else if (msg.type === 'assistant') {
      for (const block of blocks(msg)) {
        if (block.type !== 'tool_use') continue;
        const tool = (str(block.name) ?? '').replace(/^mcp__[^_]+(?:-[^_]+)*__/, '');
        const input = isObject(block.input) ? block.input : {};
        if (typeof block.id === 'string') calls.set(block.id, tool);
        if (tool === 'apply_ops') {
          out.applyOps += 1;
          for (const op of Array.isArray(input.ops) ? input.ops : []) {
            const kind = isObject(op) && typeof op.op === 'string' ? (op.op === 'mermaid' && op.release === true ? 'mermaid release' : op.op) : '?';
            out.ops += 1;
            out.opKinds[kind] = (out.opKinds[kind] ?? 0) + 1;
          }
        } else if (tool === 'render') {
          out.render += 1;
          if (input.showIds === true) out.renderIds += 1;
        } else if (tool === 'describe') out.describe += 1;
        else if (tool === 'undo') out.undo += 1;
        else if (tool === 'list_icons') out.listIcons += 1;
        else if (tool === 'list_templates') out.listTemplates += 1;
        else if (tool === 'export') out.exports += 1;
        else if (tool === 'guide') {
          out.guide = (out.guide ?? 0) + 1;
          out.guideTopics?.push(str(input.topic) ?? '');
        }
        else out.otherTools += 1;
      }
    } else if (msg.type === 'user') {
      for (const block of blocks(msg)) {
        if (block.type === 'tool_result' && typeof block.tool_use_id === 'string' && calls.get(block.tool_use_id) === 'export' && block.is_error === true) out.exportsRefused += 1;
        if (block.type === 'tool_result') {
          const said = Array.isArray(block.content) ? block.content.filter(isObject).map((p) => str(p.text) ?? '').join('') : typeof block.content === 'string' ? block.content : '';
          if (/"selected":\[/.test(said)) out.selectedSaid += 1;
          if (/"userChanges":\{|the user changed the drawing since your last change/.test(said)) out.userChangesSaid += 1;
        }
        if (block.type !== 'tool_result' || typeof block.tool_use_id !== 'string' || calls.get(block.tool_use_id) !== 'apply_ops') continue;
        if (block.is_error === true) {
          out.refused += 1;
          continue;
        }
        const parts = Array.isArray(block.content) ? block.content.filter(isObject) : [];
        const answer = parseLine(parts.map((p) => str(p.text) ?? '').join(''));
        if (answer && Array.isArray(answer.warnings)) out.warningsSeen += answer.warnings.length;
      }
    } else if (msg.type === 'result') {
      out.stop = str(msg.subtype);
      out.finished = msg.subtype === 'success' && msg.is_error !== true;
      out.turns = num(msg.num_turns);
      const ms = num(msg.duration_ms);
      out.seconds = ms === null ? null : Math.round(ms / 100) / 10;
      out.costUsd = num(msg.total_cost_usd);
      const usage = isObject(msg.usage) ? msg.usage : null;
      if (usage) out.tokens = { input: num(usage.input_tokens) ?? 0, output: num(usage.output_tokens) ?? 0, cacheRead: num(usage.cache_read_input_tokens) ?? 0, cacheWrite: num(usage.cache_creation_input_tokens) ?? 0 };
    }
  }
  return out;
}

/** One call of the export tool in a record: what was asked for, and what the tool answered. */
export interface ExportCall {
  file: string;
  /** Where the picture was asked to go (in the working folder). */
  to: string;
  only: string[] | null;
  /** `embed` as it was given; null when it was left out. */
  embed: boolean | null;
  /** Why it was refused; null when the picture was written. */
  refused: string | null;
  /** The answer of a picture written: where (in the working folder), its size, and whether it carries its drawing (null: not said). */
  path: string | null; width: number | null; height: number | null; bytes: number | null; carries: boolean | null;
  /** The drawing file was changed after this call: it no longer says what the picture shows. */
  changedAfter: boolean;
}

/** A file as a call names it: beside the working folder's root, without "./". */
const drawingName = (file: string): string => file.replace(/\\/g, '/').replace(/^.*\/work\//, '').replace(/^(\.\/)+/, '');

/** Every export call of a record with its answer, in order. A call without an answer (the session was cut) is left out. */
export function exportsOf(lines: readonly string[]): ExportCall[] {
  const calls = new Map<string, { tool: string; input: Json }>();
  const out: ExportCall[] = [];
  for (const line of lines) {
    const msg = parseLine(line);
    if (!msg || (msg.type !== 'assistant' && msg.type !== 'user')) continue;
    for (const block of blocks(msg)) {
      if (block.type === 'tool_use' && typeof block.id === 'string') {
        calls.set(block.id, { tool: (str(block.name) ?? '').replace(/^mcp__[^_]+(?:-[^_]+)*__/, ''), input: isObject(block.input) ? block.input : {} });
        continue;
      }
      const call = block.type === 'tool_result' && typeof block.tool_use_id === 'string' ? calls.get(block.tool_use_id) : undefined;
      if (!call) continue;
      const file = drawingName(str(call.input.file) ?? str(call.input.file_path) ?? '');
      const said = Array.isArray(block.content) ? block.content.filter(isObject).map((p) => str(p.text) ?? '').join('') : str(block.content) ?? '';
      if (call.tool === 'export') {
        const answer = block.is_error === true ? null : parseLine(said);
        out.push({
          file, to: drawingName(str(call.input.path) ?? ''), only: Array.isArray(call.input.only) ? call.input.only.map(String) : null, embed: typeof call.input.embed === 'boolean' ? call.input.embed : null,
          refused: answer ? null : said || 'no answer that can be read',
          path: str(answer?.path), width: num(answer?.width), height: num(answer?.height), bytes: num(answer?.bytes), carries: typeof answer?.carriesDrawing === 'boolean' ? answer.carriesDrawing : null,
          changedAfter: false,
        });
      } else if (['apply_ops', 'undo', 'Write', 'Edit'].includes(call.tool) && block.is_error !== true) for (const e of out) if (e.file === file) e.changedAfter = true;
    }
  }
  return out;
}

/** What the session said to the person at its end; '' when the record has no end. */
export function lastWords(lines: readonly string[]): string {
  return lines.map(parseLine).filter((m) => m?.type === 'result').map((m) => str(m?.result) ?? '').pop() ?? '';
}

/** A line of a record with the data of its pictures left out (they are big, and the drawing can be rendered again). */
export function withoutPictures(line: string): string {
  if (!line.includes('"base64"') && !line.includes('"image"')) return line;
  const msg = parseLine(line);
  if (!msg) return line;
  let changed = false;
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (!isObject(v)) return v;
    const out: Json = {};
    for (const [k, value] of Object.entries(v)) {
      if (k === 'data' && typeof value === 'string' && value.length > 200) {
        out[k] = `(${value.length} characters left out)`;
        changed = true;
      } else out[k] = walk(value);
    }
    return out;
  };
  const kept = walk(msg);
  return changed ? JSON.stringify(kept) : line;
}
