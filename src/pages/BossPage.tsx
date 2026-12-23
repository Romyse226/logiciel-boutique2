import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Product, Sale } from '@/types';
import { fetchExpenses, fetchSalesInRange } from '@/lib/supabase';
import { userMessage } from '@/lib/errors';
import { classNames, formatFCFA, formatQty, vibrate } from '@/lib/format';
import { isDetailUnit, isGrosUnit } from '@/lib/product';
import { usePullToRefresh, PullToRefreshBar } from '@/lib/usePullToRefresh';
import { Skeleton } from '@/components/Skeleton';
import {
  Crown, Coins, ShoppingCart, Users, Package,
  ChevronRight, Settings, ChevronLeft, MoonStar, CalendarClock,
} from 'lucide-react';

export type HistoryTab = 'sales' | 'stock';

type Period = 'today' | 'yesterday' | 'week' | 'month';

const PERIODS: Array<{ id: Period; label: string }> = [
  { id: 'today', label: "Aujourd'hui" },
  { id: 'yesterday', label: 'Hier' },
  { id: 'week', label: 'Cette semaine' },
  { id: 'month', label: 'Ce mois-ci' },
];

function periodRange(p: Period): { start: Date; end: Date } {
  const now = new Date();
  const day0 = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  if (p === 'today') {
    const s = day0(now); const e = new Date(s); e.setDate(e.getDate() + 1);
    return { start: s, end: e };
  }
  if (p === 'yesterday') {
    const e = day0(now); const s = new Date(e); s.setDate(s.getDate() - 1);
    return { start: s, end: e };
  }
  if (p === 'week') {
    const s = day0(now); const offset = (s.getDay() + 6) % 7; s.setDate(s.getDate() - offset);
    const e = new Date(s); e.setDate(e.getDate() + 7);
    return { start: s, end: e };
  }
  const s = new Date(now.getFullYear(), now.getMonth(), 1);
  const e = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  return { start: s, end: e };
}

interface Props {
  supabaseOnline: boolean;
  onOpenEmployees: () => void;
  products: Product[];
  storeId: string | null;
  screen: 'dashboard' | 'settings';
  creditSalesEnabled: boolean;
  onCreditSalesEnabledChange: (enabled: boolean) => void;
  onOpenSettings: () => void;
  onBack: () => void;
  darkTheme: boolean;
  onDarkThemeChange: (enabled: boolean) => void;
}

export function BossPage({
  supabaseOnline, onOpenEmployees, products, storeId, screen,
  creditSalesEnabled, onCreditSalesEnabledChange, onOpenSettings, onBack,
  darkTheme, onDarkThemeChange,
}: Props) {
  const [period, setPeriod] = useState<Period>('today');
  const [sales, setSales] = useState<Sale[]>([]);
  const [expenses, setExpenses] = useState<Awaited<ReturnType<typeof fetchExpenses>>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!supabaseOnline) { setLoading(false); return; }
    setLoading(true); setError(null);
    try {
      const { start, end } = periodRange(period);
      const [saleRows, expenseRows] = await Promise.all([
        fetchSalesInRange(start, end),
        fetchExpenses(start, end),
      ]);
      setSales(saleRows);
      setExpenses(expenseRows);
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setLoading(false);
    }
  }, [supabaseOnline, storeId, period]);

  useEffect(() => { load(); }, [load]);

  // Actualisation par glissement du haut vers le bas (plus de bouton « Actualiser »).
  const pull = usePullToRefresh(load);

  const inRange = useMemo(() => {
    const { start, end } = periodRange(period);
    return sales.filter((s) => {
      if (s.status === 'cancelled' || s.cancelled_at) return false;
      const t = new Date(s.created_at).getTime();
      return t >= start.getTime() && t < end.getTime();
    });
  }, [sales, period]);

  const remaining = products.reduce((totals, product) => {
    if (product.store_id != null && product.store_id !== storeId) return totals;
    const quantity = Number(product.stock_qty);
    if (!Number.isFinite(quantity) || quantity <= 0) return totals;
    totals.quantity += quantity;

    const units = product.sale_units ?? [];
    const detail = units.find((unit) => isDetailUnit(unit.unit) && unit.price > 0);
    const gros = units.find((unit) => isGrosUnit(unit.unit) && unit.price > 0);
    const unit = detail ?? gros;
    if (!unit || !Number.isFinite(unit.factor_to_stock) || unit.factor_to_stock <= 0) {
      totals.priced = false;
      return totals;
    }

    totals.value += quantity * unit.price / unit.factor_to_stock;
    return totals;
  }, { quantity: 0, value: 0, priced: true });

  const expensesTotal = expenses.reduce((sum, expense) => sum + expense.amount, 0);
  const grossSalesTotal = inRange
    .filter((sale) => !sale.cancelled_at && sale.status !== 'cancelled')
    .reduce((sum, sale) => sum + sale.total, 0);
  const salesTotal = grossSalesTotal - expensesTotal;
  const countTotal = inRange.filter((sale) => sale.status !== 'cancelled' && !sale.cancelled_at).length;
  const profit = inRange
    .filter((sale) => sale.status !== 'cancelled' && !sale.cancelled_at)
    .reduce((result, sale) => {
      for (const item of sale.sale_items ?? []) {
        if (item.purchase_unit_cost == null) {
          result.complete = false;
        } else {
          result.value += item.line_total - item.purchase_unit_cost * item.stock_decrement;
        }
      }
      return result;
    }, { value: 0, complete: true });
  const netProfit = profit.value - expensesTotal;

  if (screen === 'settings') {
    return (
      <div className="space-y-4">
        <div className="sticky top-[68px] z-20 -mx-4 flex items-center gap-2 border-b border-slate-200 bg-slate-50/95 px-4 py-2 backdrop-blur">
          <button type="button" onClick={onBack} className="flex items-center gap-1 rounded-xl bg-white px-3 py-2 text-sm font-bold text-slate-600 ring-1 ring-slate-200">
            <ChevronLeft size={18} /> Retour
          </button>
          <div className="flex items-center gap-2">
            <Settings className="text-slate-700" size={24} />
            <h1 className="text-2xl font-extrabold text-slate-800">Paramètres</h1>
          </div>
        </div>
        <label className="flex cursor-pointer items-center justify-between gap-4 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
          <span className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-600 text-white">
              <CalendarClock size={20} />
            </span>
            <span className="min-w-0">
              <span className="block text-base font-extrabold text-slate-800">Autoriser les ventes à crédit</span>
              <span className="mt-1 block text-xs text-slate-500">Pour pouvoir enregistrer et gérer les paiements à crédits des ventes</span>
            </span>
          </span>
          <input
            type="checkbox"
            checked={creditSalesEnabled}
            onChange={(event) => onCreditSalesEnabledChange(event.target.checked)}
            className="h-6 w-6 shrink-0 accent-violet-600"
          />
        </label>
        <label className="flex cursor-pointer items-center justify-between gap-4 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
          <span className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-700 text-white">
              <MoonStar size={20} />
            </span>
            <span className="min-w-0">
              <span className="block text-base font-extrabold text-slate-800">Activer le thème sombre</span>
              <span className="mt-1 block text-xs text-slate-500">Applique un thème sombre uniquement à cet appareil</span>
            </span>
          </span>
          <input
            type="checkbox"
            checked={darkTheme}
            onChange={(event) => onDarkThemeChange(event.target.checked)}
            className="h-6 w-6 shrink-0 accent-violet-600"
          />
        </label>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <PullToRefreshBar distance={pull.distance} refreshing={pull.refreshing} />

      <div className="flex items-center gap-2">
        <Crown className="text-amber-500" size={26} />
        <h1 className="text-2xl font-extrabold text-slate-800">Espace Boss</h1>
      </div>

      {/* Filtres de période */}
      <div className="grid grid-cols-4 gap-1 rounded-2xl bg-slate-100 p-1 ring-1 ring-slate-300 dark:ring-slate-400">
        {PERIODS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => { vibrate(15); setPeriod(p.id); }}
            className={classNames(
              'rounded-xl px-1 py-2 text-[11px] font-bold leading-tight transition',
              period === p.id ? 'bg-white text-orange-600 shadow' : 'text-slate-500 hover:text-slate-700',
            )}
          >
            {p.label}
          </button>
        ))}
      </div>

      {error && <p className="rounded-2xl bg-red-50 p-3 text-sm font-semibold text-red-700 ring-1 ring-red-200">{error}</p>}

      {/* Indicateurs de vente */}
      <div className="grid grid-cols-2 gap-3">
        <Kpi icon={Coins} color="bg-green-500" background="bg-green-50/70 ring-green-100" label="Ventes effectuées" value={formatFCFA(salesTotal)} loading={loading} />
        <Kpi icon={Coins} color="bg-violet-500" background="bg-violet-50/70 ring-violet-100" label="Bénéfice" value={profit.complete ? formatFCFA(netProfit) : '—'} loading={loading} />
        <Kpi icon={Package} color="bg-blue-500" background="bg-blue-50/70 ring-blue-100" label="Stock actuel" value={remaining.priced ? formatFCFA(remaining.value) : '—'} loading={false} />
        <Kpi icon={ShoppingCart} color="bg-orange-500" background="bg-orange-50/70 ring-orange-100" label="Nombre des ventes" value={String(countTotal)} loading={loading} />
      </div>

      {!supabaseOnline && (
        <p className="rounded-2xl bg-yellow-50 p-3 text-sm font-semibold text-yellow-800 ring-1 ring-yellow-200">
          Les chiffres s'afficheront dès que la connexion au serveur reviendra.
        </p>
      )}

      {/* Navigation */}
      <section className="space-y-2">
        <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">Gestion</h2>
        <NavCard icon={Users} title="Employés" subtitle="Inviter et gérer les accès" onClick={onOpenEmployees} />
        <NavCard icon={Settings} title="Paramètres" subtitle="" onClick={onOpenSettings} iconClassName="bg-slate-100 text-slate-700" />
      </section>
    </div>
  );
}

function Kpi({ icon: Icon, color, background, label, value, loading }: {
  icon: typeof Coins; color: string; background: string; label: string; value: string; loading: boolean;
}) {
  return (
    <div className={classNames('rounded-2xl p-4 shadow-sm ring-1', background)}>
      <span className={classNames('inline-flex rounded-xl p-2 text-white shadow-sm', color)}>
        <Icon size={20} />
      </span>
      <p className="kpi-label mt-2 text-xs font-bold uppercase tracking-wide text-slate-500">{label}</p>
      {loading ? (
        <Skeleton className="mt-2 h-6 w-24" />
      ) : (
        <p className="kpi-value mt-0.5 text-xl font-extrabold text-slate-800">{value}</p>
      )}
    </div>
  );
}

function NavCard({ icon: Icon, title, subtitle, onClick, disabled, iconClassName }: {
  icon: typeof Users; title: string; subtitle: string; onClick?: () => void; disabled?: boolean; iconClassName?: string;
}) {
  return (
    <button
      type="button"
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      className={classNames(
        'flex w-full items-center gap-3 rounded-2xl bg-white p-4 text-left ring-1 ring-slate-200 transition',
        disabled ? 'cursor-not-allowed opacity-50' : 'hover:ring-slate-300 active:scale-[0.99]',
      )}
    >
      <span className={classNames('flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl shadow-sm', disabled ? 'bg-slate-400 text-white' : iconClassName ?? 'bg-violet-500 text-white')}>
        <Icon size={22} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-extrabold text-slate-800">{title}</span>
        <span className="block text-xs text-slate-500">{subtitle}</span>
      </span>
      {!disabled && <ChevronRight className="shrink-0 text-slate-300" size={20} />}
    </button>
  );
}
