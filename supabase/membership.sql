-- Run once in Supabase SQL editor. Do not expose the service role key to clients.
begin;
create table if not exists public.smp_members (
 user_id uuid primary key references auth.users(id) on delete cascade,
 email text not null,
 expires_at timestamptz,
 created_at timestamptz not null default now()
);
create table if not exists public.smp_sessions (
 token_hash text primary key check (token_hash ~ '^[a-f0-9]{64}$'),
 user_id uuid not null references public.smp_members(user_id) on delete cascade,
 expires_at timestamptz not null
);
create index if not exists smp_sessions_user on public.smp_sessions(user_id);
create table if not exists public.smp_orders (
 id text primary key check (id ~ '^[a-f0-9]{32}$'),
 user_id uuid not null references public.smp_members(user_id) on delete restrict,
 amount numeric(10,2) not null default 4.99 check (amount=4.99),
 currency text not null default 'USDT' check (currency='USDT'),
 status text not null default 'pending' check (status in ('pending','paid')),
 prepay text unique,
 checkout_url text,
 transaction_id text unique,
 created_at timestamptz not null default now(),
 paid_at timestamptz
);
create index if not exists smp_orders_user on public.smp_orders(user_id,created_at desc);
alter table public.smp_members enable row level security;
alter table public.smp_sessions enable row level security;
alter table public.smp_orders enable row level security;
revoke all on public.smp_members,public.smp_sessions,public.smp_orders from anon,authenticated;
grant select,insert,update,delete on public.smp_members,public.smp_sessions,public.smp_orders to service_role;

create or replace function public.smp_new_session(p_user uuid,p_email text,p_hash text) returns void
language plpgsql security invoker set search_path=public as $$
begin
 insert into smp_members(user_id,email) values(p_user,p_email) on conflict(user_id) do update set email=excluded.email;
 delete from smp_sessions where user_id=p_user and expires_at<=now();
 insert into smp_sessions(token_hash,user_id,expires_at) values(p_hash,p_user,now()+interval '7 days');
end;$$;
create or replace function public.smp_current_member(p_hash text)
returns table(user_id uuid,email text,expires_at timestamptz)
language sql security invoker set search_path=public stable as $$
 select m.user_id,m.email,m.expires_at from smp_sessions s join smp_members m on m.user_id=s.user_id where s.token_hash=p_hash and s.expires_at>now();
$$;
create or replace function public.smp_end_session(p_hash text) returns void
language sql security invoker set search_path=public as $$ delete from smp_sessions where token_hash=p_hash; $$;

-- Serialize order creation per account. Do not issue a second checkout while the first remains valid.
create or replace function public.smp_begin_order(p_user uuid,p_id text)
returns setof public.smp_orders language plpgsql security invoker set search_path=public as $$
declare o smp_orders%rowtype;
begin
 perform 1 from smp_members where user_id=p_user for update;
 if not found then raise exception 'unknown member'; end if;
 select * into o from smp_orders where user_id=p_user and status='pending' and created_at>now()-interval '65 minutes' order by created_at desc limit 1;
 if found then return next o; return; end if;
 insert into smp_orders(id,user_id) values(p_id,p_user) returning * into o;
 return next o;
end;$$;
-- Atomic and replay-safe: only trusted server calls after querying the merchant.
create or replace function public.smp_settle_order(p_user uuid,p_id text,p_transaction text,p_prepay text)
returns timestamptz language plpgsql security invoker set search_path=public as $$
declare o smp_orders%rowtype; expiry timestamptz;
begin
 select expires_at into expiry from smp_members where user_id=p_user for update;
 if not found then raise exception 'unknown member'; end if;
 select * into o from smp_orders where id=p_id and user_id=p_user for update;
 if not found then raise exception 'unknown order'; end if;
 if o.status='paid' then
  if o.transaction_id<>p_transaction then raise exception 'transaction mismatch'; end if;
  return expiry;
 end if;
 if o.prepay is not null and o.prepay<>p_prepay then raise exception 'prepay mismatch'; end if;
 update smp_orders set status='paid',transaction_id=p_transaction,prepay=p_prepay,paid_at=now() where id=p_id;
 expiry:=greatest(coalesce(expiry,now()),now())+interval '30 days';
 update smp_members set expires_at=expiry where user_id=p_user;
 return expiry;
end;$$;
create or replace function public.smp_stats() returns jsonb language sql security invoker set search_path=public stable as $$
 select jsonb_build_object('users',(select count(*) from smp_members),'active',(select count(*) from smp_members where expires_at>now()),'paidOrders',(select count(*) from smp_orders where status='paid'),'grossUsdt',(select coalesce(sum(amount),0) from smp_orders where status='paid'));
$$;
revoke execute on function public.smp_new_session(uuid,text,text),public.smp_current_member(text),public.smp_end_session(text),public.smp_begin_order(uuid,text),public.smp_settle_order(uuid,text,text,text),public.smp_stats() from public,anon,authenticated;
grant execute on function public.smp_new_session(uuid,text,text),public.smp_current_member(text),public.smp_end_session(text),public.smp_begin_order(uuid,text),public.smp_settle_order(uuid,text,text,text),public.smp_stats() to service_role;
commit;
