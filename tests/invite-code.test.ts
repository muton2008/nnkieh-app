// @vitest-environment node
import { describe, it, expect } from "vitest";
import { formatInviteCode, isCompleteInviteCode } from "@/lib/invite-code";

describe("formatInviteCode", () => {
  it("輸入 7 碼會自動變成 xxx-xxxx", () => {
    expect(formatInviteCode("z2aPxq5")).toBe("z2a-Pxq5");
  });

  it("邊打字邊格式化", () => {
    expect(formatInviteCode("z")).toBe("z");
    expect(formatInviteCode("z2a")).toBe("z2a");
    expect(formatInviteCode("z2aP")).toBe("z2a-P");
  });

  it("貼上已經有 - 的完整邀請碼也一樣", () => {
    expect(formatInviteCode("z2a-Pxq5")).toBe("z2a-Pxq5");
  });

  it("去掉空白與符號，超過 7 碼的部分捨棄", () => {
    expect(formatInviteCode(" z2a Pxq5 ")).toBe("z2a-Pxq5");
    expect(formatInviteCode("z2a-Pxq5999")).toBe("z2a-Pxq5");
    expect(formatInviteCode("--")).toBe("");
  });

  it("保留大小寫", () => {
    expect(formatInviteCode("ABCdefG")).toBe("ABC-defG");
  });
});

describe("isCompleteInviteCode", () => {
  it("只接受 xxx-xxxx", () => {
    expect(isCompleteInviteCode("z2a-Pxq5")).toBe(true);
    expect(isCompleteInviteCode("z2aPxq5")).toBe(false);
    expect(isCompleteInviteCode("z2a-Pxq")).toBe(false);
    expect(isCompleteInviteCode("z2a-Pxq5x")).toBe(false);
  });
});
