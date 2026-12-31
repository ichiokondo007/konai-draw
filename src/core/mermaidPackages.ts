// Mermaid's packages, read when they are first asked for (mermaidEngine.ts alone does). A file of its own so that the
// MCP server's build can leave it out of out/mcp.cjs (scripts/build.mjs: out/mermaid.cjs): reading that file is part
// of every start of the server, and most sessions draw no Mermaid text.
export const mermaidPackages = () => Promise.all([
  import('@mermaid-js/mermaid-base'),
  import('@mermaid-js/diagram-flowchart'), import('@mermaid-js/diagram-sequence'), import('@mermaid-js/diagram-er'),
  import('@mermaid-js/diagram-mindmap'), import('@mermaid-js/diagram-state'), import('@mermaid-js/diagram-class'),
]);
