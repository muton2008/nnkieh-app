// @vitest-environment node
import { describe, it, expect } from "vitest";
import { canPublishDirectly, canReview, canSubmit, isApprover, isStaff } from "@/lib/permissions";
import { parseEventInput, mapRpcError } from "@/lib/calendar-changes";

describe("permissions", () => {
  it("只有職員能送出行事曆變更", () => {
    expect(canSubmit("member")).toBe(false);
    expect(canSubmit("editor")).toBe(true);
    expect(canSubmit("admin")).toBe(true);
    expect(canSubmit("super_admin")).toBe(true);
  });

  it("沒有任何角色可以直接發布（每次都要核准）", () => {
    for (const role of ["member", "editor", "admin", "super_admin"] as const) {
      expect(canPublishDirectly(role)).toBe(false);
    }
  });

  it("組員不能審核，副會長/部長以上才能審核，而且不能審核自己的", () => {
    expect(canReview("member", "a", "b")).toBe(false);
    expect(canReview("editor", "a", "b")).toBe(false);
    expect(canReview("admin", "a", "b")).toBe(true);
    expect(canReview("super_admin", "a", "b")).toBe(true);
    expect(canReview("admin", "a", "a")).toBe(false);
    expect(canReview("super_admin", "a", "a")).toBe(false);
  });

  it("isStaff / isApprover", () => {
    expect(isStaff("member")).toBe(false);
    expect(isStaff("editor")).toBe(true);
    expect(isApprover("editor")).toBe(false);
    expect(isApprover("admin")).toBe(true);
  });
});

describe("parseEventInput", () => {
  const ok = { date: "2027-03-05", title: "  段考  ", category: "考試", target_audience: "高二" };

  it("整理欄位並補預設值", () => {
    const r = parseEventInput(ok);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toMatchObject({
        title: "段考", end_date: "2027-03-05", start_time: "00:00", end_time: "23:59", description: null,
      });
    }
  });

  it.each([
    ["標題空白", { ...ok, title: "   " }],
    ["不存在的日期", { ...ok, date: "2027-02-30" }],
    ["結束日期早於開始", { ...ok, end_date: "2027-03-01" }],
    ["同日結束時間早於開始", { ...ok, start_time: "10:00", end_time: "09:00" }],
    ["不支援的分類", { ...ok, category: "讀書" }],
    ["不支援的對象", { ...ok, target_audience: "高四" }],
    ["說明過長", { ...ok, description: "a".repeat(501) }],
  ])("拒絕：%s", (_name, input) => {
    expect(parseEventInput(input).ok).toBe(false);
  });

  it("資料庫錯誤代碼對應到正確的 HTTP 狀態", () => {
    expect(mapRpcError({ message: "self_review" })?.status).toBe(403);
    expect(mapRpcError({ message: "not_pending" })?.status).toBe(409);
    expect(mapRpcError({ message: "not_submitter" })?.status).toBe(403);
    expect(mapRpcError({ message: "something else" })).toBeNull();
  });
});
