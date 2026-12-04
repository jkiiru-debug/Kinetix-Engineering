import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { api } from '../lib/api';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

export function AuthModal() {
  const open = useWorkspaceStore((s) => s.authModalOpen);
  const adminClaimed = useWorkspaceStore((s) => s.adminClaimed);
  const setAuthModalOpen = useWorkspaceStore((s) => s.setAuthModalOpen);
  const setAuth = useWorkspaceStore((s) => s.setAuth);
  const setAdminClaimed = useWorkspaceStore((s) => s.setAdminClaimed);

  const [mode, setMode] = useState<'login' | 'register' | 'claim'>(adminClaimed ? 'login' : 'claim');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'mechanical_engineer' | 'reviewer' | 'viewer'>('mechanical_engineer');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'claim') {
        const res = await api.claimAdmin({ name, email, password });
        setAuth(res.token, res.user);
        setAdminClaimed(true);
        setAuthModalOpen(false);
      } else if (mode === 'register') {
        const res = await api.register({ name, email, password, role });
        setAuth(res.token, res.user);
        setAuthModalOpen(false);
      } else {
        const res = await api.login({ email, password });
        setAuth(res.token, res.user);
        setAuthModalOpen(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-md p-6 space-y-5 shadow-xl">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {mode === 'claim'
                ? 'First-Run Workspace Admin Setup'
                : mode === 'register'
                  ? 'Register Engineering Account'
                  : 'Sign In to Kinetix Workspace'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {mode === 'claim'
                ? 'Claim initial Administrator access to manage engineers, run autonomous CAD pipelines, and approve production releases.'
                : 'Authenticated sessions are held strictly in memory for security.'}
            </p>
          </div>
          <button onClick={() => setAuthModalOpen(false)} className="p-1 text-slate-400 hover:text-slate-700">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-md text-xs">
          {!adminClaimed && (
            <button
              type="button"
              onClick={() => setMode('claim')}
              className={`flex-1 py-1.5 rounded font-medium ${mode === 'claim' ? 'bg-white text-slate-900' : 'text-slate-600'}`}
            >
              Claim Admin
            </button>
          )}
          <button
            type="button"
            onClick={() => setMode('login')}
            className={`flex-1 py-1.5 rounded font-medium ${mode === 'login' ? 'bg-white text-slate-900' : 'text-slate-600'}`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => setMode('register')}
            className={`flex-1 py-1.5 rounded font-medium ${mode === 'register' ? 'bg-white text-slate-900' : 'text-slate-600'}`}
          >
            Create Account
          </button>
        </div>

        {error && <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded p-2.5">{error}</div>}

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          {(mode === 'claim' || mode === 'register') && (
            <label className="block">
              <span className="font-medium text-slate-700">Full Name</span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Dr. Elena Vance"
                className="mt-1 w-full px-3 py-2 border border-slate-300 rounded focus:outline-none focus:border-sky-600"
              />
            </label>
          )}

          <label className="block">
            <span className="font-medium text-slate-700">Work Email</span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="engineer@company.com"
              className="mt-1 w-full px-3 py-2 border border-slate-300 rounded focus:outline-none focus:border-sky-600"
            />
          </label>

          <label className="block">
            <span className="font-medium text-slate-700">Password (8+ characters)</span>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full px-3 py-2 border border-slate-300 rounded focus:outline-none focus:border-sky-600"
            />
          </label>

          {mode === 'register' && (
            <label className="block">
              <span className="font-medium text-slate-700">Engineering Role</span>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as typeof role)}
                className="mt-1 w-full px-3 py-2 border border-slate-300 rounded bg-white"
              >
                <option value="mechanical_engineer">Mechanical Engineer (CAD &amp; Simulation)</option>
                <option value="reviewer">Independent Reviewer (Verification Gate)</option>
                <option value="viewer">Read-Only Stakeholder</option>
              </select>
            </label>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-medium rounded mt-2"
          >
            {loading
              ? 'Authenticating...'
              : mode === 'claim'
                ? 'Claim Admin & Enter Workspace'
                : mode === 'register'
                  ? 'Create Account'
                  : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
}
