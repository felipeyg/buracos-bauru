-- Buracos de Bauru: banco de dados.
-- Cole este arquivo inteiro no SQL Editor do Supabase e execute uma vez.
-- Pode ser executado de novo sem perder dados.

-- ---------------------------------------------------------------- tabelas

create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

create table if not exists public.potholes (
  id uuid primary key default gen_random_uuid(),
  lat double precision not null check (lat between -22.60 and -22.10),
  lng double precision not null check (lng between -49.35 and -48.85),
  severity text not null check (severity in ('leve', 'medio', 'perigoso')),
  since date not null,
  street text check (char_length(street) <= 120),
  district text check (char_length(district) <= 80),
  note text check (char_length(note) <= 300),
  photo_path text check (photo_path ~ '^[0-9a-f-]{36}\.jpg$'),
  fixed_on date check (fixed_on >= since),
  pending_fixes integer not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users (id) on delete set null
);

create table if not exists public.fix_requests (
  id uuid primary key default gen_random_uuid(),
  pothole_id uuid not null references public.potholes (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  fixed_on date not null,
  photo_path text check (photo_path ~ '^[0-9a-f-]{36}\.jpg$'),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);

create index if not exists potholes_created_by on public.potholes (created_by, created_at);
create index if not exists fix_requests_user on public.fix_requests (user_id, created_at);

-- Cada pessoa conta uma vez só por buraco enquanto o pedido está em análise.
create unique index if not exists one_pending_fix_per_person
  on public.fix_requests (pothole_id, user_id) where status = 'pending';

-- ---------------------------------------------------------------- funções

create or replace function public.today_bauru() returns date
language sql stable set search_path = '' as
$$ select (now() at time zone 'America/Sao_Paulo')::date $$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.admins where user_id = auth.uid()) $$;

create or replace function public.check_new_pothole() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.since > public.today_bauru() or new.since < date '1980-01-01' then
    raise exception 'Data inválida';
  end if;
  if auth.uid() is not null and (
    select count(*) from public.potholes
    where created_by = auth.uid() and created_at > now() - interval '1 day'
  ) >= 50 then
    raise exception 'Limite de 50 buracos por dia atingido';
  end if;
  return new;
end $$;

drop trigger if exists check_new_pothole on public.potholes;
create trigger check_new_pothole before insert on public.potholes
  for each row execute function public.check_new_pothole();

-- Um usuário avisa que o buraco foi consertado. Só o administrador decide.
create or replace function public.request_fix(p_pothole uuid, p_fixed_on date, p_photo text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  hole public.potholes;
begin
  if auth.uid() is null then raise exception 'Entre para continuar'; end if;
  select * into hole from public.potholes where id = p_pothole for update;
  if hole.id is null or hole.fixed_on is not null then
    raise exception 'Este buraco já foi consertado ou removido';
  end if;
  if p_fixed_on is null or p_fixed_on > public.today_bauru() or p_fixed_on < hole.since then
    raise exception 'Data inválida';
  end if;
  if (select count(*) from public.fix_requests
      where user_id = auth.uid() and created_at > now() - interval '1 day') >= 50 then
    raise exception 'Limite de 50 pedidos por dia atingido';
  end if;
  begin
    insert into public.fix_requests (pothole_id, user_id, fixed_on, photo_path)
    values (p_pothole, auth.uid(), p_fixed_on, p_photo);
  exception when unique_violation then
    raise exception 'Você já avisou sobre este buraco';
  end;
  update public.potholes set pending_fixes = pending_fixes + 1 where id = p_pothole;
end $$;

-- p_fixed_on preenchido aceita o conserto; vazio recusa os pedidos.
create or replace function public.review_fix(p_pothole uuid, p_fixed_on date default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  hole public.potholes;
begin
  if not public.is_admin() then raise exception 'Somente o administrador'; end if;
  select * into hole from public.potholes where id = p_pothole for update;
  if hole.id is null then raise exception 'Buraco não encontrado'; end if;
  if p_fixed_on > public.today_bauru() or p_fixed_on < hole.since then
    raise exception 'Data inválida';
  end if;
  update public.potholes
    set pending_fixes = 0, fixed_on = coalesce(p_fixed_on, fixed_on) where id = p_pothole;
  update public.fix_requests
    set status = case when p_fixed_on is null then 'rejected' else 'approved' end
    where pothole_id = p_pothole and status = 'pending';
end $$;

create or replace function public.reopen_pothole(p_pothole uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Somente o administrador'; end if;
  update public.potholes set fixed_on = null where id = p_pothole;
end $$;

-- ---------------------------------------------------------------- permissões

alter table public.admins enable row level security;
alter table public.potholes enable row level security;
alter table public.fix_requests enable row level security;

revoke all on public.admins, public.potholes, public.fix_requests from anon, authenticated;

-- Todos veem o mapa, mas created_by (quem cadastrou) nunca sai do banco.
grant select (id, lat, lng, severity, since, street, district, note, photo_path,
              fixed_on, pending_fixes, created_at)
  on public.potholes to anon, authenticated;
grant insert (lat, lng, severity, since, street, district, note, photo_path)
  on public.potholes to authenticated;
grant delete on public.potholes to authenticated;
grant select (id, pothole_id, fixed_on, photo_path, status, created_at)
  on public.fix_requests to authenticated;

drop policy if exists "todos veem" on public.potholes;
create policy "todos veem" on public.potholes for select to anon, authenticated using (true);
drop policy if exists "logados cadastram" on public.potholes;
create policy "logados cadastram" on public.potholes for insert to authenticated
  with check (created_by = (select auth.uid()));
drop policy if exists "admin remove" on public.potholes;
create policy "admin remove" on public.potholes for delete to authenticated
  using ((select public.is_admin()));
drop policy if exists "admin ve pedidos" on public.fix_requests;
create policy "admin ve pedidos" on public.fix_requests for select to authenticated
  using ((select public.is_admin()));

revoke execute on function public.check_new_pothole() from public, anon, authenticated;
revoke execute on function public.is_admin() from public, anon;
revoke execute on function public.request_fix(uuid, date, text) from public, anon;
revoke execute on function public.review_fix(uuid, date) from public, anon;
revoke execute on function public.reopen_pothole(uuid) from public, anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.request_fix(uuid, date, text) to authenticated;
grant execute on function public.review_fix(uuid, date) to authenticated;
grant execute on function public.reopen_pothole(uuid) to authenticated;

-- ---------------------------------------------------------------- fotos

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', true, 1048576, array['image/jpeg'])
on conflict (id) do update set public = excluded.public,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.can_upload_photo() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (
    select count(*) from storage.objects
    where bucket_id = 'fotos' and owner_id = auth.uid()::text
      and created_at > now() - interval '1 day'
  ) < 60
$$;
revoke execute on function public.can_upload_photo() from public, anon;
grant execute on function public.can_upload_photo() to authenticated;

drop policy if exists "logados enviam fotos" on storage.objects;
create policy "logados enviam fotos" on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and name ~ '^[0-9a-f-]{36}\.jpg$'
              and (select public.can_upload_photo()));
