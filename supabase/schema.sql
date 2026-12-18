-- =====================================================================
-- لقاء مصممات الأزياء — قاعدة البيانات والصلاحيات
-- يُنفَّذ مرة واحدة في Supabase: SQL Editor ← New query ← لصق ← Run
-- آمن لإعادة التنفيذ على مشروع فارغ فقط.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- الجداول
-- ---------------------------------------------------------------------
create table public.staff (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  username   text not null unique,
  role       text not null check (role in ('admin', 'helper')),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
-- حساب أدمن واحد فقط
create unique index staff_single_admin on public.staff ((true)) where role = 'admin';

create or replace function public.new_token() returns text
language sql volatile set search_path = '' as $$
  -- 16 بايت عشوائية (128 بت) بترميز base64url = 22 حرفاً
  select translate(rtrim(encode(extensions.gen_random_bytes(16), 'base64'), '='), '+/', '-_')
$$;

create table public.invitations (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(btrim(name)) between 1 and 100),
  token         text not null unique default public.new_token(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  checked_in_at timestamptz,
  checked_in_by uuid references auth.users (id) on delete set null
);
create index invitations_checked_in_at on public.invitations (checked_in_at);

create table public.card_layout (
  id         int primary key check (id = 1),
  settings   jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
insert into public.card_layout (id) values (1);

-- ---------------------------------------------------------------------
-- تطبيع النص العربي للبحث: أ/إ/آ→ا، ى→ي، ة→ه، حذف التشكيل والتطويل
-- ---------------------------------------------------------------------
create or replace function public.normalize_ar(t text) returns text
language sql immutable set search_path = '' as $$
  select lower(translate(regexp_replace(coalesce(t, ''), '[\u064B-\u0652\u0640]', '', 'g'), 'أإآىة', 'ااايه'))
$$;

-- ---------------------------------------------------------------------
-- قواعد سلامة الدعوة: الرمز يولَّد في الخادم ولا يتغير، والاسم يُقص
-- ---------------------------------------------------------------------
create or replace function public.invitations_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.name := btrim(regexp_replace(new.name, '\s+', ' ', 'g'));
  if tg_op = 'INSERT' then
    new.token := public.new_token();
    new.checked_in_at := null;
    new.checked_in_by := null;
    new.created_at := now();
  elsif new.token is distinct from old.token then
    raise exception 'token_immutable' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end $$;

create trigger invitations_guard before insert or update on public.invitations
for each row execute function public.invitations_guard();

-- ---------------------------------------------------------------------
-- الأدوار
-- ---------------------------------------------------------------------
create or replace function public.is_active_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff s where s.user_id = auth.uid() and s.active)
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff s where s.user_id = auth.uid() and s.active and s.role = 'admin')
$$;

-- ---------------------------------------------------------------------
-- RLS والصلاحيات على الجداول
-- ---------------------------------------------------------------------
alter table public.staff       enable row level security;
alter table public.invitations enable row level security;
alter table public.card_layout enable row level security;

revoke all on public.staff, public.invitations, public.card_layout from public, anon, authenticated;
-- دور الخدمة يُستخدم فقط داخل Edge Function لإدارة المساعدين (لا يصل للمتصفح أبداً)
grant all on public.staff, public.invitations, public.card_layout to service_role;
grant usage on schema public to anon, authenticated, service_role;

-- staff: قراءة فقط (صفّ المستخدم نفسه، أو الكل للأدمن). الكتابة عبر Edge Function فقط.
grant select on public.staff to authenticated;
create policy staff_read on public.staff for select to authenticated
  using (user_id = auth.uid() or (select public.is_admin()));

-- invitations: الأدمن فقط مباشرة. الحضور يتغير عبر الدوال فقط (لا صلاحية على أعمدته).
grant select, delete on public.invitations to authenticated;
grant insert (name), update (name) on public.invitations to authenticated;
create policy inv_admin_select on public.invitations for select to authenticated using ((select public.is_admin()));
create policy inv_admin_insert on public.invitations for insert to authenticated with check ((select public.is_admin()));
create policy inv_admin_update on public.invitations for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy inv_admin_delete on public.invitations for delete to authenticated using ((select public.is_admin()));

-- card_layout: الأدمن فقط
grant select, update (settings) on public.card_layout to authenticated;
create policy layout_admin_select on public.card_layout for select to authenticated using ((select public.is_admin()));
create policy layout_admin_update on public.card_layout for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create or replace function public.card_layout_touch() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
create trigger card_layout_touch before update on public.card_layout
for each row execute function public.card_layout_touch();

-- ---------------------------------------------------------------------
-- دوال الحضور (للأدمن والمساعدين الفعّالين)
-- ---------------------------------------------------------------------
create or replace function public.lookup_token(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.invitations%rowtype;
begin
  if not public.is_active_staff() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from public.invitations where token = p_token;
  if not found then return jsonb_build_object('status', 'invalid'); end if;
  return jsonb_build_object(
    'status', case when r.checked_in_at is null then 'valid' else 'already' end,
    'id', r.id, 'name', r.name, 'checked_in_at', r.checked_in_at);
end $$;

-- تحديث واحد مشروط "لم يُسجَّل بعد": مع المسح المتزامن ينجح طلب واحد فقط،
-- والطلبات الأخرى تنتظر قفل الصف ثم لا تطابق الشرط فتعيد "already".
create or replace function public.check_in_token(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.invitations%rowtype;
begin
  if not public.is_active_staff() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.invitations set checked_in_at = now(), checked_in_by = auth.uid()
    where token = p_token and checked_in_at is null
    returning * into r;
  if found then
    return jsonb_build_object('status', 'ok', 'id', r.id, 'name', r.name, 'checked_in_at', r.checked_in_at);
  end if;
  select * into r from public.invitations where token = p_token;
  if found then
    return jsonb_build_object('status', 'already', 'id', r.id, 'name', r.name, 'checked_in_at', r.checked_in_at);
  end if;
  return jsonb_build_object('status', 'invalid');
end $$;

create or replace function public.check_in_id(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.invitations%rowtype;
begin
  if not public.is_active_staff() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.invitations set checked_in_at = now(), checked_in_by = auth.uid()
    where id = p_id and checked_in_at is null
    returning * into r;
  if found then
    return jsonb_build_object('status', 'ok', 'id', r.id, 'name', r.name, 'checked_in_at', r.checked_in_at);
  end if;
  select * into r from public.invitations where id = p_id;
  if found then
    return jsonb_build_object('status', 'already', 'id', r.id, 'name', r.name, 'checked_in_at', r.checked_in_at);
  end if;
  return jsonb_build_object('status', 'invalid');
end $$;

create or replace function public.search_invitations(p_q text)
returns table (id uuid, name text, checked_in_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare q text := public.normalize_ar(btrim(coalesce(p_q, '')));
begin
  if not public.is_active_staff() then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(q) < 1 then return; end if;
  q := replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_');
  return query
    select i.id, i.name, i.checked_in_at from public.invitations i
    where public.normalize_ar(i.name) like '%' || q || '%'
    order by i.name limit 50;
end $$;

-- التراجع عن الحضور: للأدمن فقط، ويعيد تفعيل الرمز
create or replace function public.undo_check_in(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.invitations set checked_in_at = null, checked_in_by = null
    where id = p_id and checked_in_at is not null;
  if found then return jsonb_build_object('status', 'ok'); end if;
  if exists (select 1 from public.invitations where id = p_id) then
    return jsonb_build_object('status', 'not_checked_in');
  end if;
  return jsonb_build_object('status', 'invalid');
end $$;

-- لا يستدعي أحد الدوال دون تسجيل دخول
revoke execute on function
  public.new_token(), public.normalize_ar(text), public.is_active_staff(), public.is_admin(),
  public.lookup_token(text), public.check_in_token(text), public.check_in_id(uuid),
  public.search_invitations(text), public.undo_check_in(uuid)
  from public, anon;
grant execute on function
  public.is_active_staff(), public.is_admin(),
  public.lookup_token(text), public.check_in_token(text), public.check_in_id(uuid),
  public.search_invitations(text), public.undo_check_in(uuid)
  to authenticated, service_role;
-- مطلوبة داخل المحفز وRLS
grant execute on function public.new_token(), public.normalize_ar(text) to authenticated;

-- ---------------------------------------------------------------------
-- المزامنة اللحظية
-- ---------------------------------------------------------------------
alter publication supabase_realtime add table public.invitations;
