import { describe, it, expect } from "vitest";
import { render, screen, act, waitFor } from "@testing-library/react";
import { PillToaster } from "@/components/pill-toaster";
import { showPillToast, dismissPillToast } from "@/lib/pill-toast";

describe("PillToaster", () => {
  it("顯示提示文字與重點文字，並放在 role=status 區域", () => {
    render(<PillToaster />);
    act(() => showPillToast("已加入", "高二甲班"));

    expect(screen.getByRole("status")).toHaveTextContent("已加入 高二甲班");
    expect(screen.getByText("高二甲班").tagName).toBe("B");
    act(() => dismissPillToast());
  });

  it("不攔截觸控，且位置避開手機的狀態列／瀏海", () => {
    render(<PillToaster />);
    const region = screen.getByRole("status");
    expect(region).toHaveClass("pointer-events-none", "pill-toast-safe-top");
  });

  it("新的提示會取代舊的（舊的淡出後換新的）", async () => {
    render(<PillToaster />);
    act(() => showPillToast("已加入", "A班"));
    act(() => showPillToast("已加入", "B班"));

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("B班"));
    expect(screen.queryByText("A班")).toBeNull();
    act(() => dismissPillToast());
  });
});
