import { useEffect, useState } from 'react';
import type { Product, SoldStockTotals } from '@/types';
import { fetchSoldStockTotals } from '@/lib/supabase';
import { formatFCFA, formatQty, vibrate } from '@/lib/format';
import { isDetailUnit, isGrosUnit, pricesOf, UNIT_DETAIL, UNIT_GROS } from '@/lib/product';
import { userMessage } from '@/lib/errors';
import { ChevronLeft, Loader2, X } from 'lucide-react';
import { ProductImage } from './ProductImage';

interface Props {
  product: Product;
  storeId: string | null;
  onClose: () => void;
}

export function ProductStockDetailSheet({ product: initialProduct, storeId, onClose }: Props) {
  const [product, setProduct] = useState(initialProduct);
  const [sold, setSold] = useState<SoldStockTotals>({ quantity: 0, value: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setProduct(initialProduct);
    setLoading(true);
    setError(null);

    fetchSoldStockTotals(storeId, initialProduct.id)
      .then((totals) => {
        if (!active) return;
        setSold(totals);
      })
      .catch((cause: unknown) => {
        if (active) setError(userMessage(cause));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [initialProduct, storeId]);

  const { gros, detail } = pricesOf(product);
  const currentStock = Number(product.stock_qty);
  const detailUnit = product.sale_units?.find((unit) => isDetailUnit(unit.unit));
  const grosUnit = product.sale_units?.find((unit) => isGrosUnit(unit.unit));
  const valuationUnit = detailUnit && detailUnit.price > 0
    ? detailUnit
    : grosUnit && grosUnit.price > 0
      ? grosUnit
      : null;
  const stockUnitPrice = valuationUnit && valuationUnit.factor_to_stock > 0
    ? valuationUnit.price / valuationUnit.factor_to_stock
    : null;
  const stockValue = (quantity: number) => (
    stockUnitPrice != null && Number.isFinite(quantity) ? formatFCFA(quantity * stockUnitPrice) : '—'
  );

  return (
    <div
      className="fixed inset-0 z-[60] flex flex-col justify-end sm:items-center sm:justify-center"
      role="dialog"
      aria-modal="true"
      aria-label={`Fiche de stock de ${product.name}`}
    >
      <button
        type="button"
        className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
        onClick={onClose}
        aria-label="Fermer la fiche produit"
      />
      <div className="relative z-10 flex max-h-[92vh] w-full max-w-lg flex-col rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-3 py-3">
          <button
            type="button"
            onClick={() => { vibrate(15); onClose(); }}
            className="flex items-center gap-1 rounded-xl px-2 py-1.5 text-sm font-bold text-slate-600 hover:bg-slate-100"
          >
            <ChevronLeft size={20} /> Retour à la liste
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Fermer"
          >
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4">
          <div className="flex items-center gap-4">
            <div className="h-20 w-20 shrink-0 overflow-hidden rounded-2xl bg-slate-50 ring-1 ring-slate-200">
              <ProductImage
                product={product}
                iconSize={40}
                rounded="xl"
                className="flex h-full w-full items-center justify-center"
                imgClassName="h-full w-full object-contain"
                sizes="80px"
              />
            </div>
            <div className="min-w-0">
              <h2 className="break-words text-lg font-extrabold text-slate-900">{product.name}</h2>
              {gros > 0 && (
                <p className="mt-1 text-sm font-semibold text-slate-600">
                  {UNIT_GROS} : {formatFCFA(gros)}
                </p>
              )}
              {detail > 0 && (
                <p className="text-sm font-semibold text-slate-600">
                  {UNIT_DETAIL} : {formatFCFA(detail)}
                </p>
              )}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-green-50 p-3 ring-1 ring-green-100">
              <p className="text-xs font-semibold text-green-700">Stock vendu</p>
              <p className="mt-1 text-xl font-extrabold text-green-900">
                {formatQty(sold.quantity)}
              </p>
              <p className="mt-0.5 text-sm font-bold text-green-800">
                {formatFCFA(sold.value)}
              </p>
            </div>
            <div className="rounded-2xl bg-blue-50 p-3 ring-1 ring-blue-100">
              <p className="text-xs font-semibold text-blue-700">Stock restant</p>
              <p className="mt-1 text-xl font-extrabold text-blue-900">
                {Number.isFinite(currentStock) ? formatQty(currentStock) : '—'}
              </p>
              <p className="mt-0.5 text-sm font-bold text-blue-800">
                {Number.isFinite(currentStock) ? stockValue(currentStock) : '—'}
              </p>
            </div>
          </div>

          {error && (
            <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700 ring-1 ring-red-200">
              {error}
            </p>
          )}
          {loading && (
            <div className="flex items-center justify-center gap-2 py-4 text-sm font-semibold text-slate-500">
              <Loader2 size={18} className="animate-spin" /> Chargement du stock…
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
