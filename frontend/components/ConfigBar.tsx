import React from 'react';
import { Key, Server, Globe, MapPin, RefreshCw } from 'lucide-react';
import { ProxySettings } from '../types';

interface ConfigBarProps {
  settings: ProxySettings;
  setSettings: React.Dispatch<React.SetStateAction<ProxySettings>>;
  onCheckHealth: () => void;
}

export const ConfigBar: React.FC<ConfigBarProps> = ({ settings, setSettings, onCheckHealth }) => {
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5 shadow-sm">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Base URL */}
        <div>
          <label className="block text-[11px] font-medium text-slate-400 mb-1 flex items-center gap-1.5">
            <Server className="w-3.5 h-3.5 text-blue-400" />
            <span>Proxy Base URL (OpenAI Client)</span>
          </label>
          <div className="flex gap-1.5">
            <input
              type="text"
              value={settings.baseUrl}
              onChange={(e) => setSettings(prev => ({ ...prev, baseUrl: e.target.value }))}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 font-mono focus:outline-none focus:border-blue-500"
            />
            <button
              onClick={onCheckHealth}
              title="Ping health check"
              className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg border border-slate-700 transition"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* API Key */}
        <div>
          <label className="block text-[11px] font-medium text-slate-400 mb-1 flex items-center gap-1.5">
            <Key className="w-3.5 h-3.5 text-emerald-400" />
            <span>Inbound PROXY_API_KEY (Bearer Auth)</span>
          </label>
          <input
            type="text"
            value={settings.apiKey}
            onChange={(e) => setSettings(prev => ({ ...prev, apiKey: e.target.value }))}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-emerald-400 font-mono focus:outline-none focus:border-blue-500"
          />
        </div>

        {/* GCP Project ID */}
        <div>
          <label className="block text-[11px] font-medium text-slate-400 mb-1 flex items-center gap-1.5">
            <Globe className="w-3.5 h-3.5 text-indigo-400" />
            <span>GCP Project ID (Vertex AI)</span>
          </label>
          <input
            type="text"
            value={settings.projectId}
            onChange={(e) => setSettings(prev => ({ ...prev, projectId: e.target.value }))}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 font-mono focus:outline-none focus:border-blue-500"
          />
        </div>

        {/* GCP Region */}
        <div>
          <label className="block text-[11px] font-medium text-slate-400 mb-1 flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-amber-400" />
            <span>GCP Region (Data Residency)</span>
          </label>
          <select
            value={settings.region}
            onChange={(e) => setSettings(prev => ({ ...prev, region: e.target.value }))}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 font-mono focus:outline-none focus:border-blue-500"
          >
            <option value="global">global (default)</option>
            <option value="us-central1">us-central1 (Iowa)</option>
            <option value="europe-west3">europe-west3 (Frankfurt)</option>
            <option value="europe-west1">europe-west1 (Belgium)</option>
            <option value="us-east4">us-east4 (N. Virginia)</option>
            <option value="asia-northeast1">asia-northeast1 (Tokyo)</option>
          </select>
        </div>
      </div>
    </div>
  );
};
