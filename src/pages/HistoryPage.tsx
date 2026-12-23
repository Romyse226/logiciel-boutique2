import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Expense, Product, Sale, SalePayment, StockMovement } from '@/types';
import {
  fetchSales, fetchSaleWithItems, fetchStockMovements, cancelSale, fetchExpenses, fetchSalePayments, recordSalePayment, type Actor,
} from '@/lib/supabase';
import type { RegisterSaleInput } from '@/lib/supabase';
import type { PendingOperation } from '@/types';
import { classNames, formatFCFA, formatQty, formatDateTime } from '@/lib/format';
import { isDetailUnit, isGrosUnit } from '@/lib/product';
import { userMessage } from '@/lib/errors';
import { usePullToRefresh, PullToRefreshBar } from '@/lib/usePullToRefresh';
import { SaleDetailSheet } from '@/components/SaleDetailSheet';
import { SkeletonRow } from '@/components/Skeleton';
import {
  Check, X, Eye, EyeOff, ChevronRight, ChevronLeft, FileText, Package, Search,
  ArrowDownCircle, ArrowUpCircle, RotateCcw, ShoppingCart, History, Wallet, Receipt,
} from 'lucide-react';

type TabId = 'sales' | 'stock' | 'expenses';

interface Props {
  supabaseOnline: boolean;
  onBack: () => void;
  isGerant: boolean;
  creditSalesEnabled: boolean;
  actor: Actor;
  userName: string;
  products: Product[];
  pendingOperations: PendingOperation[];
  /** Tirer vers le bas : synchronise les opérations en attente puis recharge. */
  onRefresh?: () => void | Promise<void>;
}

const REASON_META: Record<string, { label: string; icon: typeof ArrowDownCircle; color: string }> = {
  arrival:      { label: 'Arrivage de stock',   icon: ArrowDownCircle, color: 'text-green-700 bg-green-100' },
  sale:         { label: 'Vente',               icon: ShoppingCart,    color: 'text-blue-700 bg-blue-100' },
  cancellation: { label: 'Annulation',          icon: RotateCcw,       color: 'text-red-700 bg-red-100' },
  adjustment:   { label: 'Modification de stock', icon: ArrowUpCircle, color: 'text-amber-700 bg-amber-100' },
};

function historySalesKey(actorId: string): string {
  return `quincaillerie.historySales.${actorId}`;
}

function readHistorySales(actorId: string): Sale[] {
  try {
    const raw = localStorage.getItem(historySalesKey(actorId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed as Sale[] : [];
  } catch {
    return [];
  }
}

function pendingSale(operation: PendingOperation): Sale | null {
  if (operation.type !== 'sale') return null;
  const payload = operation.payload as RegisterSaleInput;
  if (!payload.idempotencyKey || !Array.isArray(payload.items) || payload.items.length === 0) return null;
  const listTotal = payload.items.reduce((sum, item) => sum + item.unit_price * item.quantity, 0);
  const total = payload.finalTotal ?? listTotal;
  const received = payload.amountReceived ?? total;
  const balance = Math.max(0, total - received);
  return {
    id: `offline-${operation.id}`,
    idempotency_key: payload.idempotencyKey,
    reference: `Hors ligne · ${new Date(operation.createdAt).toLocaleString('fr-FR')}`,
    total,
    list_total: listTotal,
    amount_received: received,
    balance_due: balance,
    status: balance > 0 ? 'partial' : 'paid',
    customer_name: payload.customerName ?? null,
    customer_phone: payload.customerPhone ?? null,
    note: payload.note ?? null,
    created_at: new Date(operation.createdAt).toISOString(),
    created_by: payload.createdBy ?? null,
    cancelled_at: null,
    cancelled_by: null,
    cancel_reason: null,
    sale_items: payload.items.map((item, index) => ({
      id: `${operation.id}-${index}`,
      product_id: item.product_id,
      product_name: item.product_name ?? 'Produit',
      unit: item.unit,
      quantity: item.quantity,
      unit_price: item.unit_price,
      base_unit_price: item.unit_price,
      line_total: Math.round(item.unit_price * item.quantity * total / (listTotal || 1) * 100) / 100,
      factor_to_stock: 1,
      stock_decrement: item.quantity,
      purchase_unit_cost: null,
      restocked: false,
    })),
  };
}

function searchText(value: string): string {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

export function HistoryPage({ supabaseOnline, isGerant, actor, userName, products, pendingOperations, onRefresh, onBack }: Props) {
  /** null = aucune sélection : toute l'activité est affichée, du plus récent au plus ancien. */
  const [tab, setTab] = useState<TabId | null>(null);
  const [hideAmounts, setHideAmounts] = useState(false);

  const [sales, setSales] = useState<Sale[]>(() => actor.id ? readHistorySales(actor.id) : []);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [payments, setPayments] = useState<SalePayment[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [remoteLoaded, setRemoteLoaded] = useState(false);

  const [openSale, setOpenSale] = useState<Sale | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [allowCancelSale, setAllowCancelSale] = useState(true);
  const [genericDetail, setGenericDetail] = useState<{
    title: string;
    subtitle: string;
    date: string;
    actor: string;
    note?: string | null;
    lines?: Array<{ label: string; value: string }>;
  } | null>(null);
  const pendingSaleIds = useMemo(
    () => new Set(pendingOperations.filter((operation) => operation.type === 'sale').map((operation) => operation.id)),
    [pendingOperations],
  );
  const previousPendingSaleIds = useRef(pendingSaleIds);

  const load = useCallback(async () => {
    if (!supabaseOnline) { setLoading(false); return; }
    setLoading(true); setError(null);
    try {
      const s = await fetchSales(100);
      setSales(s);
      setRemoteLoaded(true);
      const [m, e, p] = await Promise.all([
        fetchStockMovements(undefined, 0), fetchExpenses(), fetchSalePayments(),
      ]);
      setMovements(m); setExpenses(e); setPayments(p);
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setLoading(false);
    }
  }, [supabaseOnline]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const synced = [...previousPendingSaleIds.current].some((id) => !pendingSaleIds.has(id));
    previousPendingSaleIds.current = pendingSaleIds;
    if (synced && supabaseOnline) void load();
  }, [load, pendingSaleIds, supabaseOnline]);
  useEffect(() => {
    if (!remoteLoaded || !actor.id) return;
    try {
      localStorage.setItem(historySalesKey(actor.id), JSON.stringify(sales));
    } catch (e) {
      setError(userMessage(e));
    }
  }, [actor.id, remoteLoaded, sales]);

  const allSales = useMemo(() => {
    const pending = pendingOperations.map(pendingSale).filter((sale): sale is Sale => sale !== null);
    const keys = new Set(sales.map((sale) => sale.idempotency_key).filter((key): key is string => !!key));
    return [...pending.filter((sale) => !sale.idempotency_key || !keys.has(sale.idempotency_key)), ...sales]
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [pendingOperations, sales]);

  const pull = usePullToRefresh(async () => {
    await onRefresh?.();
    await load();
  });

  const fmt = (n: number) => (hideAmounts ? '•••• F' : formatFCFA(n));

  /** Tous les mouvements réels déjà enregistrés par les opérations stock. */
  const stockMovements = useMemo(() => {
    const seen = new Set<string>();
    return movements.filter((movement) => {
      if (movement.delta === 0 || seen.has(movement.id)) return false;
      seen.add(movement.id);
      return true;
    });
  }, [movements]);

  type StockFeedEntry =
    | { kind: 'movement'; at: string; id: string; movement: StockMovement };

  const stockFeed = useMemo<StockFeedEntry[]>(() => [
    ...stockMovements.map((movement) => ({
      kind: 'movement' as const,
      at: movement.created_at,
      id: movement.id,
      movement,
    })),
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()), [stockMovements]);

  /** Valeur globale du stock après chaque mouvement, basée sur la même méthode que l'espace boss. */
  const stockAfterById = useMemo(() => {
    const quantities = new Map<string, number>();
    for (const product of products) {
      const quantity = Number(product.stock_qty);
      quantities.set(product.id, Number.isFinite(quantity) ? quantity : 0);
    }

    const valueOfQuantities = () => products.reduce((total, product) => {
      const quantity = quantities.get(product.id) ?? 0;
      if (!Number.isFinite(quantity) || quantity <= 0) return total;
      const units = product.sale_units ?? [];
      const detail = units.find((unit) => isDetailUnit(unit.unit) && unit.price > 0);
      const gros = units.find((unit) => isGrosUnit(unit.unit) && unit.price > 0);
      const unit = detail ?? gros;
      if (!unit || !Number.isFinite(unit.factor_to_stock) || unit.factor_to_stock <= 0) return total;
      return total + quantity * unit.price / unit.factor_to_stock;
    }, 0);

    const chronological = [...stockFeed].sort((a, b) =>
      a.at.localeCompare(b.at) || a.id.localeCompare(b.id));

    for (const entry of chronological) {
      if (entry.kind === 'movement') {
        const current = quantities.get(entry.movement.product_id) ?? 0;
        quantities.set(
          entry.movement.product_id,
          current - Number(entry.movement.delta),
        );
      }
    }

    const totals = new Map<string, number>();
    for (const entry of chronological) {
      if (entry.kind === 'movement') {
        const current = quantities.get(entry.movement.product_id) ?? 0;
        quantities.set(
          entry.movement.product_id,
          current + Number(entry.movement.delta),
        );
      }
      totals.set(entry.id, valueOfQuantities());
    }
    return totals;
  }, [products, stockFeed]);

  /** Vue par défaut : ventes normales, mouvements hors ventes et dépenses. */
  const feed = useMemo(() => {
    const items: Array<
      | { kind: 'sale'; at: string; sale: Sale }
      | { kind: 'payment'; at: string; payment: SalePayment }
      | { kind: 'stock'; at: string; movement: StockMovement }
      | { kind: 'expense'; at: string; expense: Expense }
    > = [];
    for (const sale of allSales) items.push({ kind: 'sale', at: sale.created_at, sale });
    for (const payment of payments) items.push({ kind: 'payment', at: payment.created_at, payment });
    for (const m of stockMovements) {
      if (m.reason !== 'sale') items.push({ kind: 'stock', at: m.created_at, movement: m });
    }
    for (const expense of expenses) items.push({ kind: 'expense', at: expense.created_at, expense });
    return items.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  }, [allSales, payments, stockMovements, expenses]);

  async function openDetail(id: string, allowCancel = true) {
    setDetailOpen(true);
    setAllowCancelSale(allowCancel);
    const sale = allSales.find((s) => s.id === id) ?? null;
    setOpenSale(sale);
    if (!supabaseOnline || id.startsWith('offline-')) return;
    try {
      const full = await fetchSaleWithItems(id);
      if (full) setOpenSale(full);
    } catch { /* garde l'en-tête */ }
  }

  async function handleCancel(saleId: string, reason: string) {
    const res = await cancelSale(saleId, reason || null, userName, actor);
    if (!res.ok) return { ok: false, error: userMessage(res.error) };
    await load();
    return { ok: true };
  }

  async function handleRecordPayment(saleId: string, amount: number, note: string) {
    const result = await recordSalePayment(saleId, amount, note || null);
    if (!result.ok) return { ok: false, error: result.error ?? 'Le paiement n’a pas été enregistré.' };
    const updated = await fetchSaleWithItems(saleId);
    if (updated) setOpenSale(updated);
    await load();
    setTab(null);
    return { ok: true };
  }

  function productLabel(s: Sale): string {
    const items = s.sale_items ?? [];
    if (items.length === 0) return 'Vente';
    if (items.length === 1) return items[0].product_name;
    return `${items[0].product_name} +${items.length - 1} autres`;
  }

  function renderSale(s: Sale, hideCustomer = false) {
    const cancelled = s.status === 'cancelled' || !!s.cancelled_at;
    const credit = s.status === 'partial' || s.balance_due > 0;
    const listTotal = s.list_total ?? s.total;
    const hasDiscount = !cancelled && listTotal > s.total;
    return (
      <li key={s.id} className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
        <button type="button" onClick={() => openDetail(s.id)} className="flex w-full items-center gap-3 p-3 text-left">
          <span className={classNames('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
            cancelled || credit ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700')}>
            {cancelled ? <X size={20} /> : credit ? <Wallet size={20} /> : <Check size={20} />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-extrabold text-slate-800">{cancelled ? 'Vente annulée' : hasDiscount ? 'Vente avec réduction' : credit ? 'Vente à crédit' : 'Vente effectuée'}</p>
            <p className="truncate text-sm font-semibold text-slate-700">{productLabel(s)}</p>
            <p className="text-xs text-slate-500">{formatDateTime(s.created_at)}</p>
            {!hideCustomer && !credit && !hasDiscount && s.customer_name && <p className="text-xs text-slate-600">Client : {s.customer_name}</p>}
            {credit && <p className="text-xs font-bold text-red-700">Reste à payer : {fmt(s.balance_due)}</p>}
          </div>
          <div className="text-right">
            <p className={classNames('text-sm font-extrabold', cancelled ? 'text-slate-400 line-through' : hasDiscount ? 'text-red-600' : 'text-slate-900')}>{fmt(s.total)}</p>
            {hasDiscount && <p className="text-xs font-bold text-slate-900 line-through">{fmt(listTotal)}</p>}
          </div>
          <ChevronRight className="shrink-0 text-slate-300" size={18} />
        </button>
        <div className="border-t border-slate-100 px-3 py-2">
          <p className="truncate text-sm italic text-slate-800">Effectué par {s.created_by ?? 'Inconnu'}</p>
        </div>
      </li>
    );
  }

  function renderMovement(m: StockMovement, stockFilter = false, latest = false) {
    const meta = REASON_META[m.reason] ?? REASON_META.adjustment;
    const positive = m.delta >= 0;
    const movementNote = (m.note ?? '')
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase();
    const isProductCreation = m.reason === 'adjustment' && movementNote.includes('creation du produit');
    const title = m.reason === 'sale'
      ? (allSales.find((sale) => sale.id === m.sale_id)?.status === 'partial'
          ? 'Vente à crédit'
          : 'Vente effectuée')
      : m.reason === 'cancellation'
        ? 'Annulation de vente'
        : m.reason === 'adjustment'
          ? isProductCreation ? 'Création de produit' : 'Modification de stock'
          : meta.label;
    const note = isProductCreation || movementNote.includes('modification du stock')
      || m.reason === 'cancellation'
      ? null
      : m.note;
    const openMovement = () => {
      if (m.sale_id) {
        void openDetail(m.sale_id, false);
        return;
      }
      setGenericDetail({
        title,
        subtitle: m.product?.name ?? 'Produit',
        date: m.created_at,
        actor: m.created_by ?? 'Inconnu',
        note,
      });
    };
    return (
      <li key={m.id} className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
        <button
          type="button"
          onClick={openMovement}
          className="flex w-full items-center gap-3 p-3 text-left"
        >
          {stockFilter ? (
            <span className={classNames(
              'flex min-w-[4.25rem] shrink-0 items-center justify-center rounded-xl px-2 py-2 text-sm font-extrabold',
              positive ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700',
            )}>
              {positive ? '+' : '−'}{formatQty(Math.abs(m.delta))}
            </span>
          ) : (
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
              {positive
                ? <ArrowUpCircle size={20} />
                : <ArrowDownCircle size={20} />}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-extrabold text-slate-800">{title}</p>
            <p className="truncate text-sm font-semibold text-slate-700">{m.product?.name ?? 'Produit'}</p>
            <p className="text-xs text-slate-500">
              {formatDateTime(m.created_at)}
              {note ? ` · ${note}` : ''}
            </p>
          </div>
          {!stockFilter && (
            <span className={classNames(
              'min-w-[3.25rem] shrink-0 rounded-xl px-2 py-1.5 text-center text-sm font-extrabold',
              positive ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700',
            )}>
              {positive ? '+' : '−'}{formatQty(Math.abs(m.delta))}
            </span>
          )}
          {stockFilter && (
            <div className="shrink-0 text-right">
              <p className={classNames('mt-1 text-[10px] text-slate-500', latest ? 'font-extrabold' : 'font-semibold')}>
                {latest ? 'Stock actuel :' : 'Stock :'}
              </p>
              <p className={classNames('mt-1 rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5 text-sm text-slate-800', latest ? 'font-extrabold' : 'font-semibold')}>
                {fmt(stockAfterById.get(m.id) ?? 0)}
              </p>
            </div>
          )}
        </button>
        <div className="border-t border-slate-100 px-3 py-2">
          <p className="truncate text-sm italic text-slate-800">Effectué par {m.created_by ?? 'Inconnu'}</p>
        </div>
      </li>
    );
  }

  function renderExpense(expense: Expense) {
    return (
      <li key={expense.id} className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
        <button
          type="button"
          onClick={() => setGenericDetail({
            title: `Dépense · ${expense.reason}`,
            subtitle: fmt(expense.amount),
            date: expense.created_at,
            actor: expense.created_by ?? 'Inconnu',
          })}
          className="flex w-full items-center gap-3 p-3 text-left"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-700"><Receipt size={20} /></span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-extrabold text-slate-800">Dépense · {expense.reason}</p>
            <p className="text-xs text-slate-500">{formatDateTime(expense.created_at)}</p>
            <p className="truncate text-sm italic text-slate-800">Effectué par {expense.created_by ?? 'Inconnu'}</p>
          </div>
          <p className="shrink-0 text-sm font-extrabold text-red-700">−{fmt(expense.amount)}</p>
          <ChevronRight className="shrink-0 text-slate-300" size={18} />
        </button>
      </li>
    );
  }

  function renderPayment(payment: SalePayment) {
    const customerName = payment.sale?.customer_name?.trim();
    const remaining = Number(payment.sale?.balance_due ?? 0);
    async function openPaymentDetail() {
      let sale: Sale | null = null;
      if (supabaseOnline) {
        try {
          sale = await fetchSaleWithItems(payment.sale_id);
        } catch {
          sale = null;
        }
      }
      const items = sale?.sale_items ?? [];
      const productName = items.length === 1
        ? items[0].product_name
        : items.length > 1
          ? items.map((item) => item.product_name).join(' · ')
          : 'Produit';
      const total = sale?.list_total ?? sale?.total ?? remaining + payment.amount;
      const balance = sale?.balance_due ?? remaining;
      setGenericDetail({
        title: `Encaissement crédit (${customerName || 'Client inconnu'})`,
        subtitle: productName,
        date: payment.created_at,
        actor: payment.created_by ?? 'Inconnu',
        lines: [
          { label: 'Total :', value: fmt(total) },
          { label: 'Encaissement :', value: fmt(payment.amount) },
          { label: 'Reste à payer :', value: fmt(Math.max(0, balance)) },
        ],
      });
    }
    return (
      <li key={payment.id} className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
        <button
          type="button"
          onClick={() => void openPaymentDetail()}
          className="flex w-full items-center gap-3 p-3 text-left"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-yellow-100 text-yellow-700">
            <Wallet size={20} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-extrabold text-slate-800">Encaissement crédit ({customerName || 'Client inconnu'})</p>
            <p className="text-xs text-slate-500">{formatDateTime(payment.created_at)}</p>
            {remaining > 0 && <p className="text-xs font-bold text-red-700">Reste à payer : {fmt(remaining)}</p>}
          </div>
          <div className="shrink-0 text-right">
            <p className="text-sm font-extrabold text-green-700">+{fmt(payment.amount)}</p>
          </div>
          <ChevronRight className="shrink-0 text-slate-300" size={18} />
        </button>
        <div className="border-t border-slate-100 px-3 py-2">
          <p className="truncate text-sm italic text-slate-800">Effectué par {payment.created_by ?? 'Inconnu'}</p>
        </div>
      </li>
    );
  }

  const TABS: Array<{ id: TabId; label: string; icon: typeof FileText; active: string; idle: string }> = [
    {
      id: 'sales', label: 'Ventes', icon: FileText,
      active: 'bg-green-500 border-green-500 text-white shadow-lg shadow-green-500/30',
      idle: 'bg-green-50 border-green-200 text-green-700 hover:bg-green-100',
    },
    {
      id: 'stock', label: 'Stock', icon: Package,
      active: 'bg-violet-500 border-violet-500 text-white shadow-lg shadow-violet-500/30',
      idle: 'bg-violet-50 border-violet-200 text-violet-700 hover:bg-violet-100',
    },
    {
      id: 'expenses', label: 'Dépenses', icon: Receipt,
      active: 'bg-orange-500 border-orange-500 text-white shadow-lg shadow-orange-500/30',
      idle: 'bg-orange-50 border-orange-200 text-orange-700 hover:bg-orange-100',
    },
  ];

  const searchTerm = searchText(search.trim());
  const compactTerm = searchTerm.replace(/[^\p{L}\p{N}]/gu, '');
  const matches = (...values: Array<string | number | null | undefined>) => {
    if (!searchTerm) return true;
    const text = searchText(values.filter((value) => value != null).join(' '));
    const compactText = text.replace(/[^\p{L}\p{N}]/gu, '');
    return text.includes(searchTerm) || (!!compactTerm && compactText.includes(compactTerm));
  };
  const matchesSale = (sale: Sale) => matches(
    sale.reference, sale.created_by, sale.customer_name, sale.customer_phone,
    sale.total, sale.list_total, sale.status,
    (sale.list_total ?? sale.total) > sale.total ? 'réduction vente avec réduction' : 'vente effectuée',
    ...(sale.sale_items ?? []).map((item) => item.product_name),
  );
  const filteredSales = allSales.filter(matchesSale);
  const filteredStock = stockFeed.filter((entry) => {
    const meta = REASON_META[entry.movement.reason] ?? REASON_META.adjustment;
    return matches(meta.label, entry.movement.product?.name, entry.movement.created_by, entry.movement.note, entry.movement.delta);
  });
  const filteredPayments = payments.filter((payment) => matches(
    'encaissement crédit', payment.sale?.reference, payment.sale?.customer_name,
    payment.created_by, payment.note, payment.amount,
  ));
  const filteredExpenses = expenses.filter((expense) => matches(
    'dépense', expense.reason, expense.created_by, expense.amount,
  ));
  const filteredFeed = feed.filter((item) => {
    if (item.kind === 'sale') return matchesSale(item.sale);
    if (item.kind === 'payment') return matches(
      'encaissement crédit', item.payment.sale?.reference, item.payment.sale?.customer_name,
      item.payment.created_by, item.payment.note, item.payment.amount,
    );
    if (item.kind === 'stock') {
      const meta = REASON_META[item.movement.reason] ?? REASON_META.adjustment;
      return matches(meta.label, item.movement.product?.name, item.movement.created_by, item.movement.note, item.movement.delta);
    }
    return matches('dépense', item.expense.reason, item.expense.created_by, item.expense.amount);
  });

  return (
    <div className="space-y-4">
      <PullToRefreshBar distance={pull.distance} refreshing={pull.refreshing} />

      <div className="flex items-center justify-between">
        <div className="flex min-w-0 items-center gap-2">
          <button type="button" onClick={onBack} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-slate-600 ring-1 ring-slate-200" aria-label="Retour">
            <ChevronLeft size={22} />
          </button>
          <h1 className="text-2xl font-extrabold text-slate-800">Historique</h1>
        </div>
        <button type="button" onClick={() => setHideAmounts((v) => !v)} className="rounded-xl bg-slate-100 p-2.5 text-slate-600" aria-label="Masquer montants">
          {hideAmounts ? <EyeOff size={0} /> : <Eye size={0} />}
        </button>
      </div>

      {/* Filtres : re-cliquer retire le filtre */}
      <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab((current) => (current === t.id ? null : t.id))}
              className={classNames(
                'flex min-w-0 flex-col items-center gap-1 rounded-2xl border-2 px-1 py-2 text-[14px] font-extrabold leading-tight transition active:scale-95 sm:px-2 sm:py-3 sm:text-[16px]',
                active ? classNames(t.active, 'scale-[1.03]') : t.idle,
              )}
            >
              <Icon size={18} strokeWidth={2.6} className="sm:h-5 sm:w-5" />
                <span
                  className="text-center"
                  style={t.id === 'sales' && active
                    ? { textShadow: '0 0 1px #0f172a, 0 0 1px #0f172a' }
                    : undefined}
                >
                  {t.label}
                </span>
            </button>
          );
        })}
      </div>

      <label className="relative block">
        <Search className="absolute left-3 top-3 text-slate-400" size={18} />
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Rechercher une opération…"
          inputMode="search"
          className="w-full rounded-2xl border border-slate-200 bg-white py-3 pl-10 pr-3 text-sm outline-none focus:border-blue-400"
        />
      </label>

      {!supabaseOnline && (
        <p className="rounded-2xl bg-yellow-50 p-3 text-sm font-semibold text-yellow-800 ring-1 ring-yellow-200">
          Pas d'internet. Veuillez vérifier votre connexion.
        </p>
      )}
      {loading && (
        <ul className="grid grid-cols-1 gap-2">
          {Array.from({ length: 5 }).map((_, i) => <li key={i}><SkeletonRow /></li>)}
        </ul>
      )}
      {error && <p className="rounded-2xl bg-red-50 p-3 text-sm font-semibold text-red-700 ring-1 ring-red-200">{error}</p>}

      {/* Vue par défaut : toutes les catégories, du plus récent au plus ancien */}
      {!loading && tab === null && (
        filteredFeed.length === 0 ? (
          <Empty icon={History} text="Aucune activité enregistrée pour le moment." />
        ) : (
          <ul className="grid grid-cols-1 gap-2">
            {filteredFeed.map((item) =>
              item.kind === 'sale'
                ? renderSale(item.sale)
                : item.kind === 'payment'
                  ? renderPayment(item.payment)
                  : item.kind === 'stock'
                    ? renderMovement(item.movement, false)
                    : renderExpense(item.expense),
            )}
          </ul>
        )
      )}

      {/* Filtre 1 : Ventes effectuées */}
      {!loading && tab === 'sales' && (
        filteredSales.length === 0 && filteredPayments.length === 0 ? (
          <Empty icon={FileText} text="Aucune vente pour le moment." />
        ) : (
          <ul className="grid grid-cols-1 gap-2">
            {[...filteredSales.map((sale) => ({ at: sale.created_at, kind: 'sale' as const, sale })),
              ...filteredPayments.map((payment) => ({ at: payment.created_at, kind: 'payment' as const, payment }))]
              .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
              .map((item) => item.kind === 'sale' ? renderSale(item.sale) : renderPayment(item.payment))}
          </ul>
        )
      )}

      {/* Modifications Stock (arrivages & modifications de produits) */}
      {!loading && tab === 'stock' && (
        filteredStock.length === 0 ? (
          <Empty icon={History} text="Aucune modification de stock enregistrée." />
        ) : (
          <ul className="grid grid-cols-1 gap-2">
            {filteredStock.map((entry, index) =>
              entry.kind === 'movement'
                ? renderMovement(entry.movement, true, index === 0)
                : null,
            )}
          </ul>
        )
      )}
      {!loading && tab === 'expenses' && (
        filteredExpenses.length === 0
          ? <Empty icon={Receipt} text="Aucune dépense enregistrée." />
          : <ul className="grid grid-cols-1 gap-2">{filteredExpenses.map(renderExpense)}</ul>
      )}

      <SaleDetailSheet
        open={detailOpen}
        sale={openSale}
        onClose={() => setDetailOpen(false)}
        onCancel={handleCancel}
        onRecordPayment={handleRecordPayment}
        isGerant={isGerant}
        allowCancel={allowCancelSale}
        onRefresh={load}
      />

      {genericDetail && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end pb-[calc(env(safe-area-inset-bottom)+8vh)] sm:items-center sm:justify-center sm:pb-0" role="dialog" aria-modal="true">
          <button type="button" className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" onClick={() => setGenericDetail(null)} aria-label="Fermer" />
          <div className="relative z-10 w-full max-w-md rounded-t-3xl bg-white p-4 shadow-2xl sm:rounded-3xl">
            <div className="mb-3 flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="min-w-0">
                <h2 className="break-words text-base font-extrabold text-slate-800">{genericDetail.title}</h2>
                <p className="mt-1 break-words text-sm font-semibold text-slate-700">{genericDetail.subtitle}</p>
              </div>
              <button type="button" onClick={() => setGenericDetail(null)} className="shrink-0 rounded-full p-2 text-slate-400 hover:bg-slate-100" aria-label="Fermer">
                <X size={20} />
              </button>
            </div>
            <p className="text-xs text-slate-500">{formatDateTime(genericDetail.date)}</p>
            {genericDetail.lines && (
              <div className="mt-3 space-y-2 rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-100">
                {genericDetail.lines.map((line) => (
                  <div key={line.label} className="flex items-center justify-between gap-3 text-sm">
                    <span className="font-semibold text-slate-600">{line.label}</span>
                    <span className="font-extrabold text-slate-900">{line.value}</span>
                  </div>
                ))}
              </div>
            )}
            <p className="mt-2 text-sm italic text-slate-700">Effectué par {genericDetail.actor}</p>
            {genericDetail.note && <p className="mt-2 break-words rounded-xl bg-slate-50 p-3 text-sm text-slate-700 ring-1 ring-slate-100">{genericDetail.note}</p>}
          </div>
        </div>
      )}
    </div>
  );
}

function Empty({ icon: Icon, text }: { icon: typeof FileText; text: string }) {
  return (
    <div className="rounded-2xl bg-white p-8 text-center text-slate-500 ring-1 ring-slate-100">
      <Icon className="mx-auto mb-2 text-slate-300" size={32} />
      {text}
    </div>
  );
}
