import { useCallback, useEffect, useState } from 'react';
import type { Expense } from '@/types';
import { fetchExpenses, recordExpense } from '@/lib/supabase';
import { formatDateTime, formatFCFA } from '@/lib/format';
import { userMessage } from '@/lib/errors';
import { Check, Plus, Receipt, X, ChevronLeft } from 'lucide-react';

interface Props {
  supabaseOnline: boolean;
  onBack: () => void;
}

export function ExpensesPage({ supabaseOnline, onBack }: Props) {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!supabaseOnline) {
      setLoading(false);
      setError('Une connexion au serveur est requise pour afficher les dépenses.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setExpenses(await fetchExpenses());
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setLoading(false);
    }
  }, [supabaseOnline]);

  useEffect(() => { void load(); }, [load]);

  async function submit() {
    const value = Number(amount);
    if (!reason.trim()) { setError('Renseigne la raison de la dépense.'); return; }
    if (!Number.isFinite(value) || value <= 0) { setError('Renseigne un montant supérieur à zéro.'); return; }
    setSaving(true);
    setError(null);
    try {
      await recordExpense(reason.trim(), value);
      setReason('');
      setAmount('');
      setModalOpen(false);
      await load();
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button type="button" onClick={onBack} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-slate-600 ring-1 ring-slate-200" aria-label="Retour">
          <ChevronLeft size={22} />
        </button>
        <Receipt className="text-orange-600" size={24} />
        <h1 className="text-2xl font-extrabold text-slate-800">Dépenses</h1>
      </div>
      <button
        type="button"
        onClick={() => { setError(null); setModalOpen(true); }}
        disabled={!supabaseOnline}
        className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-orange-500 to-orange-600 px-4 py-4 text-base font-extrabold text-white shadow-lg disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Plus size={21} /> Enregistrer une dépense
      </button>

      <section className="space-y-2">
        <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">Historique des dépenses</h2>
        {loading ? (
          <p className="rounded-2xl bg-white p-4 text-sm text-slate-500 ring-1 ring-slate-200">Chargement…</p>
        ) : expenses.length === 0 ? (
          <p className="rounded-2xl bg-white p-6 text-center text-sm text-slate-500 ring-1 ring-slate-200">Aucune dépense enregistrée.</p>
        ) : (
          <ul className="space-y-2">
            {expenses.map((expense) => (
              <li key={expense.id} className="flex items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-slate-200">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-700">
                  <Receipt size={19} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-extrabold text-slate-800">{expense.reason}</p>
                  <p className="text-xs text-slate-500">{formatDateTime(expense.created_at)}</p>
                  {expense.created_by && <p className="text-xs text-slate-500">Par {expense.created_by}</p>}
                </div>
                <p className="shrink-0 text-sm font-extrabold text-red-700">−{formatFCFA(expense.amount)}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {error && <p role="alert" className="rounded-2xl bg-red-50 p-3 text-sm font-semibold text-red-700 ring-1 ring-red-200">{error}</p>}

      {modalOpen && (
        <div className="fixed inset-0 z-[60] flex flex-col justify-end sm:items-center sm:justify-center" role="dialog" aria-modal="true" aria-labelledby="expense-title">
          <button type="button" className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" onClick={() => (saving ? undefined : setModalOpen(false))} aria-label="Fermer" />
          <div className="relative z-10 w-full max-w-md rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
            <div className="flex items-center justify-between">
              <h2 id="expense-title" className="text-lg font-extrabold text-slate-800">Nouvelle dépense</h2>
              <button type="button" onClick={() => setModalOpen(false)} disabled={saving} className="rounded-full p-2 text-slate-400 hover:bg-slate-100" aria-label="Fermer">
                <X size={20} />
              </button>
            </div>
            <label className="mt-4 block">
              <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-500">Raison de la dépense</span>
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex. : Nourriture" className="w-full rounded-xl border border-slate-200 px-3 py-3 text-sm outline-none focus:border-orange-400" />
            </label>
            <label className="mt-3 block">
              <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-500">Montant</span>
              <span className="flex items-center rounded-xl border border-slate-200 focus-within:border-orange-400">
                <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} inputMode="numeric" placeholder="0" className="min-w-0 flex-1 rounded-l-xl bg-transparent px-3 py-3 text-sm outline-none" />
                <span className="px-3 text-sm font-extrabold text-slate-500">F</span>
              </span>
            </label>
            {error && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}
            <button type="button" disabled={saving} onClick={() => void submit()} className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-green-600 px-4 py-3.5 text-base font-bold text-white disabled:opacity-50">
              <Check size={20} /> {saving ? 'Enregistrement…' : 'Enregistrer la dépense'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
