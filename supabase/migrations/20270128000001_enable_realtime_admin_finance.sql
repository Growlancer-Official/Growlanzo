-- Enable Realtime for admin finance / withdrawal tables so the admin
-- dashboard (Finance, Withdrawals) updates live without a manual refresh.
-- Idempotent: only adds tables that are not already published.

do $$
declare
  tbl text;
begin
  foreach tbl in array array['admin_withdrawals', 'platform_revenue', 'invoices']
  loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = tbl
    ) then
      begin
        execute format('alter publication supabase_realtime add table public.%I', tbl);
      exception when undefined_table then
        -- Table may not exist in this environment yet; skip.
        null;
      end;
    end if;
  end loop;
end;
$$;
