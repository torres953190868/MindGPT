create or replace function public.increment_rate_limit(
  p_key text,
  p_action text,
  p_session_id text,
  p_fingerprint text,
  p_window_ms integer
)
returns table(count integer, reset_at timestamptz)
language plpgsql
security definer set search_path = public
as $$
begin
  return query
  insert into public.rate_limits (
    key,
    action,
    session_id,
    fingerprint,
    count,
    reset_at,
    updated_at
  )
  values (
    p_key,
    p_action,
    p_session_id,
    p_fingerprint,
    1,
    now() + p_window_ms * interval '1 millisecond',
    now()
  )
  on conflict (key) do update set
    count = case
      when rate_limits.reset_at <= now() then 1
      else rate_limits.count + 1
    end,
    reset_at = case
      when rate_limits.reset_at <= now() then excluded.reset_at
      else rate_limits.reset_at
    end,
    updated_at = now()
  returning rate_limits.count, rate_limits.reset_at;
end;
$$;

revoke all on function public.increment_rate_limit(text, text, text, text, integer)
  from public, anon, authenticated;
grant execute on function public.increment_rate_limit(text, text, text, text, integer)
  to service_role;
