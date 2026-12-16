"use client";

import React, { useEffect, useRef, useState } from 'react';
import { getSignedNoteUrl } from '@/lib/storage';
import {
  Download,
  ExternalLink,
  Layers,
  Loader2,
  Sparkles,
  ZoomIn,
  ZoomOut,
  FileWarning,
} from 'lucide-react';

interface InAppDocumentViewerProps {
  noteId: string;
  title?: string;
  fileName?: string;
  fileType?: string;
  fallbackUrl?: string;
  fallbackText?: string;
  onExplainSelection: (selectedText: string) => void;
  onTurnIntoFlashcard: (selectedText: string) => void;
  onSaveToCheatSheet?: (selectedText: string) => void;
}

interface TextSpanItem {
  str: string;
  left: number;
  top: number;
  fontSize: number;
  fontFamily: string;
}

interface RenderedPdfPage {
  pageNum: number;
  width: number;
  height: number;
  dataUrl: string;
  textItems: TextSpanItem[];
}

export default function InAppDocumentViewer({
  noteId,
  title,
  fileName,
  fileType,
  fallbackUrl,
  fallbackText,
  onExplainSelection,
  onTurnIntoFlashcard,
  onSaveToCheatSheet,
}: InAppDocumentViewerProps) {
  const [signedUrl, setSignedUrl] = useState<string>('');
  const [docKind, setDocKind] = useState<'pdf' | 'image' | 'unknown'>('unknown');
  const [pages, setPages] = useState<RenderedPdfPage[]>([]);
  const [numTotalPages, setNumTotalPages] = useState(0);
  const [zoom, setZoom] = useState(1.1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedText, setSelectedText] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;

    const loadDocument = async () => {
      setLoading(true);
      setError('');
      setPages([]);
      setSelectedText('');

      try {
        const url = await getSignedNoteUrl(noteId, fallbackUrl);
        if (!active) return;
        setSignedUrl(url);

        const res = await fetch(url);
        if (!res.ok) {
          throw new Error(`Document download failed (${res.status}).`);
        }
        const blob = await res.blob();
        if (!active) return;

        const mime = (fileType || blob.type || '').toLowerCase();
        const lowerName = (fileName || '').toLowerCase();
        const isPdf = mime.includes('pdf') || lowerName.endsWith('.pdf');
        const isImage =
          mime.startsWith('image/') ||
          lowerName.endsWith('.png') ||
          lowerName.endsWith('.jpg') ||
          lowerName.endsWith('.jpeg');

        if (isImage && !isPdf) {
          setDocKind('image');
          setLoading(false);
          return;
        }

        setDocKind('pdf');
        const pdfjsLib = await import('pdfjs-dist');
        pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

        const buffer = await blob.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
        if (!active) return;

        setNumTotalPages(pdf.numPages);
        const renderLimit = Math.min(pdf.numPages, 20);
        const rendered: RenderedPdfPage[] = [];

        for (let pageNum = 1; pageNum <= renderLimit; pageNum++) {
          if (!active) return;
          const page = await pdf.getPage(pageNum);
          const viewport = page.getViewport({ scale: zoom });

          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(viewport.width));
          canvas.height = Math.max(1, Math.round(viewport.height));
          const ctx = canvas.getContext('2d');
          if (!ctx) continue;

          await page.render({ canvas, canvasContext: ctx, viewport }).promise;

          const textContent = await page.getTextContent();
          const textItems: TextSpanItem[] = [];
          for (const item of textContent.items) {
            if (!('str' in item) || !item.str.trim()) continue;
            const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
            const fontSize = Math.max(8, Math.hypot(tx[2], tx[3]) || 12);
            textItems.push({
              str: item.str,
              left: tx[4],
              top: tx[5] - fontSize,
              fontSize,
              fontFamily: 'sans-serif',
            });
          }

          rendered.push({
            pageNum,
            width: canvas.width,
            height: canvas.height,
            dataUrl: canvas.toDataURL('image/png'),
            textItems,
          });
        }

        if (active) {
          setPages(rendered);
          setLoading(false);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to render document.');
          setLoading(false);
        }
      }
    };

    void loadDocument();
    return () => {
      active = false;
    };
  }, [noteId, fallbackUrl, fileName, fileType, zoom]);

  const handleCaptureSelection = () => {
    const sel = window.getSelection()?.toString().trim() || '';
    if (sel.length >= 5) {
      setSelectedText(sel.slice(0, 1200));
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#F1F1EC] border-r border-[#E5E5DF]">
      {/* Viewer Toolbar */}
      <div className="px-4 py-2.5 bg-[#FBFBF9] border-b border-[#E5E5DF] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-semibold text-[#141413] truncate max-w-[200px] sm:max-w-xs">
            {title || fileName || 'Study Document'}
          </span>
          {docKind === 'pdf' && numTotalPages > 0 && (
            <span className="text-[11px] font-mono text-[#8A8A83] shrink-0">
              {pages.length}/{numTotalPages} pages
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.15).toFixed(2))))}
            className="h-8 w-8 rounded-lg border border-[#E5E5DF] bg-white text-[#575752] hover:text-[#141413] flex items-center justify-center cursor-pointer"
            title="Zoom out"
          >
            <ZoomOut size={14} />
          </button>
          <span className="text-[11px] font-mono text-[#575752] w-11 text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.0, Number((z + 0.15).toFixed(2))))}
            className="h-8 w-8 rounded-lg border border-[#E5E5DF] bg-white text-[#575752] hover:text-[#141413] flex items-center justify-center cursor-pointer"
            title="Zoom in"
          >
            <ZoomIn size={14} />
          </button>

          {signedUrl && (
            <>
              <a
                href={signedUrl}
                download={fileName || 'note'}
                className="h-8 px-2.5 rounded-lg border border-[#E5E5DF] bg-white text-xs font-medium text-[#141413] hover:bg-[#F6F6F3] inline-flex items-center gap-1"
              >
                <Download size={13} />
              </a>
              <button
                type="button"
                onClick={() => window.open(signedUrl, '_blank', 'noopener,noreferrer')}
                className="h-8 px-2.5 rounded-lg border border-[#E5E5DF] bg-white text-xs font-medium text-[#141413] hover:bg-[#F6F6F3] inline-flex items-center gap-1 cursor-pointer"
                title="Open raw file in new tab"
              >
                <ExternalLink size={13} />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Highlight Selection Action Bar */}
      {selectedText && (
        <div className="px-4 py-2 bg-[#EEF2FF] border-b border-[#C7D2FE] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <p className="text-xs text-[#1E3A8A] truncate max-w-md">
            Selected: <span className="font-semibold">&quot;{selectedText}&quot;</span>
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                onExplainSelection(selectedText);
                setSelectedText('');
              }}
              className="h-7 px-2.5 rounded-md bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Sparkles size={12} /> Explain Selection
            </button>
            <button
              type="button"
              onClick={() => {
                onTurnIntoFlashcard(selectedText);
                setSelectedText('');
              }}
              className="h-7 px-2.5 rounded-md bg-[#141413] hover:bg-[#272725] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Layers size={12} /> Turn into Flashcard
            </button>
            {onSaveToCheatSheet && (
              <button
                type="button"
                onClick={() => {
                  onSaveToCheatSheet(selectedText);
                  setSelectedText('');
                }}
                className="h-7 px-2.5 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                Save to Cheat-Sheet
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedText('')}
              className="text-[11px] font-semibold text-[#575752] hover:text-[#141413] cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Document Viewport */}
      <div
        ref={containerRef}
        onMouseUp={handleCaptureSelection}
        onKeyUp={handleCaptureSelection}
        className="flex-1 overflow-auto p-4 sm:p-6 flex flex-col items-center gap-5"
      >
        {loading ? (
          <div className="my-auto flex flex-col items-center gap-3 text-[#575752]">
            <Loader2 className="animate-spin text-[#1D4ED8]" size={28} />
            <p className="text-xs font-medium">Rendering protected document...</p>
          </div>
        ) : error ? (
          <div className="my-auto max-w-md bg-white border border-[#FECDD3] rounded-xl p-6 text-center space-y-3">
            <FileWarning size={28} className="mx-auto text-[#BE123C]" />
            <p className="text-sm font-semibold text-[#141413]">Could not render preview</p>
            <p className="text-xs text-[#575752]">{error}</p>
            {fallbackText && (
              <div className="text-left p-3 rounded-lg bg-[#FBFBF9] border border-[#E5E5DF] max-h-64 overflow-y-auto text-xs text-[#141413] whitespace-pre-wrap">
                {fallbackText}
              </div>
            )}
          </div>
        ) : docKind === 'image' && signedUrl ? (
          <div className="space-y-4 w-full flex flex-col items-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={signedUrl}
              alt={title || 'Note preview'}
              style={{ transform: `scale(${zoom})`, transformOrigin: 'top center' }}
              className="max-w-full rounded-xl border border-[#E5E5DF] bg-white shadow-sm"
            />
            {fallbackText && (
              <div className="w-full max-w-2xl bg-white border border-[#E5E5DF] rounded-xl p-4 space-y-1.5">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#8A8A83] block">
                  OCR Extracted Text (Highlight any snippet to Explain or Make Flashcard)
                </span>
                <p className="text-xs text-[#141413] leading-relaxed whitespace-pre-wrap select-text">
                  {fallbackText}
                </p>
              </div>
            )}
          </div>
        ) : (
          pages.map((page) => (
            <div
              key={page.pageNum}
              style={{ width: page.width, height: page.height }}
              className="relative bg-white shadow-md border border-[#E5E5DF] rounded-sm shrink-0 overflow-hidden"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={page.dataUrl}
                alt={`Page ${page.pageNum}`}
                className="w-full h-full block pointer-events-none select-none"
              />
              {/* Selectable PDF.js Text Layer */}
              <div className="absolute inset-0 select-text">
                {page.textItems.map((item, idx) => (
                  <span
                    key={idx}
                    style={{
                      position: 'absolute',
                      left: `${item.left}px`,
                      top: `${item.top}px`,
                      fontSize: `${item.fontSize}px`,
                      fontFamily: item.fontFamily,
                      lineHeight: 1,
                      color: 'transparent',
                      whiteSpace: 'pre',
                    }}
                  >
                    {item.str}
                  </span>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
