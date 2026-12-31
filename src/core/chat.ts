// The chat in the app (docs/superpowers/specs/2026-12-22-chat-design.md): what is said to the person's own Claude
// Code and what it says back, as far as that is a matter of words — no DOM, no Node. Claude Code is started with
// --input-format stream-json and --output-format stream-json and speaks in lines of JSON; everything that knows
// the form of those lines is in this file (another agent would get a file of its own beside it).

/** What the page is told of a conversation. */
export type ChatEvent =
  /** The agent is up: the conversation's id (to go on with it after a stop) and the model. */
  | { kind: 'ready'; sessionId: string; model: string }
  /** More of the answer. */
  | { kind: 'text'; text: string }
  /** A tool begun: `line` says it in a few words. */
  | { kind: 'tool'; id: string; line: string }
  | { kind: 'toolDone'; id: string; failed: boolean }
  /** The agent may not do this without a yes: `question` asks, `detail` is what it would do. */
  | { kind: 'ask'; requestId: string; question: string; detail: string; input: unknown }
  /** One request is over: answered, stopped by the person, or failed (`text`: why). */
  | { kind: 'done'; outcome: 'ok' | 'stopped' | 'failed'; text: string }
  | { kind: 'state'; running: boolean };

/** What the main process adds to those: it could not go on (`text`), or it began a new conversation by itself. */
export type ChatNote = ChatEvent | { kind: 'error'; text: string } | { kind: 'restarted' };

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const list = (v: unknown): readonly unknown[] => (Array.isArray(v) ? v : []);

/** The built-in tools the agent has (the others are of no use here, and fewer make its first answer quicker). */
export const CHAT_TOOLS = ['Read', 'Glob', 'Grep', 'Bash', 'Edit', 'Write', 'WebSearch', 'WebFetch'] as const;
/** What it may do without asking: read the folder, and draw. */
export const CHAT_ALLOWED = ['Read', 'Glob', 'Grep', 'mcp__konai-draw'] as const;
export const MCP_NAME = 'konai-draw';

/**
 * Claude Code's arguments: lines of JSON both ways, permission asked over them, no settings of the person's (their
 * hooks, plugins and rules would make every chat another), no MCP server but konai-draw's. The MCP servers and
 * the added instructions are given as files, so that no argument needs quoting.
 */
export function claudeArgs(o: { mcpConfig: string; promptFile: string; resume: string | null; model: string | null }): string[] {
  return [
    '-p', '--output-format', 'stream-json', '--input-format', 'stream-json', '--verbose', '--include-partial-messages',
    '--permission-prompt-tool', 'stdio', '--strict-mcp-config', '--mcp-config', o.mcpConfig, '--setting-sources', '',
    '--tools', CHAT_TOOLS.join(','), '--allowedTools', CHAT_ALLOWED.join(','), '--append-system-prompt-file', o.promptFile,
    ...(o.model ? ['--model', o.model] : []),
    ...(o.resume ? ['--resume', o.resume] : []),
  ];
}

/** What the agent is told beside its own instructions: where it is, and which drawing the person looks at. */
export function systemPrompt(drawing: string): string {
  return [
    'You are answering in the chat panel of konai-draw, a desktop app for hand-drawn diagrams. The person has the drawing',
    `${JSON.stringify(drawing)} open beside this chat and sees every change you make to that file appear in it at once.`,
    '- What they ask for is about that drawing unless they name another file: change it with the konai-draw tools.',
    '- "this", "these", "the selected one" (これ, 選んだもの) mean what describe returns as selected.',
    '- They may be changing the drawing while you work: describe it again before a later change, and keep what they changed.',
    '- Answer in the language they write in, briefly: one to three lines on what you changed. No headings.',
    '- Call export only when they ask for a picture file.',
  ].join('\n');
}

/** A request of the person's, as a line for Claude Code. */
export const userLine = (text: string): string => JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } });
/** The answer to a question of permission: yes with what was asked for, or no. */
export const answerLine = (requestId: string, allow: boolean, input: unknown): string => JSON.stringify({
  type: 'control_response',
  response: { subtype: 'success', request_id: requestId, response: allow ? { behavior: 'allow', updatedInput: isRecord(input) ? input : {} } : { behavior: 'deny', message: 'The person said no in konai-draw.' } },
});
/** Stop what is being done. */
export const interruptLine = (id: string): string => JSON.stringify({ type: 'control_request', request_id: id, request: { subtype: 'interrupt' } });

/** The last part of a path, whichever way its separators go. */
const baseName = (file: string): string => file.split(/[\\/]/).filter(Boolean).pop() ?? file;
const short = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

const DRAW_LINES: Readonly<Record<string, string>> = {
  apply_ops: '図を編集しています', describe: '図を読んでいます', render: '図を確かめています', export: 'PNG に書き出しています',
  list_icons: 'アイコンを探しています', list_templates: 'テンプレートを見ています', undo: '変更を戻しています', guide: '描き方を調べています',
};

/** A tool's use said in a few words; null for one not worth a line. */
export function toolLine(name: string, input: unknown): string | null {
  const given = isRecord(input) ? input : {};
  const prefix = `mcp__${MCP_NAME}__`;
  if (name.startsWith(prefix)) return DRAW_LINES[name.slice(prefix.length)] ?? '図を扱っています';
  const file = baseName(str(given.file_path) || str(given.path));
  switch (name) {
    case 'ToolSearch': return null;
    case 'Read': return file ? `読んでいます：${short(file, 40)}` : 'ファイルを読んでいます';
    case 'Glob': return `ファイルを探しています：${short(oneLine(str(given.pattern)), 40)}`;
    case 'Grep': return `中身を探しています：${short(oneLine(str(given.pattern)), 40)}`;
    case 'Bash': return `コマンド：${short(oneLine(str(given.command)), 60)}`;
    case 'Edit': case 'Write': return file ? `書き換えています：${short(file, 40)}` : 'ファイルを書き換えています';
    case 'WebSearch': return `Web で調べています：${short(oneLine(str(given.query)), 40)}`;
    case 'WebFetch': return `ページを開いています：${short(oneLine(str(given.url)), 50)}`;
    default: return `${short(name, 40)} を使っています`;
  }
}

/** The question put to the person before a tool is used, and what the tool would do. */
export function askWords(tool: string, input: unknown): { question: string; detail: string } {
  const given = isRecord(input) ? input : {};
  switch (tool) {
    case 'Bash': return { question: 'このコマンドを実行してよいですか？', detail: short(str(given.command), 600) };
    case 'Edit': case 'Write': return { question: 'このファイルを書き換えてよいですか？', detail: short(str(given.file_path), 300) };
    case 'Read': case 'Glob': case 'Grep': return { question: 'フォルダの外を読んでよいですか？', detail: short(str(given.file_path) || str(given.path) || str(given.pattern), 300) };
    case 'WebSearch': return { question: 'Web で調べてよいですか？', detail: short(str(given.query), 300) };
    case 'WebFetch': return { question: 'このページを開いてよいですか？', detail: short(str(given.url), 300) };
    default: {
      let detail = '';
      try { detail = JSON.stringify(given); } catch { detail = ''; }
      return { question: `${short(tool, 60)} を使ってよいですか？`, detail: detail === '{}' ? '' : short(detail, 300) };
    }
  }
}

/**
 * A reader of Claude Code's lines (each already parsed): what it gives for a line is what the page is to be told.
 * It remembers which answers were told letter by letter (stream_event), so that the whole answer coming after
 * (assistant) is not told again; an answer that came whole is told whole.
 */
export function createReader(): (message: unknown) => ChatEvent[] {
  /** The answers whose text came through stream_event. */
  const streamed = new Set<string>();
  /** The answer the stream is in. */
  let current = '';
  /** The tools told of (ToolSearch and the like are not). */
  const tools = new Set<string>();

  return (message) => {
    if (!isRecord(message)) return [];
    switch (message.type) {
      case 'system':
        if (message.subtype === 'init') return [{ kind: 'ready', sessionId: str(message.session_id), model: str(message.model) }];
        if (message.subtype === 'session_state_changed') return [{ kind: 'state', running: message.state === 'running' }];
        return [];
      case 'stream_event': {
        const event = isRecord(message.event) ? message.event : {};
        if (event.type === 'message_start') current = isRecord(event.message) ? str(event.message.id) : '';
        const delta = isRecord(event.delta) ? event.delta : {};
        if (event.type !== 'content_block_delta' || delta.type !== 'text_delta' || !str(delta.text)) return [];
        if (current) streamed.add(current);
        return [{ kind: 'text', text: str(delta.text) }];
      }
      case 'assistant': {
        const said = isRecord(message.message) ? message.message : {};
        const out: ChatEvent[] = [];
        for (const block of list(said.content)) {
          if (!isRecord(block)) continue;
          if (block.type === 'text' && str(block.text) && !streamed.has(str(said.id))) out.push({ kind: 'text', text: str(block.text) });
          if (block.type === 'tool_use' && str(block.id) && !tools.has(str(block.id))) {
            const line = toolLine(str(block.name), block.input);
            if (line === null) continue;
            tools.add(str(block.id));
            out.push({ kind: 'tool', id: str(block.id), line });
          }
        }
        return out;
      }
      case 'user': {
        const said = isRecord(message.message) ? message.message : {};
        const out: ChatEvent[] = [];
        for (const block of list(said.content)) {
          if (isRecord(block) && block.type === 'tool_result' && tools.has(str(block.tool_use_id))) out.push({ kind: 'toolDone', id: str(block.tool_use_id), failed: block.is_error === true });
        }
        return out;
      }
      case 'control_request': {
        const request = isRecord(message.request) ? message.request : {};
        if (request.subtype !== 'can_use_tool' || !str(message.request_id)) return [];
        return [{ kind: 'ask', requestId: str(message.request_id), ...askWords(str(request.tool_name), request.input), input: request.input }];
      }
      case 'result': {
        if (str(message.terminal_reason).startsWith('aborted')) return [{ kind: 'done', outcome: 'stopped', text: '' }];
        if (message.is_error === true) {
          const errors = list(message.errors).filter((e): e is string => typeof e === 'string');
          return [{ kind: 'done', outcome: 'failed', text: str(message.result) || errors.join(' ') || str(message.subtype) }];
        }
        return [{ kind: 'done', outcome: 'ok', text: '' }];
      }
      default:
        return [];
    }
  };
}

/** A piece of an answer's line: plain, `code`, or **bold**. */
export interface ChatSpan { text: string; code?: boolean; bold?: boolean }
/** A part of an answer: a paragraph, an item of a list, or a block of code (one span, as written). */
export interface ChatBlock { type: 'p' | 'li' | 'code'; spans: ChatSpan[] }

function spansOf(line: string): ChatSpan[] {
  const out: ChatSpan[] = [];
  const re = /`([^`\n]+)`|\*\*([^*\n]+)\*\*/g;
  let at = 0;
  for (let m = re.exec(line); m; m = re.exec(line)) {
    if (m.index > at) out.push({ text: line.slice(at, m.index) });
    out.push(m[1] !== undefined ? { text: m[1], code: true } : { text: m[2], bold: true });
    at = m.index + m[0].length;
  }
  if (at < line.length) out.push({ text: line.slice(at) });
  return out;
}

/**
 * An answer's text in parts, for the page to show: paragraphs (a heading is a bold one), list items, fenced code.
 * Only what answers here use; anything else stays as it is written. A fence not yet closed (the answer is still
 * coming) is code to its end.
 */
export function chatBlocks(text: string): ChatBlock[] {
  const out: ChatBlock[] = [];
  let para: string[] = [];
  let code: string[] | null = null;
  const endPara = (): void => {
    if (para.length) out.push({ type: 'p', spans: spansOf(para.join('\n')) });
    para = [];
  };
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (code) {
      if (/^\s*```/.test(line)) { out.push({ type: 'code', spans: [{ text: code.join('\n') }] }); code = null; } else code.push(line);
      continue;
    }
    if (/^\s*```/.test(line)) { endPara(); code = []; continue; }
    const item = /^\s*(?:[-*・]|\d+[.)])\s+(.*)$/.exec(line);
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (item) { endPara(); out.push({ type: 'li', spans: spansOf(item[1]) }); } else if (heading) { endPara(); out.push({ type: 'p', spans: [{ text: heading[1].replace(/\*\*/g, ''), bold: true }] }); } else if (!line.trim()) endPara(); else para.push(line);
  }
  if (code) out.push({ type: 'code', spans: [{ text: code.join('\n') }] });
  endPara();
  return out;
}

/** The chat's part of the preferences: whether its drawer is open. */
export function readChatPrefs(prefs: Record<string, unknown>): { chatOpen: boolean } {
  return { chatOpen: Object.hasOwn(prefs, 'chatOpen') && prefs.chatOpen === true };
}

/** A failure that means the person is not signed in to Claude Code. */
export const needsLogin = (text: string): boolean => /\/login|not logged in|invalid api key|authentication/i.test(text);
