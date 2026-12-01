import { useMemo, useState } from 'react';
import type { Product } from '@/types';
import { ProductCard } from '@/components/ProductCard';
import { ProductStockDetailSheet } from '@/components/ProductStockDetailSheet';
import { STOCK_KINDS, productsOfKind, type StockKind } from '@/components/StockList';
import { classNames, vibrate } from '@/lib/format';
import { usePullToRefresh, PullToRefreshBar } from '@/lib/usePullToRefresh';
import { ChevronLeft, Pencil, Plus, Search } from 'lucide-react';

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
            <Plus size={18} /><span className="hidden sm:inline">Nouveau produit</span><span className="sm:hidden">Nouveau</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {STOCK_KINDS.map((item) => {
          const Icon = item.icon;
          const active = kind === item.kind;
          return (
            <button key={item.kind} type="button" onClick={() => { vibrate(15); setKind(item.kind); }} className={classNames('flex min-w-0 items-center gap-2 rounded-2xl px-3 py-3 text-left ring-1 transition', active ? `${item.wrap} ring-2` : 'bg-white text-slate-600 ring-slate-200')}>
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
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
          {filtered.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              onSelect={setSelectedProduct}
              onEdit={onEdit}
              onDelete={onDelete}
              canEdit={canEditCatalog}
              onDenied={() => onNotify('Demande au boss de t’autoriser avant d’effectuer cette action')}
              editMode={editMode}
            />
          ))}
        </div>
      )}

      {selectedProduct && (
        <ProductStockDetailSheet key={selectedProduct.id} product={selectedProduct} storeId={storeId} onClose={() => setSelectedProduct(null)} />
      )}
    </div>
  );
}
