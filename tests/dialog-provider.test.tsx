import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { DialogProvider, useDialogs, type ConfirmOptions } from "@/components/dialog-provider";

function Harness({ onResult, confirmOptions }: { onResult: (value: unknown) => void; confirmOptions?: Partial<ConfirmOptions> }) {
  const { askConfirm, showNotice } = useDialogs();
  return (
    <div>
      <button onClick={async () => onResult(await askConfirm({ title: "登出", description: "確定嗎？", ...confirmOptions }))}>開確認</button>
      <button onClick={async () => { await showNotice({ title: "第一則" }); onResult("notice1-closed"); }}>開提示</button>
      <button
        onClick={() => {
          void showNotice({ title: "A 提示" });
          void showNotice({ title: "B 提示" });
        }}
      >
        連續兩個
      </button>
    </div>
  );
}

function setup(props: { confirmOptions?: Partial<ConfirmOptions> } = {}) {
  const onResult = vi.fn();
  render(
    <DialogProvider>
      <Harness onResult={onResult} {...props} />
    </DialogProvider>
  );
  return onResult;
}

describe("DialogProvider（取代原生 confirm / alert）", () => {
  it("確認：按「確定」回傳 true", async () => {
    const onResult = setup();
    fireEvent.click(screen.getByText("開確認"));
    expect(await screen.findByText("確定嗎？")).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "確定" })));
    expect(onResult).toHaveBeenCalledWith(true);
  });

  it("確認：按「取消」回傳 false，視窗關閉", async () => {
    const onResult = setup();
    fireEvent.click(screen.getByText("開確認"));
    await screen.findByText("確定嗎？");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "取消" })));
    expect(onResult).toHaveBeenCalledWith(false);
  });

  it("確認：按 ESC 視為取消", async () => {
    const onResult = setup();
    fireEvent.click(screen.getByText("開確認"));
    await screen.findByText("確定嗎？");
    await act(async () => fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" }));
    expect(onResult).toHaveBeenCalledWith(false);
  });

  it("可以自訂按鈕文字；危險操作的確認鈕用警示色", async () => {
    setup({ confirmOptions: { confirmText: "清除", cancelText: "先不要", destructive: true } });
    fireEvent.click(screen.getByText("開確認"));
    const confirmButton = await screen.findByRole("button", { name: "清除" });
    expect(screen.getByRole("button", { name: "先不要" })).toBeInTheDocument();
    expect(confirmButton.className).toContain("bg-destructive");
  });

  it("提示：只有一個按鈕，按下去之後 Promise 才完成", async () => {
    const onResult = setup();
    fireEvent.click(screen.getByText("開提示"));
    await screen.findByText("第一則");
    expect(screen.queryByRole("button", { name: "取消" })).toBeNull();
    expect(onResult).not.toHaveBeenCalled();

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "知道了" })));
    expect(onResult).toHaveBeenCalledWith("notice1-closed");
  });

  it("連續呼叫會排隊，一個一個顯示", async () => {
    setup();
    fireEvent.click(screen.getByText("連續兩個"));
    expect(await screen.findByText("A 提示")).toBeInTheDocument();
    expect(screen.queryByText("B 提示")).toBeNull();

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "知道了" })));
    expect(await screen.findByText("B 提示")).toBeInTheDocument();
  });

  it("沒有放在 DialogProvider 裡使用會明確報錯", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Harness onResult={() => {}} />)).toThrow(/DialogProvider/);
    spy.mockRestore();
  });
});
