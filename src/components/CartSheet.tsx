import { useEffect, useState } from 'react';
import type { CartLine } from '@/types';
import { classNames, formatFCFA, formatQty, vibrate, playBeep } from '@/lib/format';
import { colorOf } from '@/lib/colors';
import { unitLabel } from '@/lib/product';
import { ProductImage } from './ProductImage';
import { X, Trash2, ShoppingCart, Check, ChevronLeft, Loader2, UserRound, Phone, StickyNote, Coins } from 'lucide-react';

interface Props {
  open: boolean;
  lines: CartLine[];
  total: number;
  processing: boolean;
  error: string | null;
  allowCredits: boolean;
  onClose: () => void;
  onRemove: (key: string) => void;
  onSetQuantity: (key: string, quantity: number) => void;
  onConfirm: (details: {
    finalTotal: number;
    isCredit: boolean;
    customerName: string | null;
    customerPhone: string | null;
    note: string | null;
    advanceAmount: number;
  }) => void;
  onContinueShopping: () => void;
}

export function CartSheet({
  open, lines, total, processing, error, allowCredits, onClose,
  onRemove, onSetQuantity, onConfirm, onContinueShopping,
}: Props) {
  const [adjustingTotal, setAdjustingTotal] = useState(false);
  const [finalTotal, setFinalTotal] = useState(total);
  const [paymentMode, setPaymentMode] = useState<'paid' | 'credit'>('paid');
  const [creditDialogOpen, setCreditDialogOpen] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [note, setNote] = useState('');
  const [advanceAmount, setAdvanceAmount] = useState('');
  const [creditError, setCreditError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setPaymentMode('paid');
      setCreditDialogOpen(false);
      setAdjustingTotal(false);
      setCustomerName('');
      setCustomerPhone('');
      setNote('');
      setAdvanceAmount('');
      setCreditError(null);
      return;
    }
    setFinalTotal(total);
    setAdjustingTotal(false);
    setPaymentMode('paid');
    setAdvanceAmount('');
  }, [open, total]);

  useEffect(() => {
    if (!allowCredits && paymentMode === 'credit') setPaymentMode('paid');
  }, [allowCredits, paymentMode]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end sm:items-center sm:justify-center">
      <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" onClick={processing ? undefined : onClose} aria-hidden />
      <div className="relative z-10 flex max-h-[92vh] w-full max-w-md flex-col rounded-t-3xl bg-white shadow-2xl sm:max-w-lg sm:rounded-3xl">
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3 py-3">
          <button
            type="button"
            onClick={onClose}
            disabled={processing}
            className="flex shrink-0 items-center gap-1 rounded-xl px-2 py-1.5 text-sm font-bold text-slate-600 hover:bg-slate-100"
          >
            <ChevronLeft size={20} /> Retour
          </button>
          <div className="flex min-w-0 flex-1 items-center justify-center gap-2">
            <ShoppingCart className="text-orange-600" size={22} />
            <h2 className="text-base font-extrabold text-slate-800">Panier</h2>
            <span className="rounded-full bg-orange-100 px-2 py-0.5 text-xs font-bold text-orange-700">
              {lines.length} article{lines.length > 1 ? 's' : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={processing}
            className="rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Fermer le panier"
          >
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3">
          {lines.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
              <div className="rounded-full bg-slate-100 p-4">
                <ShoppingCart className="text-slate-400" size={32} />
              </div>
              <p className="text-sm text-slate-500">Votre panier est vide.</p>
              <button
                type="button"
                onClick={onContinueShopping}
                className="rounded-xl bg-blue-500 px-4 py-2 text-sm font-bold text-white hover:bg-blue-600"
              >
                Continuer la vente
              </button>
            </div>
          ) : (
            <ul className="space-y-2">
              {lines.map((l) => {
                const c = colorOf(l.product.category?.color);
                return (
                  <li
                    key={l.key}
                    className="flex items-center gap-3 rounded-2xl bg-slate-50 p-2.5 ring-1 ring-slate-100"
                  >
                    {/* Photo du produit si elle existe, sinon icône de la catégorie. */}
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white ring-1 ring-slate-200">
                      <ProductImage
                        product={l.product}
                        iconSize={24}
                        rounded="xl"
                        className="flex h-full w-full items-center justify-center"
                        imgClassName="h-full w-full object-contain"
                        sizes="44px"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-slate-800">{l.product.name}</p>
                      <p className="text-xs text-slate-500">
                        {formatFCFA(l.price)} / {unitLabel(l.unit)}
                      </p>
                      <div className="mt-1.5 flex items-center gap-2">
                        <span className="text-xs font-semibold text-slate-600">Quantité : {formatQty(l.quantity)}</span>
                        <div className="ml-auto flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onSetQuantity(l.key, Math.max(0, l.quantity - 1))}
                            className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700 ring-1 ring-slate-200 active:scale-90"
                            aria-label="Diminuer la quantité"
                          >
                            −
                          </button>
                          <button
                            type="button"
                            onClick={() => onSetQuantity(l.key, l.quantity + 1)}
                            className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700 ring-1 ring-slate-200 active:scale-90"
                            aria-label="Augmenter la quantité"
                          >
                            +
                          </button>
                        <button
                          type="button"
                          onClick={() => { vibrate([20]); playBeep(false); onRemove(l.key); }}
                          className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-50 text-red-600 ring-1 ring-red-100 active:scale-90"
                          aria-label="Retirer"
                        >
                          <Trash2 size={16} />
                        </button>
                        </div>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className={classNames('text-sm font-extrabold', c.textStrong)}>
                        {formatFCFA(l.price * l.quantity)}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {lines.length > 0 && (
          <div className="border-t border-slate-100 px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-600">Total</span>
              <span className="text-xl font-extrabold text-slate-900">{formatFCFA(total)}</span>
            </div>
            {!adjustingTotal ? (
              <button
                type="button"
                onClick={() => { setFinalTotal(total); setAdjustingTotal(true); }}
                className="mb-2 w-full rounded-full bg-violet-100 px-3 py-2 text-xs font-extrabold whitespace-nowrap text-violet-800 ring-1 ring-violet-200 hover:bg-violet-200 sm:text-sm"
              >
                Effectuer une réduction
              </button>
            ) : (
              <div className="mb-2 flex h-9 items-center justify-between gap-2 rounded-full bg-violet-50 px-1 ring-1 ring-violet-200">
                <button type="button" onClick={() => setFinalTotal((value) => Math.max(0, value - 500))} aria-label="Réduire le total de 500 F" className="flex h-7 w-8 shrink-0 items-center justify-center rounded-full bg-violet-400 font-extrabold text-white">−</button>
                <label className="flex min-w-0 flex-1 items-center justify-center gap-1">
                  <span className="sr-only">Prix de vente final</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={total}
                    step={1}
                    value={String(finalTotal)}
                    onChange={(event) => {
                      const raw = event.target.value;
                      if (raw === '') {
                        setFinalTotal(0);
                        return;
                      }
                      const numeric = Number(raw);
                      if (Number.isFinite(numeric)) {
                        setFinalTotal(Math.max(0, Math.min(total, Math.round(numeric))));
                      }
                    }}
                    className="w-full min-w-0 bg-transparent text-center text-sm font-extrabold text-slate-800 outline-none"
                  />
                  <span className="shrink-0 text-xs font-bold text-slate-500">F</span>
                </label>
                <button type="button" onClick={() => setFinalTotal((value) => Math.min(total, value + 500))} aria-label="Augmenter le total de 500 F" className="flex h-7 w-8 shrink-0 items-center justify-center rounded-full bg-violet-400 font-extrabold text-white">+</button>
              </div>
            )}
            {allowCredits && (
              <div className="mb-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={finalTotal <= 0 || paymentMode === 'credit'}
                  onClick={() => { setCreditError(null); setCreditDialogOpen(true); }}
                  className={classNames('rounded-xl px-2 py-2 text-xs font-extrabold sm:text-sm disabled:cursor-not-allowed disabled:opacity-50 disabled:bg-slate-300 disabled:text-slate-600', paymentMode === 'credit' ? 'bg-red-600 text-white' : 'bg-red-50 text-red-700 ring-1 ring-red-200')}
                >
                  À crédit
                </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMode('paid')}
                    disabled={paymentMode === 'credit'}
                    className={classNames('rounded-xl px-2 py-2 text-xs font-extrabold sm:text-sm disabled:cursor-not-allowed disabled:opacity-50 disabled:bg-slate-300 disabled:text-slate-600', paymentMode === 'paid' ? 'bg-green-600 text-white' : 'bg-green-50 text-green-700 ring-1 ring-green-200')}
                  >
                    Tout payé
                  </button>
              </div>
            )}
            {paymentMode === 'credit' && (
              <p className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                Vente à crédit pour {customerName} · {customerPhone}
              </p>
            )}
            {error && (
              <p role="alert" className="mb-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700 ring-1 ring-red-200">
                {error}
              </p>
            )}
            <div className={classNames('border-t border-slate-100 pt-3', !allowCredits && 'mt-2')}>
              <button
                type="button"
                onClick={() => onConfirm({
                  finalTotal,
                  isCredit: paymentMode === 'credit',
                  customerName: paymentMode === 'credit' ? customerName : null,
                  customerPhone: paymentMode === 'credit' ? customerPhone : null,
                  note: paymentMode === 'credit' ? note || null : null,
                  advanceAmount: paymentMode === 'credit' ? Number(advanceAmount) || 0 : finalTotal,
                })}
                disabled={processing || lines.length === 0}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-green-500 to-green-600 px-4 py-3.5 text-base font-bold text-white shadow-lg shadow-green-500/20 transition hover:opacity-95 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {processing ? <Loader2 size={20} className="animate-spin" /> : <Check size={20} />}
                {processing ? 'Enregistrement…' : 'Confirmer la vente'}
              </button>
            </div>
          </div>
        )}
      </div>
      {creditDialogOpen && (
        <div className="fixed inset-0 z-[60] flex flex-col justify-end sm:items-center sm:justify-center" role="dialog" aria-modal="true" aria-labelledby="credit-title">
          <button type="button" className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" onClick={() => setCreditDialogOpen(false)} aria-label="Fermer" />
          <div className="relative z-10 w-full max-w-md rounded-t-3xl bg-slate-100 p-5 shadow-2xl sm:rounded-3xl">
            <div className="flex items-center justify-between">
              <h2 id="credit-title" className="text-lg font-extrabold text-slate-800">Informations du client</h2>
              <button type="button" onClick={() => setCreditDialogOpen(false)} className="rounded-full p-2 text-slate-400 hover:bg-slate-100" aria-label="Fermer"><X size={20} /></button>
            </div>
            <label className="mt-4 block">
              <span className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-600">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-500 text-white"><UserRound size={16} /></span>
                Nom du client
              </span>
              <input value={customerName} onChange={(event) => setCustomerName(event.target.value)} className="w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm text-slate-800 outline-none focus:border-orange-400" />
            </label>
            <label className="mt-3 block">
              <span className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-600">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-500 text-white"><Phone size={16} /></span>
                Numéro de téléphone
              </span>
              <input value={customerPhone} onChange={(event) => setCustomerPhone(event.target.value)} inputMode="tel" className="w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm text-slate-800 outline-none focus:border-orange-400" />
            </label>
            <label className="mt-3 block">
              <span className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-600">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-500 text-white"><Coins size={16} /></span>
                Avance versée (facultatif)
              </span>
              <span className="flex items-center rounded-xl border border-slate-300 bg-white">
                <input
                  value={advanceAmount}
                  onChange={(event) => setAdvanceAmount(event.target.value.replace(/\D/g, ''))}
                  inputMode="numeric"
                  placeholder="0"
                  className="min-w-0 flex-1 rounded-l-xl bg-transparent px-3 py-3 text-sm outline-none"
                />
                <span className="px-3 text-xs font-bold text-slate-500">F</span>
              </span>
              <span className="mt-1 block text-xs text-slate-500">Reste à payer : {formatFCFA(Math.max(0, finalTotal - (Number(advanceAmount) || 0)))}</span>
            </label>
            <label className="mt-3 block">
              <span className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-600">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-500 text-white"><StickyNote size={16} /></span>
                Note (facultatif)
              </span>
              <input value={note} onChange={(event) => setNote(event.target.value)} className="w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm text-slate-800 outline-none focus:border-orange-400" />
            </label>
            {creditError && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{creditError}</p>}
            <button
              type="button"
              onClick={() => {
                if (!customerName.trim() || !customerPhone.trim()) {
                  setCreditError('Le nom et le numéro du client sont obligatoires.');
                  return;
                }
                const advance = advanceAmount === '' ? 0 : Number(advanceAmount);
                if (!Number.isFinite(advance) || advance < 0 || advance > finalTotal) {
                  setCreditError('L’avance doit être comprise entre 0 et le montant de la vente.');
                  return;
                }
                setPaymentMode('credit');
                setCreditDialogOpen(false);
              }}
              className="mt-4 w-full rounded-2xl bg-red-600 px-4 py-3.5 text-base font-bold text-white"
            >
              Valider les informations
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
