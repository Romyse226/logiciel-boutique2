import { useEffect, useState } from 'react';
import type { Sale } from '@/types';
import { classNames, formatFCFA, formatDateTime } from '@/lib/format';
import { saleHasDiscount, saleItemBaseLineTotal, saleItemBaseUnitPrice } from '@/lib/salePricing';
import { X, Check, Loader2, Wallet } from 'lucide-react';

interface Props {
  open: boolean;
  sale: Sale | null;
  onClose: () => void;
  onCancel: (saleId: string, reason: string) => Promise<{ ok: boolean; error?: string }>;
  onRecordPayment: (saleId: string, amount: number, note: string) => Promise<{ ok: boolean; error?: string }>;
  isGerant: boolean;
  allowCancel?: boolean;
  onRefresh?: () => void;
}

export function SaleDetailSheet({ open, sale, onClose, onCancel, onRecordPayment, isGerant, allowCancel = true, onRefresh }: Props) {
  const [cancelling, setCancelling] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [showCancel, setShowCancel] = useState(false);
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentNote, setPaymentNote] = useState('');
  const [recordingPayment, setRecordingPayment] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paymentJustRecorded, setPaymentJustRecorded] = useState(false);

  useEffect(() => {
    if (open && sale) {
      setError(null); setShowCancel(false); setCancelReason('');
      setPaymentDialogOpen(false); setPaymentAmount(''); setPaymentNote('');
      setPaymentJustRecorded(false);
    }
  }, [open, sale]);

  const isCancelled = sale?.status === 'cancelled' || !!sale?.cancelled_at;
  const isCredit = sale?.status === 'partial' || (sale?.balance_due ?? 0) > 0;
  const hasDiscount = !!sale && !isCancelled && saleHasDiscount(sale);

  if (!open || !sale) return null;

  async function handleCancel() {
    if (!sale || cancelling) return;
    setCancelling(true); setError(null);
    try {
      const res = await onCancel(sale.id, cancelReason.trim());
      if (!res.ok) { setError(res.error ?? 'Échec'); setCancelling(false); return; }
      setCancelling(false);
      onRefresh?.();
      onClose();
    } catch (e) {
      setError((e as Error).message); setCancelling(false);
    }
  }

  async function handleRecordPayment() {
    if (!sale || recordingPayment) return;
    const amount = Number(paymentAmount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > sale.balance_due) {
      setError('Saisis un montant supérieur à zéro et inférieur ou égal au reste à payer.');
      return;
    }
    setRecordingPayment(true);
    setError(null);
    try {
      const result = await onRecordPayment(sale.id, amount, paymentNote.trim());
      if (!result.ok) {
        setError(result.error ?? 'Le paiement n’a pas été enregistré.');
        return;
      }
      setPaymentAmount('');
      setPaymentNote('');
      setPaymentDialogOpen(false);
      setPaymentJustRecorded(true);
      onRefresh?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRecordingPayment(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end sm:items-center sm:justify-center">
      <div className="absolute inset-0 bg-slate-900/50" onClick={onClose} aria-hidden />
      <div className="relative z-10 flex max-h-[92vh] w-full max-w-md flex-col rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className={classNames('flex h-8 w-8 items-center justify-center rounded-full',
              isCancelled || isCredit ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700')}>
              {isCancelled ? <X size={16} /> : isCredit ? <Wallet size={16} /> : <Check size={16} />}
            </span>
            <h2 className="text-base font-extrabold text-slate-800">{sale.reference}</h2>
          </div>
          <button type="button" onClick={onClose} className="rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Fermer">
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
          <div className="rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-100">
            <p className="text-xs text-slate-500">{formatDateTime(sale.created_at)}</p>
            {sale.customer_name && <p className="text-sm font-bold text-slate-800">Client: {sale.customer_name}</p>}
            {sale.customer_phone && <p className="text-xs text-slate-600">{sale.customer_phone}</p>}
            {sale.created_by && <p className="text-xs text-slate-400">Vendeur: {sale.created_by}</p>}
            {isCancelled && (
              <p className="mt-1 rounded-lg bg-red-50 px-2 py-1 text-xs font-bold text-red-700">
                Vente annulée{sale.cancelled_by ? ` par ${sale.cancelled_by}` : ''}{sale.cancel_reason ? ` — ${sale.cancel_reason}` : ''}
              </p>
            )}
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Articles</p>
            <ul className="space-y-1 text-sm">
              {(sale.sale_items ?? []).map((it) => (
                (() => {
                  const unitPrice = hasDiscount ? saleItemBaseUnitPrice(it) : it.unit_price;
                  const lineTotal = hasDiscount ? saleItemBaseLineTotal(it) : it.line_total;
                  if (unitPrice == null || lineTotal == null) {
                    return <li key={it.id} className="text-slate-500">{it.product_name} · prix de base non archivé</li>;
                  }
                  return (
                    <li key={it.id} className="flex justify-between gap-2">
                      <span className="min-w-0 flex-1 text-slate-700">{it.product_name} · {it.quantity} {it.unit} × {formatFCFA(unitPrice)}</span>
                      <span className="font-bold text-slate-800">{formatFCFA(lineTotal)}</span>
                    </li>
                  );
                })()
              ))}
            </ul>
          </div>

          <div className="space-y-1 border-t border-dashed border-slate-300 pt-2 text-sm">
            <Row label="Total" value={formatFCFA(sale.total)} />
            <Row label="Payé" value={formatFCFA(sale.amount_received)} />
            {sale.balance_due > 0 && <Row label="Reste à payer" value={formatFCFA(sale.balance_due)} />}
          </div>

          {sale.balance_due > 0 && !isCancelled && !paymentJustRecorded && (
            <div>
              <button
                type="button"
                onClick={() => { setError(null); setPaymentAmount(''); setPaymentNote(''); setPaymentDialogOpen(true); }}
                className="w-full rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white shadow-sm hover:bg-red-700"
              >
                Encaisser un paiement
              </button>
            </div>
          )}

          {/* Cancel (gerant only) */}
          {allowCancel && isGerant && !isCancelled && (
            <div>
              {!showCancel ? (
                <button type="button" onClick={() => setShowCancel(true)} className="w-full rounded-xl bg-red-50 px-4 py-2.5 text-sm font-bold text-red-700 ring-1 ring-red-200 hover:bg-red-100">
                  Annuler la vente
                </button>
              ) : (
                <div className="rounded-xl bg-red-50 p-3 ring-1 ring-red-200">
                  <p className="mb-2 text-xs font-bold text-red-800">Confirmer l'annulation ? Le stock sera remis.</p>
                  <input value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Motif (facultatif)" className="w-full rounded-lg border border-red-300 px-3 py-2 text-sm outline-none focus:border-red-400" />
                  <div className="mt-2 flex gap-2">
                    <button type="button" onClick={() => setShowCancel(false)} className="flex-1 rounded-lg bg-white px-3 py-2 text-sm font-bold text-slate-700 ring-1 ring-slate-200">Retour</button>
                    <button type="button" disabled={cancelling} onClick={handleCancel} className="flex-1 rounded-lg bg-red-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-50">
                      {cancelling ? <Loader2 size={16} className="animate-spin" /> : 'Confirmer'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {error && !paymentDialogOpen && <p className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700 ring-1 ring-red-200">{error}</p>}
        </div>
      </div>
      {paymentDialogOpen && (
        <div className="fixed inset-0 z-[60] flex flex-col justify-end sm:items-center sm:justify-center" role="dialog" aria-modal="true" aria-labelledby="payment-title">
          <button
            type="button"
            className="absolute inset-0 bg-slate-900/50"
            onClick={() => { if (!recordingPayment) setPaymentDialogOpen(false); }}
            aria-label="Fermer"
          />
          <form
            onSubmit={(event) => { event.preventDefault(); void handleRecordPayment(); }}
            className="relative z-10 w-full max-w-md space-y-3 rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl"
          >
            <div className="flex items-center justify-between">
              <h2 id="payment-title" className="text-lg font-extrabold text-slate-800">Encaisser un paiement</h2>
              <button
                type="button"
                onClick={() => { if (!recordingPayment) setPaymentDialogOpen(false); }}
                disabled={recordingPayment}
                className="rounded-full p-2 text-slate-400 hover:bg-slate-100 disabled:opacity-50"
                aria-label="Fermer"
              >
                <X size={20} />
              </button>
            </div>
            <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-red-800">
              Reste à payer : {formatFCFA(sale.balance_due)}
            </p>
            <label className="block">
              <span className="mb-1 block text-xs font-bold text-slate-600">Montant reçu</span>
              <span className="flex items-center rounded-lg border border-slate-200 bg-white">
                <input
                  autoFocus
                  value={paymentAmount}
                  onChange={(event) => setPaymentAmount(event.target.value.replace(/\D/g, ''))}
                  inputMode="numeric"
                  placeholder="0"
                  className="min-w-0 flex-1 rounded-l-lg bg-transparent px-3 py-2.5 text-sm outline-none"
                />
                <span className="px-3 text-xs font-bold text-slate-500">F</span>
              </span>
            </label>
            <input
              value={paymentNote}
              onChange={(event) => setPaymentNote(event.target.value)}
              placeholder="Note (facultatif)"
              className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-slate-400"
            />
            {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}
            <button type="submit" disabled={recordingPayment} className="w-full rounded-xl bg-green-600 px-3 py-3 text-sm font-bold text-white disabled:opacity-50">
              {recordingPayment ? 'Enregistrement…' : 'Enregistrer l’encaissement'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <span className="text-slate-600">{label}</span>
      <span className="text-slate-800">{value}</span>
    </div>
  );
}
