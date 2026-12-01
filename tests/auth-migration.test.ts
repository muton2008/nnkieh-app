// @vitest-environment node
/**
 * 用 PGlite（WASM 版 PostgreSQL）實際執行 supabase/auth-migration.sql，
 * 驗證行事曆審核規則是在資料庫層就守得住，而不是只靠前端或 API 檢查。
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";

const MIGRATION = readFileSync(join(__dirname, "../supabase/auth-migration.sql"), "utf8");

// 舊版資料表（只放遷移會用到的欄位）
const LEGACY_SCHEMA = `
  create table school_calendar_events (
    id uuid primary key default gen_random_uuid(),
    date date not null, end_date date, start_time text, end_time text,
    title text not null, description text, category text default '其他',
    target_audience text default '全校', is_deleted boolean not null default false,
    updated_at timestamptz default now(), updated_by text
  );
  create table user_profiles (
    device_id text primary key, division text, notify_all boolean,
    notify_categories jsonb, fcm_token text, updated_at timestamptz default now()
  );
  create table classes (
    id uuid primary key default gen_random_uuid(), invite_code text unique,
    creator_device_id text not null, semester_tag text, class_name text, schedule jsonb
  );
  insert into user_profiles (device_id) values ('legacy-device');
`;

let db: PGlite;
let seq = 0;

async function addUser(role: string, opts: { sub?: string | null } = {}) {
  seq += 1;
  const sub = opts.sub === undefined ? `sub-${seq}` : opts.sub;
  const res = await db.query<{ id: string }>(
    `insert into app_users (email, name, role, google_sub)
     values ($1, $2, $3, $4) returning id`,
    [`u${seq}@ms.nnkieh.tn.edu.tw`, `user${seq}`, role, sub]
  );
  return res.rows[0].id;
}

async function addEvent(title = "段考") {
  const res = await db.query<{ id: string }>(
    `insert into school_calendar_events (date, title) values ('2027-01-10', $1) returning id`,
    [title]
  );
  return res.rows[0].id;
}

const payload = (title: string) =>
  JSON.stringify({ date: "2027-01-12", end_date: "2027-01-12", title, category: "考試", target_audience: "全校" });

async function submit(author: string, action: string, eventId: string | null, title: string, direct = false) {
  const res = await db.query<{ r: { change_id: string; status: string } }>(
    `select submit_calendar_change($1, $2, $3, $4::jsonb, $5) as r`,
    [author, action, eventId, payload(title), direct]
  );
  return res.rows[0].r;
}

async function review(id: string, reviewer: string, decision: string, reason: string | null = null) {
  const res = await db.query<{ r: { status: string } }>(
    `select review_calendar_change($1, $2, $3, $4) as r`,
    [id, reviewer, decision, reason]
  );
  return res.rows[0].r;
}

async function eventTitle(id: string) {
  const res = await db.query<{ title: string; is_deleted: boolean }>(
    `select title, is_deleted from school_calendar_events where id = $1`,
    [id]
  );
  return res.rows[0];
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(LEGACY_SCHEMA);
  await db.exec(MIGRATION);
}, 60_000);

describe("遷移本身", () => {
  it("可以重複執行而不出錯", async () => {
    await db.exec(MIGRATION);
  });

  it("舊的 device_id 資料被清空，user_profiles 改以 user_id 為主鍵", async () => {
    const rows = await db.query(`select count(*)::int as n from user_profiles`);
    expect((rows.rows[0] as { n: number }).n).toBe(0);
    const cols = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns where table_name = 'user_profiles'`
    );
    const names = cols.rows.map((c) => c.column_name);
    expect(names).toContain("user_id");
    expect(names).not.toContain("device_id");
  });

  it("app_users 只接受學校網域、且信箱必須小寫", async () => {
    await expect(
      db.query(`insert into app_users (email) values ('someone@gmail.com')`)
    ).rejects.toThrow(/app_users_email_domain/);
    await expect(
      db.query(`insert into app_users (email) values ('Upper@ms.nnkieh.tn.edu.tw')`)
    ).rejects.toThrow(/app_users_email_domain/);
  });
});

describe("只有職員能送出變更", () => {
  it("一般使用者不能送出任何變更", async () => {
    const member = await addUser("member");
    const eventId = await addEvent("不能動");
    for (const action of ["create", "update", "delete"]) {
      await expect(
        submit(member, action, action === "create" ? null : eventId, "想改")
      ).rejects.toThrow(/not_submitter/);
    }
    expect((await eventTitle(eventId)).title).toBe("不能動");
  });

  it("不存在的使用者不能送出", async () => {
    await expect(
      submit("00000000-0000-0000-0000-000000000000", "create", null, "x")
    ).rejects.toThrow(/not_submitter/);
  });
});

describe("職員送出變更 → 待審核", () => {
  it("進入待審核，行事曆內容維持原樣", async () => {
    const member = await addUser("editor");
    const eventId = await addEvent("原標題");

    const result = await submit(member, "update", eventId, "新標題");
    expect(result.status).toBe("pending");
    expect((await eventTitle(eventId)).title).toBe("原標題");
  });

  it("新增事件在核准前不會出現在行事曆", async () => {
    const member = await addUser("editor");
    const before = await db.query<{ n: number }>(`select count(*)::int as n from school_calendar_events`);
    await submit(member, "create", null, "社團成發");
    const after = await db.query<{ n: number }>(`select count(*)::int as n from school_calendar_events`);
    expect(after.rows[0].n).toBe(before.rows[0].n);
  });

  it("同時最多 20 筆待審核", async () => {
    const member = await addUser("editor");
    for (let i = 0; i < 20; i++) await submit(member, "create", null, `事件${i}`);
    await expect(submit(member, "create", null, "第21筆")).rejects.toThrow(/too_many_pending/);
  });

  it("修改不存在的事件會被拒絕", async () => {
    const member = await addUser("editor");
    await expect(
      submit(member, "update", "00000000-0000-0000-0000-000000000000", "x")
    ).rejects.toThrow(/event_missing/);
  });
});

describe("審核規則", () => {
  it("非本人的職員核准後才套用到行事曆，並記錄審核者", async () => {
    const member = await addUser("editor");
    const staff = await addUser("admin");
    const eventId = await addEvent("原標題");

    const { change_id } = await submit(member, "update", eventId, "核准後標題");
    const result = await review(change_id, staff, "approve");

    expect(result.status).toBe("approved");
    expect((await eventTitle(eventId)).title).toBe("核准後標題");
    const row = await db.query<{ status: string; reviewer_id: string }>(
      `select status, reviewer_id from calendar_change_requests where id = $1`, [change_id]
    );
    expect(row.rows[0]).toMatchObject({ status: "approved", reviewer_id: staff });
  });

  it("作者不能核准自己的變更（即使是職員）", async () => {
    const staff = await addUser("admin");
    const eventId = await addEvent("原標題");

    // 直接呼叫函式模擬「職員的變更也要別人審」的政策
    const { change_id } = await submit(staff, "update", eventId, "自己改的", false);
    await expect(review(change_id, staff, "approve")).rejects.toThrow(/self_review/);
    expect((await eventTitle(eventId)).title).toBe("原標題");
  });

  it("組員不能審核（即使不是作者本人）", async () => {
    const author = await addUser("editor");
    const otherEditor = await addUser("editor");
    const { change_id } = await submit(author, "create", null, "x");
    await expect(review(change_id, otherEditor, "approve")).rejects.toThrow(/not_approver/);
    await expect(review(change_id, otherEditor, "reject")).rejects.toThrow(/not_approver/);
  });

  it("一般使用者不能審核", async () => {
    const author = await addUser("editor");
    const member = await addUser("editor");
    const { change_id } = await submit(author, "create", null, "x");
    await expect(review(change_id, member, "approve")).rejects.toThrow(/not_approver/);
  });

  it("會長可以審核組員的變更", async () => {
    const author = await addUser("editor");
    const boss = await addUser("super_admin");
    const { change_id } = await submit(author, "create", null, "會長核准");
    expect((await review(change_id, boss, "approve")).status).toBe("approved");
  });

  it("副會長/部長的變更也要別人核准：另一位副會長可以，自己不行", async () => {
    const adminA = await addUser("admin");
    const adminB = await addUser("admin");
    const { change_id } = await submit(adminA, "create", null, "管理員自己的變更");
    await expect(review(change_id, adminA, "approve")).rejects.toThrow(/self_review/);
    expect((await review(change_id, adminB, "approve")).status).toBe("approved");
  });

  it("不存在的審核者不能審核", async () => {
    const member = await addUser("editor");
    const { change_id } = await submit(member, "create", null, "x");
    await expect(
      review(change_id, "00000000-0000-0000-0000-000000000000", "approve")
    ).rejects.toThrow(/not_approver/);
  });

  it("同一筆不能被審核兩次", async () => {
    const member = await addUser("editor");
    const a = await addUser("admin");
    const b = await addUser("admin");
    const { change_id } = await submit(member, "create", null, "只能核准一次");

    await review(change_id, a, "approve");
    await expect(review(change_id, b, "approve")).rejects.toThrow(/not_pending/);
    const n = await db.query<{ n: number }>(
      `select count(*)::int as n from school_calendar_events where title = '只能核准一次'`
    );
    expect(n.rows[0].n).toBe(1);
  });

  it("退回時記錄原因，行事曆不變", async () => {
    const member = await addUser("editor");
    const staff = await addUser("admin");
    const eventId = await addEvent("原標題");
    const { change_id } = await submit(member, "update", eventId, "不要這個");

    await review(change_id, staff, "reject", "日期有誤");
    const row = await db.query<{ status: string; reject_reason: string }>(
      `select status, reject_reason from calendar_change_requests where id = $1`, [change_id]
    );
    expect(row.rows[0]).toMatchObject({ status: "rejected", reject_reason: "日期有誤" });
    expect((await eventTitle(eventId)).title).toBe("原標題");
  });

  it("核准刪除申請會軟刪除事件", async () => {
    const member = await addUser("editor");
    const staff = await addUser("admin");
    const eventId = await addEvent("要刪除的");
    const { change_id } = await submit(member, "delete", eventId, "要刪除的");
    await review(change_id, staff, "approve");
    expect((await eventTitle(eventId)).is_deleted).toBe(true);
  });

  it("原事件在審核前已被刪除：標記為過期並退回，不會報錯", async () => {
    const member = await addUser("editor");
    const staff = await addUser("admin");
    const eventId = await addEvent("會先被刪");
    const { change_id } = await submit(member, "update", eventId, "想改標題");
    await db.query(`update school_calendar_events set is_deleted = true where id = $1`, [eventId]);

    const result = await review(change_id, staff, "approve");
    expect(result.status).toBe("stale");
    const row = await db.query<{ status: string }>(
      `select status from calendar_change_requests where id = $1`, [change_id]
    );
    expect(row.rows[0].status).toBe("rejected");
  });

  it("只有作者能撤回自己的待審核申請", async () => {
    const member = await addUser("editor");
    const staff = await addUser("admin");
    const { change_id } = await submit(member, "create", null, "撤回我");

    await expect(review(change_id, staff, "withdraw")).rejects.toThrow(/not_author/);
    expect((await review(change_id, member, "withdraw")).status).toBe("withdrawn");
  });

  it("資料表層級也擋自審：reviewer 不可等於 author", async () => {
    const member = await addUser("editor");
    const { change_id } = await submit(member, "create", null, "x");
    await expect(
      db.query(`update calendar_change_requests set reviewer_id = author_id where id = $1`, [change_id])
    ).rejects.toThrow(/ccr_no_self_review/);
  });
});

describe("職員直接發布", () => {
  it("立即生效，並留下沒有審核者的稽核紀錄", async () => {
    const staff = await addUser("admin");
    const eventId = await addEvent("原標題");

    const result = await submit(staff, "update", eventId, "直接改", true);
    expect(result.status).toBe("approved");
    expect((await eventTitle(eventId)).title).toBe("直接改");

    const row = await db.query<{ status: string; reviewer_id: string | null; author_id: string }>(
      `select status, reviewer_id, author_id from calendar_change_requests where id = $1`,
      [result.change_id]
    );
    expect(row.rows[0]).toMatchObject({ status: "approved", reviewer_id: null, author_id: staff });
  });
});

describe("會長移交", () => {
  it("在同一個交易內交換角色", async () => {
    const oldSuper = await addUser("super_admin");
    const next = await addUser("admin");
    await db.query(`select handover_super_admin($1, $2)`, [oldSuper, next]);
    const roles = await db.query<{ id: string; role: string }>(
      `select id, role from app_users where id in ($1, $2)`, [oldSuper, next]
    );
    const byId = Object.fromEntries(roles.rows.map((r) => [r.id, r.role]));
    expect(byId[oldSuper]).toBe("admin");
    expect(byId[next]).toBe("super_admin");
  });

  it("非會長不能發起移交", async () => {
    const admin = await addUser("admin");
    const other = await addUser("editor");
    await expect(db.query(`select handover_super_admin($1, $2)`, [admin, other]))
      .rejects.toThrow(/not_super_admin/);
  });

  it("目標必須是職員，而且登入過（避免移交給打錯的信箱）", async () => {
    const boss = await addUser("super_admin");
    const member = await addUser("member");
    const neverLoggedIn = await addUser("admin", { sub: null });
    await expect(db.query(`select handover_super_admin($1, $2)`, [boss, member]))
      .rejects.toThrow(/target_not_staff/);
    await expect(db.query(`select handover_super_admin($1, $2)`, [boss, neverLoggedIn]))
      .rejects.toThrow(/target_never_logged_in/);
  });
});
