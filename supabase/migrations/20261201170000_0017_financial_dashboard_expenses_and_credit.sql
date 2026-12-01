begin;

alter table public.products
  add column if not exists purchase_price numeric(14,2);

alter table public.sale_items
  add column if not exists purchase_unit_cost numeric(14,2);

alter table public.sales
  drop constraint if exists sales_no_credit;

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  reason text not null check (length(btrim(reason)) > 0),
  amount numeric(14,2) not null check (amount > 0),
  created_by text,
  created_at timestamptz not null default now()
);

create index if not exists expenses_store_created_idx
  on public.expenses(store_id, created_at desc);

alter table public.expenses enable row level security;
drop policy if exists expenses_select_tenant on public.expenses;
create policy expenses_select_tenant on public.expenses
  for select to authenticated using (public.is_store_member(store_id));
revoke all on public.expenses from public, anon;
grant select on public.expenses to authenticated;

create or replace function public.save_product_with_cost(
  p_actor_id uuid,
  p_actor_token text,
  p_mode text,
  p_product_id uuid default null,
  p_name text default null,
  p_category_id uuid default null,
  p_image_url text default null,
  p_stock_qty numeric default null,
  p_low_stock_threshold numeric default null,
  p_price_gros numeric default null,
  p_price_detail numeric default null,
  p_idempotency_key text default null,
  p_purchase_price numeric default null
) returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_result jsonb;
  v_product_id uuid;
begin
  if p_purchase_price is not null and p_purchase_price < 0 then
    return jsonb_build_object('ok', false, 'error', 'Le prix d''achat ne peut pas etre negatif.');
  end if;

  v_result := public.save_product(
    p_actor_id, p_actor_token, p_mode, p_product_id, p_name, p_category_id,
    p_image_url, p_stock_qty, p_low_stock_threshold, p_price_gros,
    p_price_detail, p_idempotency_key
  );
  if coalesce((v_result ->> 'ok')::boolean, false) then
    v_product_id := nullif(v_result ->> 'product_id', '')::uuid;
    if v_product_id is not null and p_mode in ('create', 'update') then
      update public.products
      set purchase_price = p_purchase_price, updated_at = now()
      where id = v_product_id;
    end if;
  end if;
  return v_result;
end;
$$;

revoke all on function public.save_product_with_cost(uuid, text, text, uuid, text, uuid, text, numeric, numeric, numeric, numeric, text, numeric) from public, anon;
grant execute on function public.save_product_with_cost(uuid, text, text, uuid, text, uuid, text, numeric, numeric, numeric, numeric, text, numeric) to authenticated;

drop function if exists public.register_sale(uuid, text, jsonb, numeric, text, text, text, text, uuid, text);

create or replace function public.register_sale(
  p_store_id uuid default null,
  p_idempotency_key text default null,
  p_items jsonb default null,
  p_amount_received numeric default null,
  p_customer_name text default null,
  p_customer_phone text default null,
  p_note text default null,
  p_created_by text default null,
  p_actor_id uuid default null,
  p_actor_token text default null,
  p_final_total numeric default null
) returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_sale_id uuid;
  v_reference text;
  v_list_total numeric(14,2) := 0;
  v_total numeric(14,2) := 0;
  v_received numeric(14,2);
  v_balance numeric(14,2);
  v_status text;
  v_item jsonb;
  v_prod public.products%rowtype;
  v_psu public.product_sale_units%rowtype;
  v_line_total numeric(14,2);
  v_real_line_total numeric(14,2);
  v_stock_dec numeric(14,3);
  v_existing public.sales%rowtype;
  v_date_part text;
  v_seq integer;
  v_count_items integer := 0;
  v_item_index integer := 0;
  v_allocated_total numeric(14,2) := 0;
  v_actor text;
begin
  if p_actor_id is not null or p_actor_token is not null then
    v_actor := public.employee_name(p_actor_id, p_actor_token);
    if v_actor is null then
      return jsonb_build_object(
        'ok', false, 'sale_id', null, 'reference', null, 'total', 0,
        'amount_received', 0, 'balance_due', 0, 'status', 'paid',
        'error', U&'Votre acc\00e8s a \00e9t\00e9 retir\00e9. Contactez le boss pour qu''il vous r\00e9active.'
      );
    end if;
  end if;

  if p_idempotency_key is not null then
    select * into v_existing
    from public.sales
    where idempotency_key = p_idempotency_key
    limit 1;
    if found then
      return jsonb_build_object(
        'ok', true, 'sale_id', v_existing.id, 'reference', v_existing.reference,
        'total', v_existing.total, 'amount_received', v_existing.amount_received,
        'balance_due', v_existing.balance_due, 'status', v_existing.status,
        'replayed', true
      );
    end if;
  end if;

  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'Aucun article dans la vente';
  end if;

  v_date_part := to_char(now(), 'YYYYMMDD');
  select count(*) + 1 into v_seq
  from public.sales
  where reference like 'V-' || v_date_part || '-%';
  v_reference := 'V-' || v_date_part || '-' || lpad(v_seq::text, 5, '0');
  v_sale_id := gen_random_uuid();

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_count_items := v_count_items + 1;
    select * into v_prod from public.products where id = (v_item ->> 'product_id')::uuid;
    if not found then
      raise exception 'Produit introuvable: %', v_item ->> 'product_id';
    end if;
    if v_prod.is_archived then
      raise exception U&'Produit archiv\00e9, non vendable: %', v_prod.name;
    end if;

    select * into v_psu
    from public.product_sale_units
    where product_id = v_prod.id and unit = v_item ->> 'unit';
    if not found then
      raise exception U&'Unit\00e9 de vente introuvable pour %: %', v_prod.name, v_item ->> 'unit';
    end if;
    if (v_item ->> 'unit_price')::numeric <> v_psu.price then
      raise exception U&'Prix incoh\00e9rent pour % (attendu %)', v_prod.name, v_psu.price;
    end if;
    if (v_item ->> 'quantity')::numeric <= 0 then
      raise exception U&'Quantit\00e9 invalide pour %', v_prod.name;
    end if;
    if not v_psu.allow_decimal
       and floor((v_item ->> 'quantity')::numeric) <> (v_item ->> 'quantity')::numeric then
      raise exception U&'Quantit\00e9 d\00e9cimale non autoris\00e9e pour %', v_prod.name;
    end if;

    v_line_total := round(v_psu.price * (v_item ->> 'quantity')::numeric, 2);
    v_list_total := v_list_total + v_line_total;
  end loop;

  if v_count_items = 0 then
    raise exception 'Aucun article dans la vente';
  end if;

  v_total := coalesce(p_final_total, v_list_total);
  if v_total < 0 or v_total > v_list_total then
    raise exception 'Montant final invalide';
  end if;
  v_total := round(v_total, 2);
  v_received := coalesce(p_amount_received, v_total);
  if v_received < 0 or v_received > v_total then
    raise exception 'Montant recu invalide';
  end if;
  v_received := round(v_received, 2);
  v_balance := round(v_total - v_received, 2);
  if v_balance > 0 then
    if nullif(btrim(coalesce(p_customer_name, '')), '') is null
       or nullif(btrim(coalesce(p_customer_phone, '')), '') is null then
      raise exception 'Le nom et le numero du client sont obligatoires pour une vente a credit';
    end if;
    v_status := 'partial';
  else
    v_status := 'paid';
    v_balance := 0;
    v_received := v_total;
  end if;

  insert into public.sales (
    id, store_id, reference, idempotency_key, total, amount_received,
    balance_due, status, customer_name, customer_phone, note, created_by
  ) values (
    v_sale_id, p_store_id, v_reference, p_idempotency_key, v_total, v_received,
    v_balance, v_status, nullif(btrim(p_customer_name), ''),
    nullif(btrim(p_customer_phone), ''), p_note, p_created_by
  );

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_item_index := v_item_index + 1;
    select * into v_prod from public.products where id = (v_item ->> 'product_id')::uuid;
    select * into v_psu
    from public.product_sale_units
    where product_id = v_prod.id and unit = v_item ->> 'unit';

    v_line_total := round(v_psu.price * (v_item ->> 'quantity')::numeric, 2);
    if v_item_index = v_count_items then
      v_real_line_total := round(v_total - v_allocated_total, 2);
    elsif v_list_total > 0 then
      v_real_line_total := round(v_total * v_line_total / v_list_total, 2);
    else
      v_real_line_total := 0;
    end if;
    v_allocated_total := v_allocated_total + v_real_line_total;
    v_stock_dec := round(v_psu.factor_to_stock * (v_item ->> 'quantity')::numeric, 3);

    if v_prod.stock_qty is not null then
      if v_prod.stock_qty - v_stock_dec < 0 then
        raise exception 'Stock insuffisant pour % (reste % %)', v_prod.name, v_prod.stock_qty, v_prod.stock_unit;
      end if;
      update public.products
      set stock_qty = round(stock_qty - v_stock_dec, 3), updated_at = now()
      where id = v_prod.id;
    end if;

    insert into public.sale_items (
      sale_id, product_id, product_name, unit, quantity, unit_price,
      line_total, factor_to_stock, stock_decrement, purchase_unit_cost
    ) values (
      v_sale_id, v_prod.id, v_prod.name, v_psu.unit,
      (v_item ->> 'quantity')::numeric,
      round(v_real_line_total / nullif((v_item ->> 'quantity')::numeric, 0), 2),
      v_real_line_total, v_psu.factor_to_stock, v_stock_dec, v_prod.purchase_price
    );

    insert into public.stock_movements (product_id, sale_id, reason, delta, unit, quantity, created_by)
    values (v_prod.id, v_sale_id, 'sale', -v_stock_dec, v_psu.unit, (v_item ->> 'quantity')::numeric, p_created_by);
  end loop;

  if v_received > 0 then
    insert into public.payments (sale_id, method, amount) values (v_sale_id, U&'esp\00e8ces', v_received);
  end if;

  return jsonb_build_object(
    'ok', true, 'sale_id', v_sale_id, 'reference', v_reference,
    'total', v_total, 'amount_received', v_received,
    'balance_due', v_balance, 'status', v_status, 'replayed', false
  );
end;
$$;

revoke all on function public.register_sale(uuid, text, jsonb, numeric, text, text, text, text, uuid, text, numeric) from public, anon;
grant execute on function public.register_sale(uuid, text, jsonb, numeric, text, text, text, text, uuid, text, numeric) to authenticated;

create table if not exists public.sale_payments (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete cascade,
  amount numeric(14,2) not null check (amount > 0),
  method text not null default U&'esp\00e8ces',
  note text,
  created_by text,
  created_at timestamptz not null default now()
);
create index if not exists sale_payments_sale_created_idx
  on public.sale_payments(sale_id, created_at desc);

drop trigger if exists sale_payments_tenant_guard on public.sale_payments;
create trigger sale_payments_tenant_guard
  before insert or update or delete on public.sale_payments
  for each row execute function public.guard_sale_child_tenant();

alter table public.sale_payments enable row level security;
drop policy if exists sale_payments_select_tenant on public.sale_payments;
create policy sale_payments_select_tenant on public.sale_payments
  for select to authenticated using (
    exists (
      select 1 from public.sales s
      where s.id = sale_payments.sale_id
        and public.is_store_member(s.store_id)
    )
  );
revoke all on public.sale_payments from public, anon;
grant select on public.sale_payments to authenticated;

create or replace function public.record_sale_payment(
  p_sale_id uuid,
  p_amount numeric,
  p_note text default null
) returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_store_id uuid;
  v_actor_name text;
  v_sale public.sales%rowtype;
  v_new_received numeric(14,2);
  v_new_balance numeric(14,2);
  v_new_status text;
begin
  v_store_id := public.current_store_id();
  if v_store_id is null then
    return jsonb_build_object('ok', false, 'error', 'Session invalide.');
  end if;
  select e.name into v_actor_name
  from public.employees e
  where e.id = public.current_employee_id()
    and e.store_id = v_store_id
    and e.status = 'active';
  if v_actor_name is null then
    return jsonb_build_object('ok', false, 'error', 'Session invalide.');
  end if;
  if p_amount is null or p_amount <= 0 then
    return jsonb_build_object('ok', false, 'error', 'Le montant doit etre superieur a zero.');
  end if;

  select * into v_sale
  from public.sales
  where id = p_sale_id and store_id = v_store_id
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Vente introuvable.');
  end if;
  if v_sale.cancelled_at is not null or v_sale.status = 'cancelled' then
    return jsonb_build_object('ok', false, 'error', 'Cette vente est annulee.');
  end if;
  if v_sale.balance_due <= 0 then
    return jsonb_build_object('ok', false, 'error', 'Cette vente est deja reglee.');
  end if;
  if p_amount > v_sale.balance_due then
    return jsonb_build_object('ok', false, 'error', 'Le paiement depasse le reste du.');
  end if;

  v_new_received := round(v_sale.amount_received + p_amount, 2);
  v_new_balance := round(v_sale.balance_due - p_amount, 2);
  if v_new_balance <= 0.001 then
    v_new_status := 'paid';
    v_new_balance := 0;
  else
    v_new_status := 'partial';
  end if;

  update public.sales
  set amount_received = v_new_received, balance_due = v_new_balance, status = v_new_status
  where id = p_sale_id;
  insert into public.sale_payments (sale_id, amount, note, created_by)
  values (p_sale_id, round(p_amount, 2), p_note, v_actor_name);

  return jsonb_build_object(
    'ok', true, 'sale_id', p_sale_id, 'amount_received', v_new_received,
    'balance_due', v_new_balance, 'status', v_new_status
  );
end;
$$;

revoke all on function public.record_sale_payment(uuid, numeric, text) from public, anon;
grant execute on function public.record_sale_payment(uuid, numeric, text) to authenticated;

create or replace function public.record_expense(
  p_reason text,
  p_amount numeric
) returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_store_id uuid;
  v_actor_name text;
  v_expense public.expenses%rowtype;
begin
  v_store_id := public.current_store_id();
  if v_store_id is null then
    return jsonb_build_object('ok', false, 'error', 'Session invalide.');
  end if;
  select e.name into v_actor_name
  from public.employees e
  where e.id = public.current_employee_id()
    and e.store_id = v_store_id
    and e.status = 'active';
  if v_actor_name is null then
    return jsonb_build_object('ok', false, 'error', 'Session invalide.');
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    return jsonb_build_object('ok', false, 'error', 'La raison de la depense est obligatoire.');
  end if;
  if p_amount is null or p_amount <= 0 then
    return jsonb_build_object('ok', false, 'error', 'Le montant doit etre superieur a zero.');
  end if;

  insert into public.expenses (store_id, reason, amount, created_by)
  values (v_store_id, btrim(p_reason), round(p_amount, 2), v_actor_name)
  returning * into v_expense;

  return jsonb_build_object('ok', true, 'expense', to_jsonb(v_expense));
end;
$$;

revoke all on function public.record_expense(text, numeric) from public, anon;
grant execute on function public.record_expense(text, numeric) to authenticated;

notify pgrst, 'reload schema';
commit;
