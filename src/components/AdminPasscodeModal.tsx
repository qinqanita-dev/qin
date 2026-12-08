import { useState, type FormEvent } from 'react';
import { Lock, X } from 'lucide-react';

interface AdminPasscodeModalProps {
  onClose: () => void;
  onAuthenticated: (token: string) => void;
}

export function AdminPasscodeModal({
  onClose,
  onAuthenticated,
}: AdminPasscodeModalProps) {
  const [passcode, setPasscode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        setError(data.error || 'Passcode tidak valid.');
        setLoading(false);
        return;
      }
      onAuthenticated(data.token);
    } catch {
      setError('Gagal terhubung ke server.');
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm bg-slate-900/95 border border-white/15 rounded-3xl p-6 text-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center">
              <Lock className="w-4 h-4 text-sky-300" />
            </div>
            <h2 className="text-base font-bold">Akses Admin Hotel</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup login admin"
            className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-300 mt-3 leading-relaxed">
          Masukkan passcode untuk mengatur isi halaman awal, mengganti background video, dan melihat analitik klik menu.
        </p>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <div>
            <label
              htmlFor="admin-passcode-input"
              className="block text-xs font-medium text-slate-300 mb-1.5"
            >
              Passcode Admin
            </label>
            <input
              id="admin-passcode-input"
              type="password"
              inputMode="numeric"
              autoFocus
              required
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder="Masukkan passcode..."
              className="w-full h-11 rounded-xl bg-white/10 border border-white/20 px-4 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-400 tracking-widest"
            />
          </div>

          {error && <p className="text-xs text-rose-300">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="w-full h-11 rounded-xl bg-white text-slate-950 font-semibold text-sm hover:bg-slate-100 disabled:opacity-60 transition-colors cursor-pointer"
          >
            {loading ? 'Memeriksa...' : 'Masuk ke Admin'}
          </button>
        </form>
      </div>
    </div>
  );
}
