begin;

alter table public.sales
  add column if not exists list_total numeric(14,2);

update public.sales
set list_total = total
where list_total is null;

alter table public.sales
  alter column list_total set default 0,
  alter column list_total set not null;

create or replace function public.add_sale_item_list_total()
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

  update public.sales
  set list_total = list_total + round(v_unit_price * new.quantity, 2)
  where id = new.sale_id;

  if not found then
    raise exception 'Vente introuvable pour l''article %', new.id;
  end if;

  return new;
end;
$$;

revoke all on function public.add_sale_item_list_total() from public, anon, authenticated;

drop trigger if exists sale_items_add_list_total on public.sale_items;
create trigger sale_items_add_list_total
  after insert on public.sale_items
  for each row execute function public.add_sale_item_list_total();

commit;
