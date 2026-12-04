import { useState, type ChangeEvent } from 'react';
import { FileUp, Send } from 'lucide-react';
import { api } from '../lib/api';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { ProjectDocument } from '../types/engineering';
import { ProvenanceTag } from './ProvenanceBadge';

interface EngineeringAssistantPanelProps {
  projectId: string;
  documents: ProjectDocument[];
  onDocumentsUpdated: () => void;
}

export function EngineeringAssistantPanel({
  projectId,
  documents,
  onDocumentsUpdated,
}: EngineeringAssistantPanelProps) {
  const currentUser = useWorkspaceStore((s) => s.currentUser);
  const setAuthModalOpen = useWorkspaceStore((s) => s.setAuthModalOpen);

  const [messages, setMessages] = useState<Array<{ role: 'user' | 'model'; text: string }>>([
    {
      role: 'model',
      text: 'Ready to assist with design trade-offs, stress failure diagnostics, bearing life margins, GD&T tolerances, and manufacturing guidance grounded in your active revision calculations and FEA results.',
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSend = async () => {
    if (!input.trim()) return;
    if (!currentUser) {
      setAuthModalOpen(true);
      return;
    }
    const q = input.trim();
    const nextHistory = [...messages, { role: 'user' as const, text: q }];
    setMessages(nextHistory);
    setInput('');
    setSending(true);
    setError(null);
    try {
      const res = await api.askAssistant(projectId, q, messages.slice(-8));
      setMessages([...nextHistory, { role: 'model', text: res.answer }]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Assistant request failed.');
    } finally {
      setSending(false);
    }
  };

  const handleFileUpload = async (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    if (!currentUser) {
      setAuthModalOpen(true);
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const isImage = file.type.startsWith('image/');
      if (isImage) {
        const reader = new FileReader();
        reader.onload = async () => {
          const dataUrl = String(reader.result || '');
          const base64 = dataUrl.split(',')[1] || '';
          await api.uploadDocument(projectId, {
            filename: file.name,
            mimeType: file.type,
            base64Content: base64,
          });
          onDocumentsUpdated();
          setUploading(false);
        };
        reader.readAsDataURL(file);
      } else {
        const text = await file.text();
        await api.uploadDocument(projectId, {
          filename: file.name,
          mimeType: file.type || 'text/plain',
          textContent: text,
        });
        onDocumentsUpdated();
        setUploading(false);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Document upload failed.');
      setUploading(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {/* Grounded Engineering Advisor Chat */}
      <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg flex flex-col h-[600px]">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">AI Engineering Advisor</h2>
            <p className="text-xs text-slate-500">
              Grounded in your deterministic calculations, FEA results, and standards matrix.
            </p>
          </div>
          <ProvenanceTag provenance="ai_recommendation" />
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.map((m, idx) => (
            <div
              key={idx}
              className={`rounded-lg px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                m.role === 'user'
                  ? 'bg-slate-900 text-white ml-12'
                  : 'bg-slate-50 border border-slate-200 text-slate-800 mr-8'
              }`}
            >
              {m.text}
            </div>
          ))}
          {sending && <div className="text-xs text-slate-500 font-mono">Synthesizing engineering response...</div>}
          {error && <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded p-2.5">{error}</div>}
        </div>

        <div className="p-3 border-t border-slate-200 flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSend()}
            placeholder="Ask about safety factors, gear tooth stresses, bearing L10h life, or DFM..."
            className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded focus:outline-none focus:border-sky-600"
          />
          <button
            onClick={handleSend}
            disabled={sending || !input.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-medium rounded"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Ask</span>
          </button>
        </div>
      </div>

      {/* Document Upload & Parameter Extraction */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col gap-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Engineering Documents &amp; Drawings</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload specs, CSV tables, STEP/DXF/GLB, or drawing images for automated parameter extraction.
            </p>
          </div>
          <ProvenanceTag provenance="document_extraction" />
        </div>

        <label className="flex flex-col items-center justify-center border border-dashed border-slate-300 hover:border-sky-500 rounded-lg p-5 cursor-pointer bg-slate-50/70 transition-colors">
          <FileUp className="w-5 h-5 text-sky-600 mb-1.5" />
          <span className="text-xs font-medium text-slate-800">
            {uploading ? 'Extracting Technical Parameters...' : 'Upload Specification or Drawing'}
          </span>
          <span className="text-[11px] text-slate-500 mt-0.5">.txt, .csv, .json, .stp, .glb, .dxf, .png, .jpg</span>
          <input
            type="file"
            accept=".txt,.csv,.json,.stp,.step,.glb,.dxf,.png,.jpg,.jpeg"
            onChange={handleFileUpload}
            disabled={uploading}
            className="hidden"
          />
        </label>

        <div className="space-y-2.5 overflow-y-auto flex-1">
          {documents.length === 0 ? (
            <p className="text-xs text-slate-500">No documents attached to this project yet.</p>
          ) : (
            documents.map((doc) => (
              <div key={doc.id} className="border border-slate-200 rounded p-3 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-medium text-slate-900 truncate">{doc.filename}</div>
                  <ProvenanceTag provenance="document_extraction" />
                </div>
                <div className="font-mono text-[11px] text-slate-500">
                  {doc.mime_type} · {(doc.size_bytes / 1024).toFixed(1)} KB
                </div>
                <p className="text-slate-600 line-clamp-3">{doc.extracted_text}</p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
