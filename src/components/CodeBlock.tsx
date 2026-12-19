import React, { useState } from 'react';
import { Check, Copy, Download, Plug } from 'lucide-react';

interface CodeBlockProps {
  code: string;
  filename?: string;
  location?: string;
  onSendMcp?: () => void;
  mcpConnected?: boolean;
  sendingMcp?: boolean;
}

export function CodeBlock({
  code,
  filename = 'Script.lua',
  location,
  onSendMcp,
  mcpConnected = false,
  sendingMcp = false,
}: CodeBlockProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback for restricted iframe clipboard permissions
      const area = document.createElement('textarea');
      area.value = code;
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      document.body.removeChild(area);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleDownload = () => {
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename.endsWith('.lua') || filename.endsWith('.luau') ? filename : `${filename}.luau`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="border border-slate-200 rounded-xl overflow-hidden bg-[#0F172A]">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-[#162033] border-b border-slate-700/80">
        <div className="min-w-0">
          <div className="text-xs font-medium text-white truncate">{filename}</div>
          {location && (
            <div className="text-[11px] text-slate-300 font-mono truncate">{location}</div>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-100 bg-slate-800 hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-blue-300" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copiado' : 'Copiar'}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-100 bg-slate-800 hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Baixar
          </button>
          {onSendMcp && (
            <button
              type="button"
              onClick={onSendMcp}
              disabled={!mcpConnected || sendingMcp}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0B57D0] hover:bg-[#0842A0] disabled:bg-slate-700 disabled:text-slate-400 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
              title={mcpConnected ? 'Enviar código para o Rustudio conectado' : 'Conecte o Rustudio em "Conectar ao Rustudio"'}
            >
              <Plug className="w-3.5 h-3.5" />
              {sendingMcp ? 'Enviando...' : 'Enviar ao Rustudio'}
            </button>
          )}
        </div>
      </div>
      <pre className="p-4 text-[12.5px] leading-relaxed font-mono text-slate-100 overflow-x-auto thin-scroll max-h-[460px]">
        <code>{code}</code>
      </pre>
    </div>
  );
}
