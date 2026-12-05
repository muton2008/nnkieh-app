// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { showPillToast, dismissPillToast, getPillToast } from "@/lib/pill-toast";

describe("pill-toast", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    dismissPillToast();
    vi.useRealTimers();
  });

  it("顯示內容，並在預設時間後自動消失", () => {
    showPillToast("已加入", "高二甲班");
    expect(getPillToast()).toMatchObject({ message: "已加入", highlight: "高二甲班" });

    vi.advanceTimersByTime(2799);
    expect(getPillToast()).not.toBeNull();
    vi.advanceTimersByTime(2);
    expect(getPillToast()).toBeNull();
  });

  it("新的提示會取代舊的，而且舊的計時器不會提早把新的關掉", () => {
    showPillToast("第一則");
    vi.advanceTimersByTime(2000);
    showPillToast("第二則");

    vi.advanceTimersByTime(1500); // 第一則原本此時已到期
    expect(getPillToast()?.message).toBe("第二則");
    expect(vi.getTimerCount()).toBe(1);

    vi.advanceTimersByTime(1400);
    expect(getPillToast()).toBeNull();
  });

  it("可以指定顯示時間，也可以手動關閉", () => {
    showPillToast("短暫", undefined, 500);
    vi.advanceTimersByTime(501);
    expect(getPillToast()).toBeNull();

    showPillToast("手動關閉");
    dismissPillToast();
    expect(getPillToast()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});
