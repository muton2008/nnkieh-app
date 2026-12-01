"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
} from "@/components/ui/drawer";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/components/auth-provider";
import { fetchStaff, manageStaff, handoverSuperAdmin } from "@/lib/api-client";
import { toast } from "@/hooks/use-toast";
import { SCHOOL_DOMAIN } from "@/lib/google-signin";
import type { AdminRole, StaffMember } from "@/lib/types/calendar";
import { UserPlus, Trash2, Shield, ShieldCheck, Crown, ArrowRightLeft, Loader2, AlertTriangle } from "lucide-react";

const ROLE_META: Record<AdminRole, { label: string; color: string; icon: typeof Shield }> = {
  super_admin: { label: "會長", color: "bg-amber-100 text-amber-700 border-amber-300", icon: Crown },
  admin: { label: "副會長/部長", color: "bg-blue-100 text-blue-700 border-blue-300", icon: ShieldCheck },
  editor: { label: "組員", color: "bg-gray-100 text-gray-600 border-gray-300", icon: Shield },
};

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** 職員管理：用學校信箱新增職員、改角色、移除、移交會長 */
export function AdminWhitelistDrawer({ open, onOpenChange }: Props) {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === "super_admin";

  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [showAdd, setShowAdd] = useState(false);
  const [formEmail, setFormEmail] = useState("");
  const [formName, setFormName] = useState("");
  const [formRole, setFormRole] = useState<"editor" | "admin">("editor");
  const [saving, setSaving] = useState(false);

  const [removeTarget, setRemoveTarget] = useState<StaffMember | null>(null);
  const [handoverTarget, setHandoverTarget] = useState<StaffMember | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetchStaff();
      setStaff(res.staff);
    } catch (err) {
      setError(err instanceof Error ? err.message : "載入失敗");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const submitAdd = async () => {
    setSaving(true);
    try {
      await manageStaff({ action: "set_role", email: formEmail, name: formName, role: formRole });
      toast({ title: "已儲存" });
      setShowAdd(false);
      setFormEmail("");
      setFormName("");
      await load();
    } catch (err) {
      toast({ title: "儲存失敗", description: err instanceof Error ? err.message : undefined, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const changeRole = async (member: StaffMember, role: "editor" | "admin") => {
    try {
      await manageStaff({ action: "set_role", email: member.email, role });
      await load();
    } catch (err) {
      toast({ title: "更新失敗", description: err instanceof Error ? err.message : undefined, variant: "destructive" });
    }
  };

  const confirmRemove = async () => {
    if (!removeTarget) return;
    try {
      await manageStaff({ action: "set_role", email: removeTarget.email, role: "member" });
      toast({ title: "已移除職員身分" });
      setRemoveTarget(null);
      await load();
    } catch (err) {
      toast({ title: "移除失敗", description: err instanceof Error ? err.message : undefined, variant: "destructive" });
    }
  };

  const confirmHandover = async () => {
    if (!handoverTarget) return;
    try {
      const res = await handoverSuperAdmin(handoverTarget.email);
      toast({ title: res.message || "已移交" });
      setHandoverTarget(null);
      onOpenChange(false);
      // 角色已改變，重新確認一次（登入狀態會更新為管理員）
      window.location.reload();
    } catch (err) {
      toast({ title: "移交失敗", description: err instanceof Error ? err.message : undefined, variant: "destructive" });
    }
  };

  return (
    <>
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent className="max-w-[450px] mx-auto max-h-[85vh]">
          <DrawerHeader className="text-center">
            <DrawerTitle className="font-serif text-lg">職員管理</DrawerTitle>
            <DrawerDescription className="text-xs font-light">
              職員可以送出行事曆變更；副會長/部長以上負責審核（不能審核自己的）
            </DrawerDescription>
          </DrawerHeader>

          <div className="px-5 pb-8 overflow-y-auto space-y-3">
            {loading ? (
              <div className="flex justify-center py-10">
                <Loader2 className="animate-spin text-muted-foreground" />
              </div>
            ) : error ? (
              <p className="text-sm text-red-500 text-center py-8">{error}</p>
            ) : (
              staff.map((m) => {
                const meta = ROLE_META[m.role];
                const Icon = meta.icon;
                const isMe = m.id === user?.id;
                const canManage = isSuperAdmin && !isMe && m.role !== "super_admin";
                return (
                  <div key={m.id} className="flex items-center gap-3 rounded-xl border border-border px-4 py-3 bg-card">
                    <Icon size={18} className={m.role === "super_admin" ? "text-amber-500" : "text-muted-foreground"} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium truncate">{m.name || m.email.split("@")[0]}</span>
                        {isMe && <Badge variant="outline" className="text-[9px] px-1.5 py-0">你</Badge>}
                        {!m.signed_in && <Badge variant="outline" className="text-[9px] px-1.5 py-0">尚未登入</Badge>}
                      </div>
                      <p className="text-[11px] text-muted-foreground truncate">{m.email}</p>
                      <div className="mt-1">
                        {canManage ? (
                          <select
                            value={m.role}
                            onChange={(e) => changeRole(m, e.target.value as "editor" | "admin")}
                            className="text-[11px] bg-transparent border border-border rounded-sm px-1 py-0.5"
                          >
                            <option value="editor">組員</option>
                            <option value="admin">副會長/部長</option>
                          </select>
                        ) : (
                          <Badge variant="outline" className={`text-[10px] px-1.5 py-0 ${meta.color}`}>{meta.label}</Badge>
                        )}
                      </div>
                    </div>
                    {canManage && (
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => setHandoverTarget(m)}
                          disabled={!m.signed_in}
                          className="p-2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-muted-foreground hover:text-amber-600 hover:bg-amber-50 disabled:opacity-30"
                          title={m.signed_in ? "移交會長職位" : "對方需先登入一次才能接任"}
                        >
                          <ArrowRightLeft size={14} />
                        </button>
                        <button
                          onClick={() => setRemoveTarget(m)}
                          className="p-2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-muted-foreground hover:text-red-500 hover:bg-red-50"
                          title="移除職員身分"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {isSuperAdmin && !showAdd && (
              <Button variant="outline" className="w-full rounded-xl h-12 text-sm" onClick={() => setShowAdd(true)}>
                <UserPlus size={16} className="mr-2" />
                用學校信箱新增職員
              </Button>
            )}

            {isSuperAdmin && showAdd && (
              <div className="rounded-xl border border-border p-4 space-y-3">
                <Input
                  type="email"
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                  placeholder={`xxx@${SCHOOL_DOMAIN}`}
                  className="rounded-sm"
                />
                <Input
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="顯示名稱（例如：公關組長）"
                  maxLength={30}
                  className="rounded-sm"
                />
                <select
                  value={formRole}
                  onChange={(e) => setFormRole(e.target.value as "editor" | "admin")}
                  className="w-full text-sm bg-transparent border border-border rounded-sm px-2 py-2"
                >
                  <option value="editor">組員</option>
                  <option value="admin">副會長/部長</option>
                </select>
                <p className="text-[11px] text-muted-foreground">對方不用先登入過，之後第一次登入時會自動套用職員身分。</p>
                <div className="flex gap-2">
                  <Button variant="outline" className="flex-1 rounded-sm" onClick={() => setShowAdd(false)}>取消</Button>
                  <Button className="flex-1 rounded-sm" disabled={saving || !formEmail} onClick={submitAdd}>
                    {saving && <Loader2 size={14} className="mr-1 animate-spin" />}
                    儲存
                  </Button>
                </div>
              </div>
            )}
          </div>
        </DrawerContent>
      </Drawer>

      <Dialog open={!!removeTarget} onOpenChange={(o) => !o && setRemoveTarget(null)}>
        <DialogContent className="w-[95vw] max-w-[380px] rounded-sm">
          <DialogHeader>
            <DialogTitle>移除職員身分</DialogTitle>
            <DialogDescription>
              {removeTarget?.name || removeTarget?.email} 之後就不能再編輯公開行事曆。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setRemoveTarget(null)}>取消</Button>
            <Button onClick={confirmRemove}>確認移除</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!handoverTarget} onOpenChange={(o) => !o && setHandoverTarget(null)}>
        <DialogContent className="w-[95vw] max-w-[380px] rounded-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle size={18} className="text-amber-500" />
              移交會長職位
            </DialogTitle>
            <DialogDescription>
              會長將移交給 {handoverTarget?.name || handoverTarget?.email}，你會變成副會長/部長。這個動作無法自行復原。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setHandoverTarget(null)}>取消</Button>
            <Button onClick={confirmHandover}>確認移交</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
