import type { Sale, SaleItem } from '@/types';

export function saleHasDiscount(sale: Pick<Sale, 'total' | 'list_total'>): boolean {
  return (sale.list_total ?? sale.total) > sale.total;
}

export function saleItemBaseUnitPrice(item: Pick<SaleItem, 'base_unit_price'>): number | null {
  return item.base_unit_price ?? null;
}

export function saleItemBaseLineTotal(item: Pick<SaleItem, 'quantity' | 'base_unit_price'>): number | null {
  const price = saleItemBaseUnitPrice(item);
  return price == null ? null : Math.round(price * item.quantity * 100) / 100;
}
