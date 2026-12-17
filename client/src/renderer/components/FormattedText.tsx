import React, { useState } from "react";
import { useTheme } from "../services/theme";
import { EmojiText } from "./Emoji";

// Parse markdown-like syntax into React nodes
// Supports: **bold**, *italic*, ~~strike~~, __underline__, ||spoiler||
type Node = { type: "text" | "bold" | "bolditalic" | "italic" | "strike" | "underline" | "spoiler"; content: string | Node[] };

function parse(text: string): Node[] {
  const nodes: Node[] = [];
  if (typeof text !== "string") return nodes;
  let i = 0;
  let current = "";

  const flush = () => {
    if (current) {
      nodes.push({ type: "text", content: current });
      current = "";
    }
  };

  while (i < text.length) {
    // Try each marker (longest first)
    const tryMarker = (marker: string, type: Node["type"]) => {
      if (text.startsWith(marker, i)) {
        const end = text.indexOf(marker, i + marker.length);
        if (end > i + marker.length) {
          flush();
          const inner = text.slice(i + marker.length, end);
          nodes.push({ type, content: parse(inner) });
          i = end + marker.length;
          return true;
        }
      }
      return false;
    };

    if (
      tryMarker("***", "bolditalic") ||
      tryMarker("**", "bold") ||
      tryMarker("__", "underline") ||
      tryMarker("~~", "strike") ||
      tryMarker("||", "spoiler") ||
      tryMarker("*", "italic")
    ) {
      continue;
    }

    current += text[i];
    i++;
  }
  flush();
  return nodes;
}

// URLs (http(s)://…), stopped at whitespace. Trailing punctuation trimmed after match.
const URL_RE = /(https?:\/\/[^\s<>]+)/gi;

// Упоминания `@ник` (имена участников чата + «все») — акцентом. Передаются
// из переписки списком, по нему строится регэксп (ники могут быть с
// пробелами, длинные раньше коротких — см. app/mentions.py на сервере).
function mentionRe(names: string[] | undefined): RegExp | null {
  if (!names || names.length === 0) return null;
  const esc = [...names, "все", "всем", "all", "everyone", "here"].filter(Boolean).sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`(^|[^\\w@])(@(?:${esc.join("|")}))(?![\\w])`, "giu");
}

function renderPlain(text: string, keyBase: string, mentions: string[] | undefined): React.ReactNode[] {
  const re = mentionRe(mentions);
  if (!re) return [<EmojiText key={`${keyBase}-t`} text={text} />];
  const out: React.ReactNode[] = [];
  let last = 0; let n = 0; let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const start = m.index + m[1].length;
    if (start > last) out.push(<EmojiText key={`${keyBase}-p${n++}`} text={text.slice(last, start)} />);
    out.push(<span key={`${keyBase}-m${n++}`} className="mention">{m[2]}</span>);
    last = start + m[2].length;
  }
  if (last < text.length) out.push(<EmojiText key={`${keyBase}-p${n++}`} text={text.slice(last)} />);
  return out;
}

function renderText(text: string, keyBase: string, mentions?: string[]): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  if (typeof text !== "string") return out;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  URL_RE.lastIndex = 0;
  let counter = 0;
  while ((match = URL_RE.exec(text)) !== null) {
    let url = match[0];
    // Trim common trailing punctuation that isn't part of the URL
    const trailing = url.match(/[.,!?;:)\]}]+$/);
    if (trailing) url = url.slice(0, url.length - trailing[0].length);
    if (match.index > lastIdx) {
      out.push(...renderPlain(text.slice(lastIdx, match.index), `${keyBase}-t${counter++}`, mentions));
    }
    out.push(
      <a
        key={`${keyBase}-l${counter++}`}
        href={url}
        target="_blank"
        rel="noreferrer"
        onClick={(e) => e.stopPropagation()}
        style={{ color: "var(--text-link)", textDecoration: "underline" }}
      >{url}</a>
    );
    lastIdx = match.index + url.length;
  }
  if (lastIdx < text.length) {
    // Эмодзи в тексте — шрифтом Twemoji (стиль «Б», см. Emoji.tsx)
    out.push(...renderPlain(text.slice(lastIdx), `${keyBase}-t${counter++}`, mentions));
  }
  return out;
}

function renderNodes(nodes: Node[], key = 0, noBold = false, staticSpoiler = false, mentions?: string[]): React.ReactNode[] {
  return nodes.map((node, idx) => {
    const k = `${key}-${idx}`;
    if (node.type === "text") return <React.Fragment key={k}>{renderText(node.content as string, k, mentions)}</React.Fragment>;
    const inner = renderNodes(node.content as Node[], idx, noBold, staticSpoiler, mentions);
    if (node.type === "bolditalic") return noBold ? <em key={k}>{inner}</em> : <strong key={k}><em>{inner}</em></strong>;
    if (node.type === "bold") return noBold ? <React.Fragment key={k}>{inner}</React.Fragment> : <strong key={k}>{inner}</strong>;
    if (node.type === "italic") return <em key={k}>{inner}</em>;
    if (node.type === "strike") return <s key={k}>{inner}</s>;
    if (node.type === "underline") return <u key={k}>{inner}</u>;
    if (node.type === "spoiler") return <Spoiler key={k} staticMode={staticSpoiler}>{inner}</Spoiler>;
    return null;
  });
}

function Spoiler({ children, staticMode = false }: { children: React.ReactNode; staticMode?: boolean }) {
  const theme = useTheme();
  const isNeo = theme === "neo";
  const [revealed, setRevealed] = useState(false);

  if (staticMode) {
    return (
      <span style={{
        background: isNeo ? "#000" : "#1a1b1e",
        color: "transparent",
        borderRadius: isNeo ? 0 : 3,
        border: isNeo ? "1px solid var(--accent)" : undefined,
        padding: "0 3px",
        userSelect: "none" as const,
      }}>
        {children}
      </span>
    );
  }

  return (
    <span
      onClick={(e) => { e.stopPropagation(); setRevealed(!revealed); }}
      style={{
        background: revealed
          ? (isNeo ? "rgba(198,255,61,0.15)" : "rgba(255,255,255,0.1)")
          : (isNeo ? "#000" : "#1a1b1e"),
        color: revealed ? "inherit" : "transparent",
        borderRadius: isNeo ? 0 : 3,
        border: isNeo && !revealed ? "1px solid var(--accent)" : undefined,
        padding: "0 3px",
        cursor: "pointer",
        transition: "all 0.2s",
        userSelect: revealed ? "text" : "none",
      }}
    >
      {children}
    </span>
  );
}

export default function FormattedText({
  text,
  noBold = false,
  staticSpoiler = false,
  mentionNames,
}: {
  text: string;
  noBold?: boolean;
  staticSpoiler?: boolean;
  mentionNames?: string[];
}) {
  const nodes = parse(text);
  return <>{renderNodes(nodes, 0, noBold, staticSpoiler, mentionNames)}</>;
}
