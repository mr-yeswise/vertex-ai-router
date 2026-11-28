import React, { useState } from 'react';
import { X, Sparkles, Send, Bot, User, Loader2 } from 'lucide-react';
import { askCopilotArchitect } from '../services/geminiService';

interface AiCopilotDrawerProps {
  isOpen: boolean;
  onClose: () => void;
}

interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export const AiCopilotDrawer: React.FC<AiCopilotDrawerProps> = ({ isOpen, onClose }) => {
  const [messages, setMessages] = useState<ChatTurn[]>([
    {
      role: 'assistant',
      text: 'Hi! Ask me anything about running this FastAPI Vertex AI proxy locally, or the difference between In-App mode and Local FastAPI mode.',
    },
  ]);
  const [input, setInput] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);

  if (!isOpen) return null;

  const sendMessage = async () => {
    if (!input.trim() || loading) return;
    const userMsg = input.trim();
    setInput('');
    const currentHistory = [...messages];
    setMessages(prev => [...prev, { role: 'user', text: userMsg }]);
    setLoading(true);

    try {
      const reply = await askCopilotArchitect(currentHistory, userMsg);
      setMessages(prev => [...prev, { role: 'assistant', text: reply }]);
    } catch (err: any) {
      setMessages(prev => [
        ...prev,
        { role: 'assistant', text: `Error: ${err.message || 'Failed to call Gemini'}` },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-y-0 right-0 z-50 w-full sm:w-96 bg-slate-900 border-l border-slate-800 shadow-2xl flex flex-col">
      <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-purple-400" />
          <h3 className="font-semibold text-sm text-white">Proxy Architect Copilot</h3>
        </div>
        <button
          onClick={onClose}
          className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 p-4 overflow-y-auto space-y-3 text-xs">
        {messages.map((m, idx) => (
          <div
            key={idx}
            className={`p-3 rounded-lg ${
              m.role === 'assistant'
                ? 'bg-slate-850 border border-slate-800 text-slate-200'
                : 'bg-blue-600/20 border border-blue-500/30 text-blue-100'
            }`}
          >
            <div className="flex items-center gap-1.5 font-semibold mb-1 text-[11px] text-slate-400">
              {m.role === 'assistant' ? (
                <Bot className="w-3.5 h-3.5 text-purple-400" />
              ) : (
                <User className="w-3.5 h-3.5 text-blue-400" />
              )}
              <span>{m.role === 'assistant' ? 'Architect Copilot' : 'You'}</span>
            </div>
            <div className="whitespace-pre-wrap">{m.text}</div>
          </div>
        ))}
        {loading && (
          <div className="p-3 rounded-lg bg-slate-850 border border-slate-800 text-slate-400 flex items-center gap-2 text-xs">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-purple-400" />
            <span>Thinking...</span>
          </div>
        )}
      </div>

      <div className="p-3 border-t border-slate-800 bg-slate-950">
        <div className="flex gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && sendMessage()}
            placeholder="Ask a question..."
            className="flex-1 bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-purple-500"
          />
          <button
            onClick={sendMessage}
            disabled={loading}
            className="px-3 py-1.5 bg-purple-600 hover:bg-purple-500 text-white rounded-lg transition disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
