-- 情侶空間優化：心情狀態、想你按鈕、照片牆／回憶時間軸、一起清單分類。
-- 在 20261218150000_couple_sync.sql 之後執行一次即可。
-- 冷靜室仍刻意不建表，只留在使用者自己的裝置。

-- 一起清單：分類與目標日期。舊資料自動歸到「日常」。
alter table public.wishes
  add column if not exists category text not null default 'daily',
  add column if not exists target_date date;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'wishes_category_check'
      and conrelid = 'public.wishes'::regclass
  ) then
    alter table public.wishes
      add constraint wishes_category_check
      check (category in ('date', 'food', 'trip', 'daily', 'dream'));
  end if;
end;
$$;

create index if not exists wishes_couple_category_idx
  on public.wishes (couple_id, category, done);

-- 心情狀態：每位成員在自己的空間保留最新一筆。
create table if not exists public.mood_statuses (
  couple_id uuid not null references public.couples(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  mood text not null check (
    mood in ('sunny', 'happy', 'calm', 'miss', 'tired', 'sad', 'angry', 'busy')
  ),
  note text not null default '' check (char_length(btrim(note)) <= 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (couple_id, user_id)
);

-- 想你按鈕：每次按下留一筆事件，兩人都能即時看到與統計。
create table if not exists public.miss_you_events (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists miss_you_couple_created_idx
  on public.miss_you_events (couple_id, created_at desc);

-- 回憶時間軸：照片本體放私人 Storage bucket，這裡只存中繼資料與路徑。
create table if not exists public.memories (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  note text not null default '' check (char_length(btrim(note)) <= 500),
  memory_date date not null,
  storage_path text not null unique check (
    storage_path like (couple_id::text || '/%')
  ),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists memories_couple_date_idx
  on public.memories (couple_id, memory_date desc, created_at desc);

drop trigger if exists mood_statuses_set_updated_at on public.mood_statuses;
create trigger mood_statuses_set_updated_at
before update on public.mood_statuses
for each row execute function public.set_updated_at();

drop trigger if exists memories_set_updated_at on public.memories;
create trigger memories_set_updated_at
before update on public.memories
for each row execute function public.set_updated_at();

-- 願望清單仍只允許切換完成狀態；分類與目標日期建立後不可藉 API 竄改。
create or replace function public.protect_wish_immutable_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id <> old.id
     or new.couple_id <> old.couple_id
     or new.text <> old.text
     or new.category <> old.category
     or new.target_date is distinct from old.target_date
     or new.created_by is distinct from old.created_by
     or new.created_at <> old.created_at then
    raise exception 'wish_immutable_fields';
  end if;
  return new;
end;
$$;

alter table public.mood_statuses enable row level security;
alter table public.miss_you_events enable row level security;
alter table public.memories enable row level security;

drop policy if exists "mood_statuses_select_members" on public.mood_statuses;
create policy "mood_statuses_select_members"
on public.mood_statuses for select to authenticated
using (public.is_couple_member(couple_id));

drop policy if exists "mood_statuses_insert_own" on public.mood_statuses;
create policy "mood_statuses_insert_own"
on public.mood_statuses for insert to authenticated
with check (
  public.is_couple_member(couple_id)
  and user_id = auth.uid()
);

drop policy if exists "mood_statuses_update_own" on public.mood_statuses;
create policy "mood_statuses_update_own"
on public.mood_statuses for update to authenticated
using (
  public.is_couple_member(couple_id)
  and user_id = auth.uid()
)
with check (
  public.is_couple_member(couple_id)
  and user_id = auth.uid()
);

drop policy if exists "mood_statuses_delete_own" on public.mood_statuses;
create policy "mood_statuses_delete_own"
on public.mood_statuses for delete to authenticated
using (user_id = auth.uid());

drop policy if exists "miss_you_select_members" on public.miss_you_events;
create policy "miss_you_select_members"
on public.miss_you_events for select to authenticated
using (public.is_couple_member(couple_id));

drop policy if exists "miss_you_insert_own" on public.miss_you_events;
create policy "miss_you_insert_own"
on public.miss_you_events for insert to authenticated
with check (
  public.is_couple_member(couple_id)
  and sender_id = auth.uid()
);

-- 想你紀錄不提供 update/delete policy，避免事後改掉或刪掉對方收到的心意。

drop policy if exists "memories_select_members" on public.memories;
create policy "memories_select_members"
on public.memories for select to authenticated
using (public.is_couple_member(couple_id));

drop policy if exists "memories_insert_members" on public.memories;
create policy "memories_insert_members"
on public.memories for insert to authenticated
with check (
  public.is_couple_member(couple_id)
  and created_by = auth.uid()
  and storage_path like (couple_id::text || '/' || auth.uid()::text || '/%')
);

-- 只有上傳者能刪除自己的回憶；共同瀏覽不受影響。
drop policy if exists "memories_delete_creator" on public.memories;
create policy "memories_delete_creator"
on public.memories for delete to authenticated
using (
  public.is_couple_member(couple_id)
  and created_by = auth.uid()
);

revoke all on table public.mood_statuses from anon, authenticated;
revoke all on table public.miss_you_events from anon, authenticated;
revoke all on table public.memories from anon, authenticated;

grant select, insert, update, delete on table public.mood_statuses to authenticated;
grant select, insert on table public.miss_you_events to authenticated;
grant select, insert, delete on table public.memories to authenticated;

-- 私人照片 bucket：路徑格式固定為 <couple_id>/<user_id>/<file>。
insert into storage.buckets (
  id, name, public, file_size_limit, allowed_mime_types
) values (
  'couple-memories',
  'couple-memories',
  false,
  8388608,
  array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;


-- 安全解析照片路徑第一段，避免其他 bucket 的非 UUID 路徑讓 policy 轉型失敗。
create or replace function public.couple_id_from_storage_path(object_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when split_part(object_name, '/', 1) ~
      '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    then split_part(object_name, '/', 1)::uuid
    else null
  end;
$$;

revoke all on function public.couple_id_from_storage_path(text) from public, anon;
grant execute on function public.couple_id_from_storage_path(text) to authenticated;

drop policy if exists "couple_memories_storage_select_members" on storage.objects;
create policy "couple_memories_storage_select_members"
on storage.objects for select to authenticated
using (
  bucket_id = 'couple-memories'
  and public.is_couple_member(public.couple_id_from_storage_path(name))
);

drop policy if exists "couple_memories_storage_insert_own" on storage.objects;
create policy "couple_memories_storage_insert_own"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'couple-memories'
  and public.is_couple_member(public.couple_id_from_storage_path(name))
  and (storage.foldername(name))[2] = auth.uid()::text
);

drop policy if exists "couple_memories_storage_delete_own" on storage.objects;
create policy "couple_memories_storage_delete_own"
on storage.objects for delete to authenticated
using (
  bucket_id = 'couple-memories'
  and public.is_couple_member(public.couple_id_from_storage_path(name))
  and (storage.foldername(name))[2] = auth.uid()::text
);

-- 離開空間時清掉自己的心情與每日回答；回憶、想你紀錄與共同清單保留給留下的人。
-- 若最後一人離開，couples 刪除會連帶清掉共同資料表；Storage 照片需另由管理員清理。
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

  delete from public.mood_statuses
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

revoke all on function public.leave_couple() from public, anon;
grant execute on function public.leave_couple() to authenticated;

alter table public.mood_statuses replica identity full;
alter table public.miss_you_events replica identity full;
alter table public.memories replica identity full;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'mood_statuses',
    'miss_you_events',
    'memories'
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
