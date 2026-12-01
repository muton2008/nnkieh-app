"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Check, X, Undo2, Plus, Pencil, Trash2 } from "lucide-react";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
} from "@/components/ui/drawer";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/components/auth-provider";
import { fetchCalendarChanges, reviewCalendarChange } from "@/lib/api-client";
import { toast } from "@/hooks/use-toast";
import type {
  CalendarChangeRequest,
  CalendarEventInput,
  ChangeAction,
  ChangeStatus,
  SchoolCalendarEvent,
} from "@/lib/types/calendar";

const ACTION_META: Record<ChangeAction, { label: string; icon: typeof Plus }> = {
  create: { label: "新增", icon: Plus },
  update: { label: "修改", icon: Pencil },
  delete: { label: "刪除", icon: Trash2 },
};

const STATUS_META: Record<ChangeStatus, { label: string; color: string }> = {
  pending: { label: "待審核", color: "bg-amber-100 text-amber-700 border-amber-300" },
  approved: { label: "已通過", color: "bg-green-100 text-green-700 border-green-300" },
  rejected: { label: "已退回", color: "bg-red-100 text-red-600 border-red-300" },
  withdrawn: { label: "已撤回", color: "bg-gray-100 text-gray-500 border-gray-300" },
};

function describe(e: CalendarEventInput): string {
  const range = e.end_date && e.end_date !== e.date ? `${e.date} ~ ${e.end_date}` : e.date;
  return `${range}　${e.category}　${e.target_audience}`;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 目前已公開的行事曆，用來在「修改」申請旁顯示原內容 */
  events: SchoolCalendarEvent[];
  /** 核准或撤回後通知外部重新整理行事曆與待審數量 */
  onChanged: () => void;
}

type Tab = "pending" | "mine";

/** 行事曆變更：待我審核（職員）／我的申請 */
export function ChangesDrawer({ open, onOpenChange, events, onChanged }: Props) {
  const { isApprover } = useAuth();
  const [tab, setTab] = useState<Tab>(isApprover ? "pending" : "mine");
  const [items, setItems] = useState<CalendarChangeRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  const load = useCallback(async (which: Tab) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetchCalendarChanges(which);
      setItems(res.changes);
    } catch (err) {
      setItems([]);
      setError(err instanceof Error ? err.message : "載入失敗");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      const initial: Tab = isApprover ? "pending" : "mine";
      setTab(initial);
      setRejectingId(null);
      void load(initial);
    }
  }, [open, isApprover, load]);

  const switchTab = (next: Tab) => {
    setTab(next);
    setRejectingId(null);
    void load(next);
  };

  const act = async (item: CalendarChangeRequest, decision: "approve" | "reject" | "withdraw") => {
    setBusyId(item.id);
    try {
      const res = await reviewCalendarChange(item.id, {
        decision,
        reason: decision === "reject" ? reason.trim() || undefined : undefined,
      });
      toast({
        title:
          res.status === "approved" ? "已核准，所有人都看得到了"
          : res.status === "rejected" ? "已退回"
          : res.status === "withdrawn" ? "已撤回"
          : res.message || "已處理",
      });
      setRejectingId(null);
      setReason("");
      await load(tab);
      onChanged();
    } catch (err) {
      toast({ title: "操作失敗", description: err instanceof Error ? err.message : undefined, variant: "destructive" });
      await load(tab);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="max-w-[450px] mx-auto max-h-[85vh]">
        <DrawerHeader className="text-center">
          <DrawerTitle className="font-serif text-lg">行事曆變更</DrawerTitle>
          <DrawerDescription className="text-xs font-light">
            每一次新增、修改、刪除都需經另一位副會長/部長以上核准，通過後才會顯示給所有人
          </DrawerDescription>
        </DrawerHeader>

        {isApprover && (
          <div className="flex gap-2 px-5 pb-2">
            {(["pending", "mine"] as Tab[]).map((t) => (
              <button
                key={t}
                onClick={() => switchTab(t)}
                className={`flex-1 py-2 text-xs rounded-sm border transition-colors ${
                  tab === t ? "border-foreground text-foreground" : "border-border text-muted-foreground"
                }`}
              >
                {t === "pending" ? "待我審核" : "我的申請"}
              </button>
            ))}
          </div>
        )}

        <div className="px-5 pb-8 overflow-y-auto space-y-3 min-h-[160px]">
          {loading ? (
            <div className="flex justify-center py-10">
              <Loader2 className="animate-spin text-muted-foreground" />
            </div>
          ) : error ? (
            <p className="text-sm text-red-500 text-center py-8">{error}</p>
          ) : items.length === 0 ? (
            <p className="text-sm text-muted-foreground font-light text-center py-10">
              {tab === "pending" ? "目前沒有待你審核的變更" : "你還沒有送出過變更"}
            </p>
          ) : (
            items.map((item) => {
              const meta = ACTION_META[item.action];
              const Icon = meta.icon;
              const original =
                item.action === "update" && item.event_id
                  ? events.find((e) => e.id === item.event_id)
                  : undefined;
              const status = STATUS_META[item.status];

              return (
                <div key={item.id} className="rounded-sm border border-border bg-card p-4 space-y-2">
                  <div className="flex items-center gap-2">
                    <Icon size={14} className="text-muted-foreground" />
                    <span className="text-xs text-muted-foreground">{meta.label}事件</span>
                    {tab === "mine" && (
                      <Badge variant="outline" className={`ml-auto text-[10px] px-1.5 py-0 ${status.color}`}>
                        {status.label}
                      </Badge>
                    )}
                  </div>

                  <p className="text-sm font-medium text-foreground">{item.payload.title}</p>
                  <p className="text-xs text-muted-foreground">{describe(item.payload)}</p>
                  {item.payload.description && (
                    <p className="text-xs text-muted-foreground/80 whitespace-pre-wrap">{item.payload.description}</p>
                  )}

                  {original && (
                    <p className="text-[11px] text-muted-foreground/70 border-l-2 border-border pl-2">
                      原內容：{original.title}　{original.date}
                      {original.end_date && original.end_date !== original.date ? ` ~ ${original.end_date}` : ""}
                    </p>
                  )}

                  <p className="text-[11px] text-muted-foreground/60">
                    {tab === "pending" ? `${item.author_name} 提出　` : ""}
                    {new Date(item.created_at).toLocaleString("zh-TW", { hour12: false })}
                  </p>

                  {item.status === "rejected" && item.reject_reason && (
                    <p className="text-xs text-red-500">退回原因：{item.reject_reason}</p>
                  )}

                  {tab === "pending" && item.status === "pending" && (
                    rejectingId === item.id ? (
                      <div className="space-y-2 pt-1">
                        <Textarea
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                          placeholder="退回原因（選填，會讓申請人看到）"
                          maxLength={200}
                          className="rounded-sm text-sm"
                        />
                        <div className="flex gap-2">
                          <Button size="sm" variant="outline" className="flex-1 rounded-sm" onClick={() => setRejectingId(null)}>
                            取消
                          </Button>
                          <Button size="sm" className="flex-1 rounded-sm" disabled={busyId === item.id} onClick={() => act(item, "reject")}>
                            確認退回
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex gap-2 pt-1">
                        <Button
                          size="sm"
                          variant="outline"
                          className="flex-1 rounded-sm"
                          disabled={busyId === item.id}
                          onClick={() => {
                            setRejectingId(item.id);
                            setReason("");
                          }}
                        >
                          <X size={14} className="mr-1" />
                          退回
                        </Button>
                        <Button size="sm" className="flex-1 rounded-sm" disabled={busyId === item.id} onClick={() => act(item, "approve")}>
                          {busyId === item.id ? <Loader2 size={14} className="mr-1 animate-spin" /> : <Check size={14} className="mr-1" />}
                          核准
                        </Button>
                      </div>
                    )
                  )}

                  {tab === "mine" && item.status === "pending" && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="w-full rounded-sm"
                      disabled={busyId === item.id}
                      onClick={() => act(item, "withdraw")}
                    >
                      <Undo2 size={14} className="mr-1" />
                      撤回申請
                    </Button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
