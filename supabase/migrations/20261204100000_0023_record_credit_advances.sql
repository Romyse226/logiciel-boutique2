begin;

create or replace function public.record_initial_credit_advance()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.amount_received > 0 and new.balance_due > 0 then
    insert into public.sale_payments (
      sale_id, amount, note, created_by
    ) values (
      new.id, new.amount_received, 'Avance lors de la vente', new.created_by
    );
  end if;
  return new;
end;
$$;

revoke all on function public.record_initial_credit_advance() from public, anon, authenticated;

drop trigger if exists sales_record_initial_credit_advance on public.sales;
create trigger sales_record_initial_credit_advance
  after insert on public.sales
  for each row execute function public.record_initial_credit_advance();

commit;
