import { useMemo, useState } from 'react';
import type { Product } from '@/types';
import { ProductStockDetailSheet } from '@/components/ProductStockDetailSheet';
import { ProductImage } from '@/components/ProductImage';
import { STOCK_KINDS, productsOfKind, type StockKind } from '@/components/StockList';
import { classNames, formatFCFA, formatQty, vibrate } from '@/lib/format';
import { pricesOf, STOCK_DOT, STOCK_LABEL, stockState } from '@/lib/product';
import { usePullToRefresh, PullToRefreshBar } from '@/lib/usePullToRefresh';
import { ChevronLeft, Pencil, Plus, Search, Trash2 } from 'lucide-react';

interface Props {
  products: Product[];
  storeId: string | null;
  canEditCatalog: boolean;
  canAddProducts: boolean;
  onEdit: (product: Product) => void;
  onDelete: (product: Product) => void;
  onNewProduct: () => void;
  onNotify: (message: string) => void;
  onRefresh: () => void | Promise<void>;
  onBack: () => void;
}

export function StockPage({
  products, storeId, canEditCatalog, canAddProducts, onEdit, onDelete,
  onNewProduct, onNotify, onRefresh, onBack,
}: Props) {
  const [kind, setKind] = useState<StockKind>('ok');
  const [query, setQuery] = useState('');
  const [editMode, setEditMode] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const pull = usePullToRefresh(onRefresh);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return productsOfKind(products, kind).filter((product) => !needle || product.name.toLowerCase().includes(needle));
  }, [products, kind, query]);

  return (
    <div className="space-y-4">
      <PullToRefreshBar distance={pull.distance} refreshing={pull.refreshing} />
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <button type="button" onClick={onBack} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-slate-600 ring-1 ring-slate-200" aria-label="Retour">
            <ChevronLeft size={22} />
          </button>
          <h1 className="text-2xl font-extrabold text-slate-800">Stock</h1>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" onClick={() => setEditMode((value) => !value)} aria-pressed={editMode} aria-label="Modifier les produits" className={classNames('flex h-9 w-9 items-center justify-center rounded-xl ring-1', editMode ? 'bg-slate-800 text-white ring-transparent' : 'bg-white text-slate-600 ring-slate-200')}>
            <Pencil size={17} />
          </button>
          <button type="button" onClick={() => (canAddProducts ? onNewProduct() : onNotify('Demande au boss de t’autoriser avant d’effectuer cette action'))} className="flex items-center gap-1 rounded-xl bg-violet-600 px-3 py-2 text-sm font-bold text-white">
            <Plus size={18} /><span className="hidden sm:inline">Nouveau produit</span><span className="sm:hidden">Nouveau produit</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {STOCK_KINDS.map((item) => {
          const Icon = item.icon;
          const active = kind === item.kind;
          return (
            <button key={item.kind} type="button" onClick={() => { vibrate(15); setKind(item.kind); }} className={classNames('flex min-w-0 items-center gap-2 rounded-2xl px-3 py-3 text-left ring-1 transition', active ? `${item.solid} text-white ring-2 ring-offset-1` : item.kind === 'ok' ? 'bg-green-50 text-green-800 ring-green-200 hover:bg-green-100' : 'bg-red-50 text-red-800 ring-red-200 hover:bg-red-100')}>
              <Icon size={18} className="shrink-0" />
              <span className="min-w-0 flex-1 text-xs font-extrabold sm:text-sm">{item.kind === 'ok' ? 'Produits disponibles' : 'Produits épuisés'}</span>
              <span className="shrink-0 text-sm font-extrabold">{productsOfKind(products, item.kind).length}</span>
            </button>
          );
        })}
      </div>

      <label className="relative block max-w-xl">
        <Search className="absolute left-3 top-3 text-slate-400" size={18} />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Rechercher un produit…" inputMode="search" className="w-full rounded-2xl border border-slate-200 bg-white py-3 pl-10 pr-3 text-sm outline-none focus:border-blue-400" />
      </label>

      {filtered.length === 0 ? (
        <p className="rounded-2xl bg-white p-8 text-center text-sm text-slate-500 ring-1 ring-slate-200">Aucun produit dans cette liste.</p>
      ) : (
        <ul className="space-y-2">
          {filtered.map((product) => {
            const { gros, detail } = pricesOf(product);
            const stock = stockState(product);
            return (
              <li key={product.id} className="flex items-center gap-2 rounded-2xl bg-white p-2 ring-1 ring-slate-200">
                <button
                  type="button"
                  onClick={() => { if (!editMode) setSelectedProduct(product); }}
                  disabled={editMode}
                  className={classNames('flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left', !editMode && 'hover:bg-slate-50')}
                >
                  <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-slate-100 ring-1 ring-slate-200">
                    <ProductImage
                      product={product}
                      iconSize={24}
                      rounded="xl"
                      className="flex h-full w-full items-center justify-center"
                      imgClassName="h-full w-full object-contain"
                      sizes="48px"
                    />
                    <span className={classNames('absolute right-0.5 top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white', STOCK_DOT[stock])} title={STOCK_LABEL[stock]} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-slate-800">{product.name}</span>
                    <span className="block truncate text-xs font-semibold text-slate-500">Stock : {formatQty(product.stock_qty ?? 0)}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    {gros > 0 && <span className="block text-xs font-bold text-slate-600">Gros {formatFCFA(gros)}</span>}
                    {detail > 0 && <span className="block text-xs font-bold text-slate-600">Détail {formatFCFA(detail)}</span>}
                  </span>
                </button>
                {editMode && (
                  <>
                    <button
                      type="button"
                      onClick={() => (canEditCatalog ? onEdit(product) : onNotify('Demande au boss de t’autoriser avant d’effectuer cette action'))}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-50 text-slate-700 ring-1 ring-slate-200"
                      aria-label="Modifier le produit"
                    >
                      <Pencil size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={() => (canEditCatalog ? onDelete(product) : onNotify('Demande au boss de t’autoriser avant d’effectuer cette action'))}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600 ring-1 ring-red-200"
                      aria-label="Supprimer le produit"
                    >
                      <Trash2 size={16} />
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {selectedProduct && (
        <ProductStockDetailSheet key={selectedProduct.id} product={selectedProduct} storeId={storeId} onClose={() => setSelectedProduct(null)} />
      )}
    </div>
  );
}
