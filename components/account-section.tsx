"use client";

import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/components/auth-provider";
import { useDialogs } from "@/components/dialog-provider";
import type { AuthUser, UserRole } from "@/lib/types/calendar";

const ROLE_LABEL: Record<UserRole, string> = {
  member: "一般使用者",
  editor: "組員",
  admin: "副會長/部長",
  super_admin: "會長",
};

interface ViewProps {
  user: AuthUser;
  onSignOut: () => void;
}

/** 純畫面 */
export function AccountSectionView({ user, onSignOut }: ViewProps) {
  const roleLabel = user.is_demo ? "體驗帳號（唯讀）" : ROLE_LABEL[user.role];

  return (
    <section className="rounded-sm border border-border bg-card p-4">
      <h2 className="mb-3 text-xs font-medium text-foreground">帳號</h2>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <p className="truncate text-xs text-foreground">{user.name || user.email.split("@")[0]}</p>
          <p className="truncate text-[11px] font-light text-muted-foreground/70">{user.email}</p>
          <p className="text-[10px] font-light text-muted-foreground/50">{roleLabel}</p>
        </div>
        <Button variant="outline" size="sm" className="shrink-0 rounded-sm bg-transparent text-xs" onClick={onSignOut}>
          <LogOut size={12} />
          登出
        </Button>
      </div>
    </section>
  );
}

export function AccountSection() {
  const { user, signOut } = useAuth();
  const { askConfirm } = useDialogs();
  if (!user) return null;

  const handleSignOut = async () => {
    const ok = await askConfirm({
      title: "登出",
      description: "登出後需要重新用學校 Google 帳號登入。",
      confirmText: "登出",
    });
    if (ok) signOut();
  };

  return <AccountSectionView user={user} onSignOut={() => void handleSignOut()} />;
}
