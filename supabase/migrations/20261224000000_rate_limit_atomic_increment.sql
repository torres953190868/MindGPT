drop function if exists public.increment_rate_limit(text, text, text, text, integer);

create or replace function public.increment_rate_limit(
  p_key text,
  p_action text,
  p_session_id text,
  p_fingerprint text,
  p_window_ms integer,
  p_table text default 'rate_limits'
)
returns table(count integer, reset_at timestamptz)
language plpgsql
security definer set search_path = public
as $$
begin
  return query execute format(
    'insert into public.%I as rate_limit_row (
      key,
      action,
      session_id,
      fingerprint,
      count,
      reset_at,
      updated_at
    )
    values (
      $1,
      $2,
      $3,
      $4,
      1,
      now() + $5 * interval ''1 millisecond'',
      now()
    )
    on conflict (key) do update set
      count = case
        when rate_limit_row.reset_at <= now() then 1
        else rate_limit_row.count + 1
      end,
      reset_at = case
        when rate_limit_row.reset_at <= now() then excluded.reset_at
        else rate_limit_row.reset_at
      end,
      updated_at = now()
    returning rate_limit_row.count, rate_limit_row.reset_at',
    p_table
  )
  using p_key, p_action, p_session_id, p_fingerprint, p_window_ms;
end;
$$;

revoke all on function public.increment_rate_limit(
  text, text, text, text, integer, text
)
  from public, anon, authenticated;
grant execute on function public.increment_rate_limit(
  text, text, text, text, integer, text
)
  to service_role;
