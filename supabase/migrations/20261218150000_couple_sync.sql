-- 情侶空間 Supabase 同步
-- 在 Supabase SQL Editor 執行一次即可。
-- 冷靜室刻意不建表：內容只留在使用者自己的瀏覽器 localStorage。

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.couples (
  id uuid primary key default gen_random_uuid(),
  invite_code_hash text unique,
  invite_expires_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (invite_code_hash is null and invite_expires_at is null)
    or (invite_code_hash is not null and invite_expires_at is not null)
  )
);

create table if not exists public.couple_members (
  couple_id uuid not null references public.couples(id) on delete cascade,
  user_id uuid not null unique references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (couple_id, user_id)
);

create table if not exists public.countdowns (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  type text not null check (type in ('meet', 'anniversary', 'trip')),
  event_date date not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.wishes (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples(id) on delete cascade,
  text text not null check (char_length(btrim(text)) between 1 and 160),
  done boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  completed_by uuid references auth.users(id) on delete set null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (done = false and completed_at is null and completed_by is null)
    or (done = true and completed_at is not null)
  )
);

create table if not exists public.daily_answers (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  answer_date date not null,
  answer text not null check (char_length(btrim(answer)) between 1 and 2000),
  created_at timestamptz not null default now(),
  unique (couple_id, answer_date, user_id)
);

create index if not exists couple_members_couple_idx
  on public.couple_members (couple_id);
create index if not exists countdowns_couple_created_idx
  on public.countdowns (couple_id, created_at);
create index if not exists wishes_couple_created_idx
  on public.wishes (couple_id, created_at);
create index if not exists daily_answers_couple_date_idx
  on public.daily_answers (couple_id, answer_date);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

drop trigger if exists couples_set_updated_at on public.couples;
create trigger couples_set_updated_at
before update on public.couples
for each row execute function public.set_updated_at();

drop trigger if exists countdowns_set_updated_at on public.countdowns;
create trigger countdowns_set_updated_at
before update on public.countdowns
for each row execute function public.set_updated_at();

drop trigger if exists wishes_set_updated_at on public.wishes;
create trigger wishes_set_updated_at
before update on public.wishes
for each row execute function public.set_updated_at();

-- 願望清單只允許切換完成狀態，不允許藉 API 改文字或搬到別的空間。
create or replace function public.protect_wish_immutable_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id <> old.id
     or new.couple_id <> old.couple_id
     or new.text <> old.text
     or new.created_by is distinct from old.created_by
     or new.created_at <> old.created_at then
    raise exception 'wish_immutable_fields';
  end if;
  return new;
end;
$$;

drop trigger if exists wishes_protect_immutable_fields on public.wishes;
create trigger wishes_protect_immutable_fields
before update on public.wishes
for each row execute function public.protect_wish_immutable_fields();

-- 新使用者註冊時自動建立 profile；前端也會 upsert 補齊，雙重保險。
create or replace function public.handle_new_couple_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(
      coalesce(
        nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
        nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
        '我'
      ),
      40
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_couple_profile on auth.users;
create trigger on_auth_user_created_couple_profile
after insert on auth.users
for each row execute function public.handle_new_couple_user();

-- RLS helper 用 security definer 避免 couple_members policy 遞迴。
create or replace function public.is_couple_member(target_couple_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.couple_members
    where couple_id = target_couple_id
      and user_id = auth.uid()
  );
$$;

-- 每日一問：自己還沒回答前，連 API 都讀不到對方答案。
create or replace function public.has_own_daily_answer(
  target_couple_id uuid,
  target_answer_date date
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.daily_answers
    where couple_id = target_couple_id
      and answer_date = target_answer_date
      and user_id = auth.uid()
  );
$$;

alter table public.profiles enable row level security;
alter table public.couples enable row level security;
alter table public.couple_members enable row level security;
alter table public.countdowns enable row level security;
alter table public.wishes enable row level security;
alter table public.daily_answers enable row level security;

drop policy if exists "profiles_select_self_or_partner" on public.profiles;
create policy "profiles_select_self_or_partner"
on public.profiles for select to authenticated
using (
  id = auth.uid()
  or exists (
    select 1
    from public.couple_members mine
    join public.couple_members partner
      on partner.couple_id = mine.couple_id
    where mine.user_id = auth.uid()
      and partner.user_id = profiles.id
  )
);

drop policy if exists "profiles_insert_self" on public.profiles;
create policy "profiles_insert_self"
on public.profiles for insert to authenticated
with check (id = auth.uid());

drop policy if exists "profiles_update_self" on public.profiles;
create policy "profiles_update_self"
on public.profiles for update to authenticated
using (id = auth.uid())
with check (id = auth.uid());

drop policy if exists "couples_select_members" on public.couples;
create policy "couples_select_members"
on public.couples for select to authenticated
using (public.is_couple_member(id));

drop policy if exists "couple_members_select_members" on public.couple_members;
create policy "couple_members_select_members"
on public.couple_members for select to authenticated
using (public.is_couple_member(couple_id));

drop policy if exists "countdowns_select_members" on public.countdowns;
create policy "countdowns_select_members"
on public.countdowns for select to authenticated
using (public.is_couple_member(couple_id));

drop policy if exists "countdowns_insert_members" on public.countdowns;
create policy "countdowns_insert_members"
on public.countdowns for insert to authenticated
with check (
  public.is_couple_member(couple_id)
  and created_by = auth.uid()
);

drop policy if exists "countdowns_delete_members" on public.countdowns;
create policy "countdowns_delete_members"
on public.countdowns for delete to authenticated
using (public.is_couple_member(couple_id));

drop policy if exists "wishes_select_members" on public.wishes;
create policy "wishes_select_members"
on public.wishes for select to authenticated
using (public.is_couple_member(couple_id));

drop policy if exists "wishes_insert_members" on public.wishes;
create policy "wishes_insert_members"
on public.wishes for insert to authenticated
with check (
  public.is_couple_member(couple_id)
  and created_by = auth.uid()
  and (
    (done = false and completed_by is null and completed_at is null)
    or (done = true and completed_by = auth.uid() and completed_at is not null)
  )
);

drop policy if exists "wishes_update_members" on public.wishes;
create policy "wishes_update_members"
on public.wishes for update to authenticated
using (public.is_couple_member(couple_id))
with check (
  public.is_couple_member(couple_id)
  and (
    (done = false and completed_by is null and completed_at is null)
    or (done = true and completed_by = auth.uid() and completed_at is not null)
  )
);

drop policy if exists "wishes_delete_members" on public.wishes;
create policy "wishes_delete_members"
on public.wishes for delete to authenticated
using (public.is_couple_member(couple_id));

drop policy if exists "daily_answers_select_after_own_answer" on public.daily_answers;
create policy "daily_answers_select_after_own_answer"
on public.daily_answers for select to authenticated
using (
  public.is_couple_member(couple_id)
  and (
    user_id = auth.uid()
    or public.has_own_daily_answer(couple_id, answer_date)
  )
);

drop policy if exists "daily_answers_insert_own" on public.daily_answers;
create policy "daily_answers_insert_own"
on public.daily_answers for insert to authenticated
with check (
  public.is_couple_member(couple_id)
  and user_id = auth.uid()
  and answer_date <= (now() at time zone 'Asia/Taipei')::date + 1
);

-- 每日回答送出後不可修改或刪除，避免看完對方答案再改自己的。
-- 因此刻意不建立 daily_answers update / delete policy。

revoke all on table public.profiles from anon, authenticated;
revoke all on table public.couples from anon, authenticated;
revoke all on table public.couple_members from anon, authenticated;
revoke all on table public.countdowns from anon, authenticated;
revoke all on table public.wishes from anon, authenticated;
revoke all on table public.daily_answers from anon, authenticated;

grant select, insert, update on table public.profiles to authenticated;
grant select on table public.couples to authenticated;
grant select on table public.couple_members to authenticated;
grant select, insert, delete on table public.countdowns to authenticated;
grant select, insert, update, delete on table public.wishes to authenticated;
grant select, insert on table public.daily_answers to authenticated;

revoke all on function public.is_couple_member(uuid) from public, anon;
revoke all on function public.has_own_daily_answer(uuid, date) from public, anon;
grant execute on function public.is_couple_member(uuid) to authenticated;
grant execute on function public.has_own_daily_answer(uuid, date) to authenticated;

create or replace function public.normalize_invite_code(raw_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select upper(regexp_replace(coalesce(raw_code, ''), '[^A-Za-z0-9]', '', 'g'));
$$;

create or replace function public.generate_invite_code()
returns text
language plpgsql
volatile
security definer
set search_path = public, extensions
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  bytes bytea := gen_random_bytes(10);
  result text := '';
  i integer;
begin
  for i in 0..9 loop
    result := result || substr(alphabet, 1 + (get_byte(bytes, i) % 32), 1);
  end loop;
  return result;
end;
$$;

create or replace function public.invite_code_hash(raw_code text)
returns text
language sql
immutable
set search_path = public, extensions
as $$
  select encode(digest(public.normalize_invite_code(raw_code), 'sha256'), 'hex');
$$;

revoke all on function public.normalize_invite_code(text) from public, anon, authenticated;
revoke all on function public.generate_invite_code() from public, anon, authenticated;
revoke all on function public.invite_code_hash(text) from public, anon, authenticated;

-- 建立情侶空間並回傳一次性配對碼；若已建立但對方還沒加入，
-- 再次呼叫會換一組新碼，舊碼立即失效。配對碼只存 SHA-256 hash。
create or replace function public.create_couple_invite()
returns table (
  result_couple_id uuid,
  result_invite_code text,
  result_invite_expires_at timestamptz
)
language plpgsql
volatile
security definer
set search_path = public, extensions
as $$
declare
  current_user_id uuid := auth.uid();
  existing_couple_id uuid;
  member_count integer;
  plain_code text;
  code_hash text;
  expires_at timestamptz := now() + interval '7 days';
  attempt integer;
begin
  if current_user_id is null then
    raise exception 'not_authenticated';
  end if;

  select couple_id into existing_couple_id
  from public.couple_members
  where user_id = current_user_id;

  if existing_couple_id is not null then
    select count(*) into member_count
    from public.couple_members
    where couple_id = existing_couple_id;

    if member_count >= 2 then
      raise exception 'already_paired';
    end if;
  end if;

  for attempt in 1..10 loop
    plain_code := public.generate_invite_code();
    code_hash := public.invite_code_hash(plain_code);

    begin
      if existing_couple_id is null then
        insert into public.couples (invite_code_hash, invite_expires_at, created_by)
        values (code_hash, expires_at, current_user_id)
        returning id into existing_couple_id;

        insert into public.couple_members (couple_id, user_id)
        values (existing_couple_id, current_user_id);
      else
        update public.couples
        set invite_code_hash = code_hash,
            invite_expires_at = expires_at
        where id = existing_couple_id;
      end if;

      return query select existing_couple_id, plain_code, expires_at;
      return;
    exception when unique_violation then
      -- 配對碼 hash 撞號或同時建立空間；重新產生 / 重新讀取成員狀態。
      select couple_id into existing_couple_id
      from public.couple_members
      where user_id = current_user_id;

      if existing_couple_id is not null then
        select count(*) into member_count
        from public.couple_members
        where couple_id = existing_couple_id;
        if member_count >= 2 then
          raise exception 'already_paired';
        end if;
      end if;
    end;
  end loop;

  raise exception 'invite_code_generation_failed';
end;
$$;

create or replace function public.join_couple(raw_invite_code text)
returns uuid
language plpgsql
volatile
security definer
set search_path = public, extensions
as $$
declare
  current_user_id uuid := auth.uid();
  target_couple_id uuid;
  member_count integer;
begin
  if current_user_id is null then
    raise exception 'not_authenticated';
  end if;

  if exists (
    select 1 from public.couple_members where user_id = current_user_id
  ) then
    raise exception 'already_member';
  end if;

  if char_length(public.normalize_invite_code(raw_invite_code)) <> 10 then
    raise exception 'invalid_or_expired_code';
  end if;

  select id into target_couple_id
  from public.couples
  where invite_code_hash = public.invite_code_hash(raw_invite_code)
    and invite_expires_at > now()
  for update;

  if target_couple_id is null then
    raise exception 'invalid_or_expired_code';
  end if;

  select count(*) into member_count
  from public.couple_members
  where couple_id = target_couple_id;

  if member_count >= 2 then
    raise exception 'couple_full';
  end if;

  insert into public.couple_members (couple_id, user_id)
  values (target_couple_id, current_user_id);

  -- 配對完成後立即作廢配對碼，不能再讓第三人使用。
  update public.couples
  set invite_code_hash = null,
      invite_expires_at = null
  where id = target_couple_id;

  return target_couple_id;
end;
$$;

-- 離開空間時刪除自己的每日回答；共同倒數與願望保留給留下的人。
-- 若是最後一人離開，整個空間與共同資料一併刪除。
create or replace function public.leave_couple()
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  existing_couple_id uuid;
  remaining_count integer;
begin
  if current_user_id is null then
    raise exception 'not_authenticated';
  end if;

  select couple_id into existing_couple_id
  from public.couple_members
  where user_id = current_user_id;

  if existing_couple_id is null then
    return false;
  end if;

  delete from public.daily_answers
  where couple_id = existing_couple_id
    and user_id = current_user_id;

  delete from public.couple_members
  where couple_id = existing_couple_id
    and user_id = current_user_id;

  select count(*) into remaining_count
  from public.couple_members
  where couple_id = existing_couple_id;

  if remaining_count = 0 then
    delete from public.couples where id = existing_couple_id;
  else
    update public.couples
    set invite_code_hash = null,
        invite_expires_at = null
    where id = existing_couple_id;
  end if;

  return true;
end;
$$;

revoke all on function public.create_couple_invite() from public, anon;
revoke all on function public.join_couple(text) from public, anon;
revoke all on function public.leave_couple() from public, anon;
grant execute on function public.create_couple_invite() to authenticated;
grant execute on function public.join_couple(text) to authenticated;
grant execute on function public.leave_couple() to authenticated;

-- Realtime：刪除事件需要完整舊列才能依 couple_id 過濾與刷新。
alter table public.couple_members replica identity full;
alter table public.countdowns replica identity full;
alter table public.wishes replica identity full;
alter table public.daily_answers replica identity full;
alter table public.profiles replica identity full;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'couple_members',
    'countdowns',
    'wishes',
    'daily_answers',
    'profiles'
  ] loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = table_name
    ) then
      execute format(
        'alter publication supabase_realtime add table public.%I',
        table_name
      );
    end if;
  end loop;
end;
$$;
