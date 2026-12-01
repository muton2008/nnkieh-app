-- ============================================================================
-- Google 登入 + 行事曆審核（取代 device_id / 雙人驗證 / WebAuthn）
-- 在 Supabase SQL Editor 執行一次。執行前請先看最底下「第一位會長」那段。
-- ============================================================================

-- 1. 使用者（所有用學校 Google 帳號登入過的人，role = member 為一般使用者）
create table if not exists app_users (
  id            uuid primary key default gen_random_uuid(),
  google_sub    text unique,                      -- Google 帳號永久識別碼，首次登入時綁定
  email         text not null unique,
  name          text not null default '',
  role          text not null default 'member',
  is_demo       boolean not null default false,   -- Google Play 審核用體驗帳號（唯讀）
  created_at    timestamptz not null default now(),
  last_login_at timestamptz,
  constraint app_users_role_check   check (role in ('member', 'editor', 'admin', 'super_admin')),
  constraint app_users_email_domain check (email = lower(email) and email like '%@ms.nnkieh.tn.edu.tw')
);

-- 2. 行事曆變更申請（也是稽核紀錄：誰、什麼時候、改了什麼、誰核准）
create table if not exists calendar_change_requests (
  id            uuid primary key default gen_random_uuid(),
  action        text not null,
  event_id      uuid,                              -- create 時為 null
  payload       jsonb not null,                    -- 提議的內容（delete 時為被刪事件的快照）
  author_id     uuid not null references app_users(id),
  status        text not null default 'pending',
  reviewer_id   uuid references app_users(id),     -- 自動發布（有權限者直接發布）時為 null
  reviewed_at   timestamptz,
  reject_reason text,
  created_at    timestamptz not null default now(),
  constraint ccr_action_check check (action in ('create', 'update', 'delete')),
  constraint ccr_status_check check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  constraint ccr_no_self_review check (reviewer_id is null or reviewer_id <> author_id)
);
create index if not exists ccr_status_created_idx on calendar_change_requests (status, created_at);
create index if not exists ccr_author_created_idx on calendar_change_requests (author_id, created_at desc);

-- 3. 兩張新表不給前端（anon key）直接讀寫：啟用 RLS 且不建立任何 policy，只有 service role 能存取
alter table app_users                enable row level security;
alter table calendar_change_requests enable row level security;

-- 4. user_profiles 改以 user_id 為主鍵（舊的 device_id 資料無法對應到帳號，會清空；
--    App 啟動後會把手機本機的設定重新同步上來）
alter table user_profiles add column if not exists user_id uuid references app_users(id) on delete cascade;
delete from user_profiles where user_id is null;
alter table user_profiles drop constraint if exists user_profiles_pkey;
alter table user_profiles drop column if exists device_id;
alter table user_profiles alter column user_id set not null;
alter table user_profiles add constraint user_profiles_pkey primary key (user_id);

-- 5. classes 的建立者改為 user；舊的 creator_device_id 保留（可為空）方便你手動轉移
alter table classes add column if not exists creator_user_id uuid references app_users(id) on delete set null;
alter table classes alter column creator_device_id drop not null;
create unique index if not exists classes_creator_semester_key
  on classes (creator_user_id, semester_tag) where creator_user_id is not null;

-- ============================================================================
-- 行事曆變更函式（交易內完成「寫入申請 + 套用到行事曆」，避免只做一半）
-- ============================================================================

-- 把一筆申請套用到 school_calendar_events
create or replace function _calendar_apply(r calendar_change_requests, p_actor text)
returns void language plpgsql set search_path = public as $$
begin
  if r.action = 'create' then
    insert into school_calendar_events
      (date, end_date, start_time, end_time, title, description, category, target_audience,
       updated_at, updated_by, is_deleted)
    values (
      (r.payload->>'date')::date,
      nullif(r.payload->>'end_date', '')::date,
      nullif(r.payload->>'start_time', ''),
      nullif(r.payload->>'end_time', ''),
      r.payload->>'title',
      nullif(r.payload->>'description', ''),
      coalesce(nullif(r.payload->>'category', ''), '其他'),
      coalesce(nullif(r.payload->>'target_audience', ''), '全校'),
      now(), p_actor, false
    );
  elsif r.action = 'update' then
    update school_calendar_events set
      date            = (r.payload->>'date')::date,
      end_date        = nullif(r.payload->>'end_date', '')::date,
      start_time      = nullif(r.payload->>'start_time', ''),
      end_time        = nullif(r.payload->>'end_time', ''),
      title           = r.payload->>'title',
      description     = nullif(r.payload->>'description', ''),
      category        = coalesce(nullif(r.payload->>'category', ''), '其他'),
      target_audience = coalesce(nullif(r.payload->>'target_audience', ''), '全校'),
      updated_at      = now(),
      updated_by      = p_actor
    where id = r.event_id and is_deleted = false;
    if not found then raise exception 'event_missing'; end if;
  elsif r.action = 'delete' then
    update school_calendar_events
       set is_deleted = true, updated_at = now(), updated_by = p_actor
     where id = r.event_id and is_deleted = false;
    if not found then raise exception 'event_missing'; end if;
  end if;
end $$;

-- 送出變更（只有職員）。p_direct = true 代表作者有「直接發布」權限（由後端依政策決定，目前沒有任何角色），
-- 立即生效並留下紀錄；否則進入待審核，行事曆維持原樣，直到別人核准。
create or replace function submit_calendar_change(
  p_author uuid, p_action text, p_event_id uuid, p_payload jsonb, p_direct boolean
) returns jsonb language plpgsql set search_path = public as $$
declare
  r calendar_change_requests%rowtype;
  v_role text;
begin
  if p_action not in ('create', 'update', 'delete') then raise exception 'invalid_action'; end if;

  -- 只有職員能送出行事曆變更
  select role into v_role from app_users where id = p_author;
  if v_role is null or v_role = 'member' then raise exception 'not_submitter'; end if;
  if p_action <> 'create' then
    if p_event_id is null then raise exception 'event_required'; end if;
    if not exists (select 1 from school_calendar_events where id = p_event_id and is_deleted = false) then
      raise exception 'event_missing';
    end if;
  end if;

  -- 防止灌爆審核佇列
  if not p_direct and (
    select count(*) from calendar_change_requests where author_id = p_author and status = 'pending'
  ) >= 20 then
    raise exception 'too_many_pending';
  end if;

  insert into calendar_change_requests (action, event_id, payload, author_id)
  values (p_action, p_event_id, p_payload, p_author)
  returning * into r;

  if p_direct then
    perform _calendar_apply(r, p_author::text);
    update calendar_change_requests set status = 'approved', reviewed_at = now() where id = r.id;
    return jsonb_build_object('change_id', r.id, 'status', 'approved');
  end if;

  return jsonb_build_object('change_id', r.id, 'status', 'pending');
end $$;

-- 審核：approve / reject（需為非本人的副會長/部長以上）或 withdraw（只有作者本人）
create or replace function review_calendar_change(
  p_id uuid, p_reviewer uuid, p_decision text, p_reason text default null
) returns jsonb language plpgsql set search_path = public as $$
declare
  r calendar_change_requests%rowtype;
  v_role text;
begin
  if p_decision not in ('approve', 'reject', 'withdraw') then raise exception 'invalid_decision'; end if;

  select * into r from calendar_change_requests where id = p_id for update;   -- 鎖住，避免兩人同時審
  if not found then raise exception 'not_found'; end if;
  if r.status <> 'pending' then raise exception 'not_pending'; end if;

  if p_decision = 'withdraw' then
    if r.author_id <> p_reviewer then raise exception 'not_author'; end if;
    update calendar_change_requests set status = 'withdrawn', reviewed_at = now() where id = p_id;
    return jsonb_build_object('status', 'withdrawn');
  end if;

  -- 最後一道防線（後端也會先檢查角色）：審核者必須是副會長/部長以上（組員不行），而且不是作者本人
  select role into v_role from app_users where id = p_reviewer;
  if v_role is null or v_role not in ('admin', 'super_admin') then raise exception 'not_approver'; end if;
  if r.author_id = p_reviewer then raise exception 'self_review'; end if;

  if p_decision = 'reject' then
    update calendar_change_requests
       set status = 'rejected', reviewer_id = p_reviewer, reviewed_at = now(),
           reject_reason = left(nullif(btrim(p_reason), ''), 200)
     where id = p_id;
    return jsonb_build_object('status', 'rejected');
  end if;

  begin
    perform _calendar_apply(r, p_reviewer::text);
  exception when raise_exception then
    if sqlerrm = 'event_missing' then
      update calendar_change_requests
         set status = 'rejected', reviewer_id = p_reviewer, reviewed_at = now(),
             reject_reason = '原事件已不存在或已被刪除'
       where id = p_id;
      return jsonb_build_object('status', 'stale');
    end if;
    raise;
  end;

  update calendar_change_requests
     set status = 'approved', reviewer_id = p_reviewer, reviewed_at = now()
   where id = p_id;
  return jsonb_build_object('status', 'approved');
end $$;

-- 會長移交（同一個交易內完成，不會出現兩個會長或沒有會長）
create or replace function handover_super_admin(p_old uuid, p_new uuid)
returns void language plpgsql set search_path = public as $$
declare
  v_old_role text; v_new_role text; v_new_sub text;
begin
  select role into v_old_role from app_users where id = p_old for update;
  if v_old_role is distinct from 'super_admin' then raise exception 'not_super_admin'; end if;

  select role, google_sub into v_new_role, v_new_sub from app_users where id = p_new for update;
  if not found then raise exception 'target_missing'; end if;
  if v_new_role = 'member' then raise exception 'target_not_staff'; end if;
  if v_new_sub is null then raise exception 'target_never_logged_in'; end if;

  update app_users set role = 'admin'       where id = p_old;
  update app_users set role = 'super_admin' where id = p_new;
end $$;

-- 這些函式只准後端（service role）呼叫。Supabase 預設會讓 anon / authenticated 也能呼叫 public 的函式，
-- 若不撤銷，任何人拿公開的 anon key 就能直接呼叫 review_calendar_change 並偽造審核者。
do $$
declare fn text;
begin
  foreach fn in array array[
    '_calendar_apply(calendar_change_requests,text)',
    'submit_calendar_change(uuid,text,uuid,jsonb,boolean)',
    'review_calendar_change(uuid,uuid,text,text)',
    'handover_super_admin(uuid,uuid)'
  ] loop
    execute format('revoke all on function %s from public', fn);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function %s from anon', fn);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on function %s from authenticated', fn);
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', fn);
    end if;
  end loop;
end $$;

-- ============================================================================
-- 第一位會長：執行前請改成真正的學校信箱，否則沒有人能管理職員
-- 其他職員可以由會長登入後在 App 內用信箱新增，不用再手動 insert
-- ============================================================================
-- insert into app_users (email, name, role) values ('你的帳號@ms.nnkieh.tn.edu.tw', '會長', 'super_admin');

-- 確認新版運作正常之後，可以清掉舊的驗證資料表（不要太早刪，留著方便對照）：
-- drop table if exists admin_webauthn_credentials, webauthn_challenges, auth_requests, admin_users;
