import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import type { OtaManifest } from "@/lib/update-manifest";

vi.mock("@/lib/app-updater", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/app-updater")>();
  return { ...actual, installUpdate: vi.fn() };
});

import { installUpdate, isDismissed } from "@/lib/app-updater";
import { closeUpdatePrompt, showUpdatePrompt } from "@/lib/update-prompt";
import { UpdatePromptDialog, UpdatePromptView } from "@/components/update-prompt-dialog";

const manifest = { version: "0.4.2-beta" } as OtaManifest;
const installMock = vi.mocked(installUpdate);

beforeEach(() => {
  localStorage.clear();
  installMock.mockReset();
  act(() => closeUpdatePrompt());
});

describe("UpdatePromptView（純畫面）", () => {
  const base = { open: true, current: "0.4.1-beta", latest: "0.4.2-beta", percent: null, error: "", onUpdate: vi.fn(), onLater: vi.fn() };

  it("詢問：顯示新舊版本與兩個按鈕", () => {
    const onUpdate = vi.fn();
    const onLater = vi.fn();
    render(<UpdatePromptView {...base} stage="idle" onUpdate={onUpdate} onLater={onLater} />);

    expect(screen.getByText("發現新版本")).toBeInTheDocument();
    expect(screen.getByText("v0.4.1-beta")).toBeInTheDocument();
    expect(screen.getByText("v0.4.2-beta")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "立即更新" }));
    fireEvent.click(screen.getByRole("button", { name: "稍後" }));
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onLater).toHaveBeenCalledTimes(1);
  });

  it("下載中：顯示進度，不能再按任何按鈕", () => {
    render(<UpdatePromptView {...base} stage="downloading" percent={37} />);
    expect(screen.getByText("正在下載更新")).toBeInTheDocument();
    expect(screen.getByText("下載中 37%")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "稍後" })).toBeNull();
    expect(screen.queryByRole("button", { name: "立即更新" })).toBeNull();
  });

  it("進度未知時顯示「下載中…」", () => {
    render(<UpdatePromptView {...base} stage="downloading" percent={null} />);
    expect(screen.getByText("下載中…")).toBeInTheDocument();
  });

  it("下載中按 ESC 不會關閉視窗（避免更新到一半被取消）", () => {
    const onLater = vi.fn();
    render(<UpdatePromptView {...base} stage="downloading" percent={10} onLater={onLater} />);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(onLater).not.toHaveBeenCalled();
  });

  it("失敗：顯示原因，可以關閉或重試", () => {
    render(<UpdatePromptView {...base} stage="error" error="checksum mismatch" />);
    expect(screen.getByText("更新失敗")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("checksum mismatch");
    expect(screen.getByRole("button", { name: "重試" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "關閉" })).toBeInTheDocument();
  });
});

describe("UpdatePromptDialog（接資料）", () => {
  it("沒有新版本時不顯示任何東西", () => {
    render(<UpdatePromptDialog />);
    expect(screen.queryByText("發現新版本")).toBeNull();
  });

  it("按「稍後」：關閉視窗，並記下這個版本 12 小時內不再自動詢問", () => {
    render(<UpdatePromptDialog />);
    act(() => showUpdatePrompt({ manifest, current: "0.4.1-beta" }));

    fireEvent.click(screen.getByRole("button", { name: "稍後" }));

    expect(screen.queryByText("發現新版本")).toBeNull();
    expect(isDismissed("0.4.2-beta")).toBe(true);
    expect(installMock).not.toHaveBeenCalled();
  });

  it("按「立即更新」：下載（顯示進度）→ 完成後進入重新啟動", async () => {
    let capture: { onProgress?: (p: number) => void } = {};
    let finish: (value: Awaited<ReturnType<typeof installUpdate>>) => void = () => {};
    installMock.mockImplementation((_m, _mode, options) => {
      capture = { onProgress: options?.onProgress };
      return new Promise((resolve) => {
        finish = resolve;
      });
    });

    render(<UpdatePromptDialog />);
    act(() => showUpdatePrompt({ manifest, current: "0.4.1-beta" }));
    fireEvent.click(screen.getByRole("button", { name: "立即更新" }));

    expect(await screen.findByText("正在下載更新")).toBeInTheDocument();
    expect(installMock).toHaveBeenCalledWith(manifest, "now", expect.any(Object));

    act(() => capture.onProgress?.(62.4));
    expect(screen.getByText("下載中 62%")).toBeInTheDocument();

    await act(async () => finish({ status: "installed", version: "0.4.2-beta", mode: "now" }));
    expect(screen.getByText("更新完成")).toBeInTheDocument();
  });

  it("安裝失敗：顯示原因，按「重試」會再試一次", async () => {
    installMock.mockResolvedValueOnce({ status: "error", message: "offline" });
    installMock.mockResolvedValueOnce({ status: "installed", version: "0.4.2-beta", mode: "now" });

    render(<UpdatePromptDialog />);
    act(() => showUpdatePrompt({ manifest, current: "0.4.1-beta" }));
    fireEvent.click(screen.getByRole("button", { name: "立即更新" }));

    expect(await screen.findByText("更新失敗")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("offline");

    fireEvent.click(screen.getByRole("button", { name: "重試" }));
    expect(await screen.findByText("更新完成")).toBeInTheDocument();
    expect(installMock).toHaveBeenCalledTimes(2);
  });

  it("被拒絕（例如簽章驗證失敗）也會顯示原因", async () => {
    installMock.mockResolvedValueOnce({ status: "rejected", reason: "簽章驗證失敗" });
    render(<UpdatePromptDialog />);
    act(() => showUpdatePrompt({ manifest, current: "0.4.1-beta" }));
    fireEvent.click(screen.getByRole("button", { name: "立即更新" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("簽章驗證失敗");
  });
});
