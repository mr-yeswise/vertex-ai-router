import React, { useEffect, useRef, useState } from 'react';

export const GeminiLiveView: React.FC = () => {
  const [isConnected, setIsConnected] = useState(false);
  const [messages, setMessages] = useState<string[]>([]);
  const [inputVal, setInputVal] = useState('');
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    const wsUrl =
      (import.meta as any).env?.VITE_BACKEND_WS_URL ||
      ((import.meta as any).env?.VITE_BACKEND_URL
        ? (import.meta as any).env.VITE_BACKEND_URL.replace(/^http/, 'ws') + '/ws/gemini-live'
        : 'wss://aiplatform.googleapis.com//ws/google.cloud.aiplatform.v1beta1.LlmBidiService/BidiGenerateContent');

    try {
      const socket = new WebSocket(wsUrl);
      wsRef.current = socket;
      socket.onopen = () => {
        setIsConnected(true);
        setMessages((prev) => [...prev, '[Connected to Gemini Live Gateway]']);
      };
      socket.onmessage = (event) => {
        setMessages((prev) => [...prev, '[Server]: ' + event.data]);
      };
      socket.onerror = (err) => console.error('WebSocket Error:', err);
      socket.onclose = () => {
        setIsConnected(false);
        setMessages((prev) => [...prev, '[Disconnected from Gateway]']);
      };
      return () => socket.close();
    } catch (err) {
      console.error('Failed to create WebSocket:', err);
    }
  }, []);

  const sendMessage = () => {
    if (!inputVal.trim() || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ clientContent: { turns: [{ parts: [{ text: inputVal }] }] } }));
    setMessages((prev) => [...prev, '[Client]: ' + inputVal]);
    setInputVal('');
  };

  return (
    <div className='p-4 border rounded-lg bg-card text-card-foreground shadow-md space-y-3'>
      <div className='flex items-center justify-between'>
        <h3 className='text-lg font-semibold'>Gemini Live Bi-Directional Stream</h3>
        <span className={'px-2 py-0.5 text-xs rounded-full ' + (isConnected ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800')}>
          {isConnected ? 'Connected' : 'Offline'}
        </span>
      </div>
      <div className='h-48 overflow-y-auto border p-2 rounded bg-muted/40 font-mono text-xs space-y-1'>
        {messages.map((m, i) => (
          <div key={i}>{m}</div>
        ))}
      </div>
      <div className='flex gap-2'>
        <input
          type='text'
          value={inputVal}
          onChange={(e) => setInputVal(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && sendMessage()}
          placeholder='Send realtime prompt...'
          className='flex-1 px-3 py-1.5 text-sm border rounded bg-background'
        />
        <button
          onClick={sendMessage}
          disabled={!isConnected}
          className='px-3 py-1.5 bg-primary text-primary-foreground rounded text-sm hover:opacity-90 disabled:opacity-50'
        >
          Send
        </button>
      </div>
    </div>
  );
};

export default GeminiLiveView;
