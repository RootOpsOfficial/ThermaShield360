import React from 'react';

interface MarkdownMessageProps {
  content: string;
}

const SAFE_HREF_RE = /^(https?:\/\/|tel:)/i;

/**
 * Renders inline markdown (**bold**, *italic*, `code`, [label](url)) as safe React nodes.
 * Zero dangerouslySetInnerHTML — untrusted LLM output can never inject HTML/scripts.
 */
function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Matches: [text](url) | **bold** | __bold__ | `code` | *italic* | _italic_
  const tokenRe =
    /(\[([^\]]+)\]\(([^)\s]+)\))|(\*\*([^*]+)\*\*)|(__([^_]+)__)|(`([^`]+)`)|(\*([^*\n]+)\*)|(\b_([^_\n]+)_\b)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const k = `${keyPrefix}-${idx++}`;

    if (match[1]) {
      const label = match[2];
      const href = match[3];
      if (SAFE_HREF_RE.test(href)) {
        const isTel = /^tel:/i.test(href);
        nodes.push(
          <a
            key={k}
            href={href}
            {...(isTel ? {} : { target: '_blank', rel: 'noopener noreferrer' })}
            className="underline decoration-orange-400 underline-offset-2 text-orange-800 hover:text-orange-950 font-semibold break-all"
          >
            {label}
          </a>
        );
      } else {
        nodes.push(label);
      }
    } else if (match[4]) {
      nodes.push(
        <strong key={k} className="font-bold text-slate-900">
          {renderInline(match[5], `${k}b`)}
        </strong>
      );
    } else if (match[6]) {
      nodes.push(
        <strong key={k} className="font-bold text-slate-900">
          {renderInline(match[7], `${k}b`)}
        </strong>
      );
    } else if (match[8]) {
      nodes.push(
        <code
          key={k}
          className="px-1 py-0.5 rounded bg-slate-200/75 text-slate-900 font-mono text-[11px] font-semibold"
        >
          {match[9]}
        </code>
      );
    } else if (match[10]) {
      nodes.push(
        <em key={k} className="italic text-slate-700">
          {renderInline(match[11], `${k}i`)}
        </em>
      );
    } else if (match[12]) {
      nodes.push(
        <em key={k} className="italic text-slate-700">
          {renderInline(match[13], `${k}i`)}
        </em>
      );
    }

    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

type Block =
  | { type: 'heading'; level: number; text: string }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; items: string[] }
  | { type: 'quote'; lines: string[] }
  | { type: 'hr' }
  | { type: 'p'; lines: string[] };

function parseBlocks(raw: string): Block[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    if (/^---+$/.test(trimmed) || /^\*\*\*+$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    const headingMatch = /^(#{1,4})\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      blocks.push({ type: 'heading', level: headingMatch[1].length, text: headingMatch[2].trim() });
      i++;
      continue;
    }

    if (/^>\s?/.test(trimmed)) {
      const qLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        qLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({ type: 'quote', lines: qLines });
      continue;
    }

    if (/^(?:[-*•])\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const t = lines[i].trim();
        if (/^(?:[-*•])\s+/.test(t)) {
          items.push(t.replace(/^(?:[-*•])\s+/, ''));
          i++;
        } else if (items.length > 0 && t && !/^(?:\d+[.)]\s+|#{1,4}\s+|>\s?|---+$)/.test(t)) {
          // Continuation line belonging to the previous bullet item
          items[items.length - 1] += ` ${t}`;
          i++;
        } else {
          break;
        }
      }
      blocks.push({ type: 'ul', items });
      continue;
    }

    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const t = lines[i].trim();
        if (/^\d+[.)]\s+/.test(t)) {
          items.push(t.replace(/^\d+[.)]\s+/, ''));
          i++;
        } else if (items.length > 0 && t && !/^(?:[-*•]\s+|#{1,4}\s+|>\s?|---+$)/.test(t)) {
          items[items.length - 1] += ` ${t}`;
          i++;
        } else {
          break;
        }
      }
      blocks.push({ type: 'ol', items });
      continue;
    }

    const pLines: string[] = [];
    while (i < lines.length) {
      const t = lines[i].trim();
      if (
        !t ||
        /^(?:[-*•]\s+|\d+[.)]\s+|#{1,4}\s+|>\s?|---+$|\*\*\*+$)/.test(t)
      ) {
        break;
      }
      pLines.push(t);
      i++;
    }
    if (pLines.length > 0) {
      blocks.push({ type: 'p', lines: pLines });
    }
  }

  return blocks;
}

export const MarkdownMessage: React.FC<MarkdownMessageProps> = ({ content }) => {
  const blocks = parseBlocks(content || '');

  return (
    <div className="space-y-1.5 break-words min-w-0">
      {blocks.map((block, bIdx) => {
        const bk = `b-${bIdx}`;
        switch (block.type) {
          case 'heading':
            return (
              <div
                key={bk}
                className={
                  block.level <= 2
                    ? 'font-extrabold text-[13px] text-slate-900 pt-1 tracking-tight border-b border-slate-200/70 pb-0.5'
                    : 'font-bold text-xs text-slate-900 pt-0.5'
                }
              >
                {renderInline(block.text, bk)}
              </div>
            );
          case 'hr':
            return <hr key={bk} className="border-slate-200/80 my-1.5" />;
          case 'quote':
            return (
              <blockquote
                key={bk}
                className="border-l-2 border-orange-400 bg-orange-50/70 px-2.5 py-1.5 rounded-r-lg text-slate-700 text-[11px] space-y-0.5"
              >
                {block.lines.map((ln, lIdx) => (
                  <p key={`${bk}-q-${lIdx}`}>{renderInline(ln, `${bk}-q-${lIdx}`)}</p>
                ))}
              </blockquote>
            );
          case 'ul':
            return (
              <ul key={bk} className="space-y-1 pl-0.5">
                {block.items.map((item, iIdx) => (
                  <li key={`${bk}-li-${iIdx}`} className="flex items-start gap-2 leading-relaxed">
                    <span className="mt-[7px] w-1.5 h-1.5 rounded-full bg-orange-500 shrink-0" />
                    <span className="min-w-0 flex-1">{renderInline(item, `${bk}-li-${iIdx}`)}</span>
                  </li>
                ))}
              </ul>
            );
          case 'ol':
            return (
              <ol key={bk} className="space-y-1 pl-0.5">
                {block.items.map((item, iIdx) => (
                  <li key={`${bk}-oli-${iIdx}`} className="flex items-start gap-1.5 leading-relaxed">
                    <span className="text-[11px] font-extrabold text-orange-700 min-w-[16px] shrink-0">
                      {iIdx + 1}.
                    </span>
                    <span className="min-w-0 flex-1">{renderInline(item, `${bk}-oli-${iIdx}`)}</span>
                  </li>
                ))}
              </ol>
            );
          case 'p':
          default:
            return (
              <p key={bk} className="leading-relaxed">
                {block.lines.map((ln, lIdx) => (
                  <React.Fragment key={`${bk}-p-${lIdx}`}>
                    {lIdx > 0 && <br />}
                    {renderInline(ln, `${bk}-p-${lIdx}`)}
                  </React.Fragment>
                ))}
              </p>
            );
        }
      })}
    </div>
  );
};
