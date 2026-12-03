"use client";

import React, { useMemo, useState } from 'react';
import { Check, Copy, Info, Zap } from 'lucide-react';
import { NON_STUDY_REFUSAL_MESSAGE } from '@/lib/aiHelpers';

interface StructuredAIResponseProps {
  content: string;
  compact?: boolean;
  showCopyButton?: boolean;
  className?: string;
}

type Block =
  | { type: 'heading'; level: number; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'code'; language: string; code: string }
  | { type: 'blockquote'; lines: string[] }
  | { type: 'list'; ordered: boolean; items: { text: string; indent: number }[] }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'hr' };

const CACHE_STAMP_REGEX = /\n*\*\((⚡[^)]+)\)\*\s*$/;

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
  const cells = trimmed
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|');
  return cells.length > 0 && cells.every((c) => /^\s*:?-{2,}:?\s*$/.test(c));
}

function splitTableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function parseMarkdownBlocks(raw: string): Block[] {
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

    // Fenced code block
    const fenceMatch = trimmed.match(/^```([\w.+-]*)\s*$/);
    if (fenceMatch) {
      const language = fenceMatch[1] || 'code';
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push({ type: 'code', language, code: codeLines.join('\n') });
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    // Heading
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length,
        text: headingMatch[2].trim(),
      });
      i++;
      continue;
    }

    // Table (header + separator row)
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1])) {
      const headers = splitTableCells(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        rows.push(splitTableCells(lines[i]));
        i++;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({ type: 'blockquote', lines: quoteLines });
      continue;
    }

    // Unordered or Ordered List
    const ulMatch = line.match(/^(\s*)(?:[-*•])\s+(.+)$/);
    const olMatch = line.match(/^(\s*)\d+[.)]\s+(.+)$/);
    if (ulMatch || olMatch) {
      const ordered = Boolean(olMatch);
      const items: { text: string; indent: number }[] = [];
      while (i < lines.length) {
        const cur = lines[i];
        const m = ordered
          ? cur.match(/^(\s*)\d+[.)]\s+(.+)$/)
          : cur.match(/^(\s*)(?:[-*•])\s+(.+)$/);
        const nestedOther = ordered
          ? cur.match(/^(\s+)(?:[-*•])\s+(.+)$/)
          : cur.match(/^(\s+)\d+[.)]\s+(.+)$/);
        if (m) {
          items.push({ indent: Math.min(2, Math.floor(m[1].length / 2)), text: m[2].trim() });
          i++;
        } else if (nestedOther) {
          items.push({
            indent: Math.max(1, Math.min(2, Math.floor(nestedOther[1].length / 2))),
            text: nestedOther[2].trim(),
          });
          i++;
        } else if (cur.trim() === '') {
          // Peek next non-empty line: continue list if same list type resumes immediately
          if (i + 1 < lines.length) {
            const nextCur = lines[i + 1];
            const nextSame = ordered
              ? /^\s*\d+[.)]\s+/.test(nextCur)
              : /^\s*(?:[-*•])\s+/.test(nextCur);
            if (nextSame) {
              i++;
              continue;
            }
          }
          break;
        } else {
          break;
        }
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }

    // Paragraph (stop before structural tokens)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i];
      const curTrim = cur.trim();
      if (
        !curTrim ||
        /^```/.test(curTrim) ||
        /^#{1,4}\s+/.test(curTrim) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(curTrim) ||
        curTrim.startsWith('>') ||
        /^\s*(?:[-*•])\s+/.test(cur) ||
        /^\s*\d+[.)]\s+/.test(cur) ||
        (curTrim.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(curTrim);
      i++;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: 'paragraph', text: paraLines.join(' ') });
    }
  }

  return blocks;
}

const INLINE_TOKEN_REGEX =
  /(`[^`]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|\[[^\]\n]+\]\([^)\s]+\))/g;

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  const regex = new RegExp(INLINE_TOKEN_REGEX.source, 'g');

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `${match.index}-${token.slice(0, 12)}`;

    if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={key}
          className="px-1.5 py-0.5 mx-0.5 bg-slate-100 text-indigo-700 border border-slate-200/80 rounded-md font-mono text-[0.88em] font-semibold"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (
      (token.startsWith('**') && token.endsWith('**')) ||
      (token.startsWith('__') && token.endsWith('__'))
    ) {
      parts.push(
        <strong key={key} className="font-bold text-slate-900">
          {renderInlineMarkdown(token.slice(2, -2))}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(
        <em key={key} className="italic text-slate-700">
          {renderInlineMarkdown(token.slice(1, -1))}
        </em>
      );
    } else if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (linkMatch) {
        const label = linkMatch[1];
        const href = linkMatch[2];
        if (href.startsWith('https://') || href.startsWith('http://')) {
          parts.push(
            <a
              key={key}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-indigo-600 underline underline-offset-2 hover:text-indigo-800 font-semibold"
            >
              {label}
            </a>
          );
        } else {
          parts.push(label);
        }
      } else {
        parts.push(token);
      }
    }

    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return parts;
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopyCode = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="my-2 rounded-2xl overflow-hidden border border-slate-800 bg-slate-900 text-slate-100 shadow-sm">
      <div className="flex items-center justify-between px-3.5 py-2 bg-slate-950/70 border-b border-slate-800">
        <span className="text-[10px] font-black uppercase tracking-widest text-indigo-300">
          {language || 'code'}
        </span>
        <button
          type="button"
          onClick={handleCopyCode}
          className="text-[10px] font-bold text-slate-300 hover:text-white inline-flex items-center gap-1 cursor-pointer transition-colors"
        >
          {copied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="p-3.5 overflow-x-auto text-[11px] sm:text-xs font-mono leading-relaxed text-slate-100">
        <code>{code}</code>
      </pre>
    </div>
  );
}

/**
 * Renders structured academic Markdown AI responses with styled section headers,
 * tables, syntax blocks, callouts, lists, and copy actions without raw HTML injection.
 */
export default function StructuredAIResponse({
  content,
  compact = false,
  showCopyButton = false,
  className = '',
}: StructuredAIResponseProps) {
  const [copiedAll, setCopiedAll] = useState(false);

  const { cleanText, cacheNote, blocks, isRefusal } = useMemo(() => {
    const raw = String(content || '');
    const stampMatch = raw.match(CACHE_STAMP_REGEX);
    const extractedStamp = stampMatch ? stampMatch[1].trim() : null;
    const stripped = stampMatch ? raw.slice(0, stampMatch.index).trimEnd() : raw.trim();
    const refusal = stripped.trim() === NON_STUDY_REFUSAL_MESSAGE;

    return {
      cleanText: stripped,
      cacheNote: extractedStamp,
      blocks: parseMarkdownBlocks(stripped),
      isRefusal: refusal,
    };
  }, [content]);

  const handleCopyAnswer = () => {
    if (!cleanText) return;
    navigator.clipboard.writeText(cleanText);
    setCopiedAll(true);
    setTimeout(() => setCopiedAll(false), 1800);
  };

  if (isRefusal) {
    return (
      <div className={`flex items-start gap-2.5 p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 ${compact ? 'text-xs' : 'text-sm'} ${className}`}>
        <Info size={16} className="text-amber-600 shrink-0 mt-0.5" />
        <p className="font-semibold leading-relaxed">{cleanText}</p>
      </div>
    );
  }

  return (
    <div className={`space-y-3 text-slate-700 ${compact ? 'text-xs leading-relaxed' : 'text-sm leading-relaxed'} ${className}`}>
      {showCopyButton && cleanText && (
        <div className="flex items-center justify-end -mt-1 mb-1">
          <button
            type="button"
            onClick={handleCopyAnswer}
            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-indigo-50 text-slate-500 hover:text-indigo-600 text-[10px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
          >
            {copiedAll ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
            {copiedAll ? 'Copied Answer' : 'Copy'}
          </button>
        </div>
      )}

      {blocks.map((block, idx) => {
        if (block.type === 'heading') {
          if (block.level <= 2) {
            return (
              <h2
                key={idx}
                className={`font-black text-slate-900 tracking-tight border-b border-slate-100 pb-1.5 ${
                  compact ? 'text-sm mt-3 first:mt-0' : 'text-base mt-4 first:mt-0'
                }`}
              >
                {renderInlineMarkdown(block.text)}
              </h2>
            );
          }
          return (
            <div
              key={idx}
              className={`flex items-center gap-2 ${compact ? 'mt-3 first:mt-0' : 'mt-4 first:mt-0'}`}
            >
              <span className="w-1 h-4 rounded-full bg-indigo-500 shrink-0" />
              <h3 className={`font-extrabold text-slate-900 ${compact ? 'text-xs uppercase tracking-wider text-indigo-950' : 'text-sm'}`}>
                {renderInlineMarkdown(block.text)}
              </h3>
            </div>
          );
        }

        if (block.type === 'paragraph') {
          return (
            <p key={idx} className="text-slate-700 font-medium leading-relaxed">
              {renderInlineMarkdown(block.text)}
            </p>
          );
        }

        if (block.type === 'code') {
          return <CodeBlock key={idx} language={block.language} code={block.code} />;
        }

        if (block.type === 'blockquote') {
          return (
            <div
              key={idx}
              className="px-4 py-2.5 rounded-r-xl border-l-4 border-indigo-500 bg-indigo-50/60 text-slate-700 space-y-1"
            >
              {block.lines.map((qLine, qIdx) => (
                <p key={qIdx} className="font-medium">
                  {renderInlineMarkdown(qLine)}
                </p>
              ))}
            </div>
          );
        }

        if (block.type === 'hr') {
          return <hr key={idx} className="border-slate-200 my-2" />;
        }

        if (block.type === 'list') {
          let topCounter = 0;
          return (
            <div key={idx} className="space-y-1.5 pl-0.5">
              {block.items.map((item, itemIdx) => {
                if (!item.indent) topCounter += 1;
                const indentPadding =
                  item.indent === 2 ? 'pl-8' : item.indent === 1 ? 'pl-4' : '';

                return (
                  <div key={itemIdx} className={`flex items-start gap-2.5 ${indentPadding}`}>
                    {block.ordered && item.indent === 0 ? (
                      <span className="w-5 h-5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-100 font-black text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                        {topCounter}
                      </span>
                    ) : (
                      <span
                        className={`rounded-full shrink-0 mt-2 ${
                          item.indent > 0
                            ? 'w-1.5 h-1.5 bg-slate-400'
                            : 'w-1.5 h-1.5 bg-indigo-500'
                        }`}
                      />
                    )}
                    <div className="flex-1 font-medium text-slate-700">
                      {renderInlineMarkdown(item.text)}
                    </div>
                  </div>
                );
              })}
            </div>
          );
        }

        if (block.type === 'table') {
          return (
            <div key={idx} className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs my-2">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-100/90 border-b border-slate-200">
                    {block.headers.map((header, hIdx) => (
                      <th
                        key={hIdx}
                        className={`px-3.5 py-2.5 font-extrabold text-slate-800 whitespace-nowrap ${
                          compact ? 'text-[11px]' : 'text-xs'
                        }`}
                      >
                        {renderInlineMarkdown(header)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {block.rows.map((row, rIdx) => (
                    <tr key={rIdx} className={rIdx % 2 === 1 ? 'bg-slate-50/50' : 'bg-white'}>
                      {block.headers.map((_, cIdx) => (
                        <td
                          key={cIdx}
                          className={`px-3.5 py-2.5 text-slate-700 font-medium align-top ${
                            compact ? 'text-[11px]' : 'text-xs'
                          }`}
                        >
                          {renderInlineMarkdown(row[cIdx] ?? '')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        return null;
      })}

      {cacheNote && (
        <div className="pt-2 border-t border-slate-100 flex items-center gap-1.5 text-[10px] font-bold text-indigo-600">
          <Zap size={11} className="shrink-0" />
          <span>{cacheNote.replace(/^⚡\s*/, '')}</span>
        </div>
      )}
    </div>
  );
}
