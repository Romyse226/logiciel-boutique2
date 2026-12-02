begin;

alter table public.sale_items
  add column if not exists base_unit_price numeric(14,2);

update public.sale_items item
set base_unit_price = item.unit_price
from public.sales sale
where item.sale_id = sale.id
  and item.base_unit_price is null
  and sale.list_total <= sale.total;

create or replace function public.set_sale_item_base_unit_price()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_unit_price numeric(14,2);
begin
  select price into v_unit_price
  from public.product_sale_units
  where product_id = new.product_id
    and unit = new.unit;

  if v_unit_price is null then
    raise exception 'Unité de vente introuvable pour le produit %', new.product_id;
  end if;

  new.base_unit_price := v_unit_price;
  return new;
end;
$$;

revoke all on function public.set_sale_item_base_unit_price() from public, anon, authenticated;

drop trigger if exists sale_items_set_base_unit_price on public.sale_items;
create trigger sale_items_set_base_unit_price
  before insert on public.sale_items
  for each row execute function public.set_sale_item_base_unit_price();

commit;
