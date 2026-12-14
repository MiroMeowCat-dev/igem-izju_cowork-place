type Mark = { type: string };
type Node = { type: string; attrs?: Record<string, unknown>; text?: string; marks?: Mark[]; content?: Node[] };

function inline(text: string): Node[] {
  const result: Node[] = [];
  const pattern = /(\*\*([^*]+)\*\*|__([^_]+)__|\*([^*]+)\*|_([^_]+)_)/g;
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    const offset = match.index ?? 0;
    if (offset > cursor) result.push({ type: "text", text: text.slice(cursor, offset) });
    result.push({ type: "text", text: match[2] ?? match[3] ?? match[4] ?? match[5], marks: [{ type: match[2] || match[3] ? "bold" : "italic" }] });
    cursor = offset + match[0].length;
  }
  if (cursor < text.length) result.push({ type: "text", text: text.slice(cursor) });
  return result;
}

export function markdownToTiptap(markdown: string): Node {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const content: Node[] = [];
  for (let index = 0; index < lines.length;) {
    const line = lines[index];
    if (!line.trim()) { index++; continue; }
    const fence = line.match(/^\s*```/);
    if (fence) {
      const code: string[] = [];
      index++;
      while (index < lines.length && !/^\s*```/.test(lines[index])) code.push(lines[index++]);
      if (index < lines.length) index++;
      content.push({ type: "codeBlock", content: [{ type: "text", text: code.join("\n") }] });
      continue;
    }
    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) { content.push({ type: "heading", attrs: { level: heading[1].length }, content: inline(heading[2]) }); index++; continue; }
    const quote = line.match(/^>\s?(.*)$/);
    if (quote) {
      const paragraphs: Node[] = [];
      while (index < lines.length && /^>/.test(lines[index])) paragraphs.push({ type: "paragraph", content: inline(lines[index++].replace(/^>\s?/, "")) });
      content.push({ type: "blockquote", content: paragraphs });
      continue;
    }
    const bullet = line.match(/^\s*[-*+]\s+(.+)$/);
    const ordered = line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (bullet || ordered) {
      const listType = bullet ? "bulletList" : "orderedList";
      const items: Node[] = [];
      const itemPattern = bullet ? /^\s*[-*+]\s+(.+)$/ : /^\s*\d+[.)]\s+(.+)$/;
      while (index < lines.length) {
        const match = lines[index].match(itemPattern);
        if (!match) break;
        items.push({ type: "listItem", content: [{ type: "paragraph", content: inline(match[1]) }] });
        index++;
      }
      content.push({ type: listType, content: items });
      continue;
    }
    const paragraph: string[] = [];
    while (index < lines.length && lines[index].trim() && !/^(#{1,3}\s|>\s?|\s*```|\s*[-*+]\s|\s*\d+[.)]\s)/.test(lines[index])) paragraph.push(lines[index++]);
    if (paragraph.length) content.push({ type: "paragraph", content: inline(paragraph.join(" ")) });
    else index++;
  }
  return { type: "doc", content };
}

function nodeText(node: Node): string {
  if (node.type === "text") {
    const text = node.text ?? "";
    return (node.marks ?? []).reduce((value, mark) => mark.type === "bold" ? `**${value}**` : mark.type === "italic" ? `*${value}*` : value, text);
  }
  return (node.content ?? []).map(nodeText).join("");
}

function block(node: Node): string {
  const children = node.content ?? [];
  switch (node.type) {
    case "heading": return `${"#".repeat(Math.max(1, Math.min(3, Number(node.attrs?.level) || 1)))} ${nodeText(node)}`;
    case "paragraph": return nodeText(node);
    case "codeBlock": return `\`\`\`\n${nodeText(node)}\n\`\`\``;
    case "blockquote": return children.map(block).join("\n").split("\n").map((line) => `> ${line}`).join("\n");
    case "bulletList": return children.map((item) => `- ${block(item).replace(/\n/g, "\n  ")}`).join("\n");
    case "orderedList": return children.map((item, index) => `${index + 1}. ${block(item).replace(/\n/g, "\n   ")}`).join("\n");
    case "listItem": return children.map(block).join("\n");
    default: return children.map(block).join("\n\n");
  }
}

export function tiptapToMarkdown(content: unknown): string {
  if (typeof content === "string") return content.trim().startsWith("<") ? htmlToMarkdown(content) : content;
  if (!content || typeof content !== "object") return "";
  return block(content as Node).trim();
}

export function htmlToMarkdown(html: string): string {
  if (typeof DOMParser === "undefined") return html.replace(/<[^>]+>/g, "");
  const root = new DOMParser().parseFromString(html, "text/html").body;
  const convert = (element: ChildNode): string => {
    if (element.nodeType === 3) return element.textContent ?? "";
    if (!(element instanceof HTMLElement)) return "";
    const body = Array.from(element.childNodes).map(convert).join("");
    if (/^H[1-3]$/.test(element.tagName)) return `${"#".repeat(Number(element.tagName[1]))} ${body}\n\n`;
    if (element.tagName === "STRONG" || element.tagName === "B") return `**${body}**`;
    if (element.tagName === "EM" || element.tagName === "I") return `*${body}*`;
    if (element.tagName === "P") return `${body}\n\n`;
    if (element.tagName === "BR") return "\n";
    if (element.tagName === "PRE") return `\`\`\`\n${element.textContent ?? ""}\n\`\`\`\n\n`;
    if (element.tagName === "BLOCKQUOTE") return body.trim().split("\n").map((line) => `> ${line}`).join("\n") + "\n\n";
    if (element.tagName === "UL" || element.tagName === "OL") return Array.from(element.children).map((item, index) => `${element.tagName === "OL" ? `${index + 1}.` : "-"} ${Array.from(item.childNodes).map(convert).join("").trim()}`).join("\n") + "\n\n";
    if (element.tagName === "IMG") return `![${element.getAttribute("alt") ?? ""}](${element.getAttribute("src") ?? ""})`;
    return body;
  };
  return Array.from(root.childNodes).map(convert).join("").trim();
}
