/**
 * 權限規則（前後端共用，集中在這一個檔案）
 *
 * 目前的政策：
 * - 只有職員（組員、副會長/部長、會長）能送出行事曆的新增、修改、刪除
 * - 每一次變更都要由「另一位」副會長/部長以上核准，組員不能核准，任何人也不能核准自己的
 * - 沒有任何角色可以直接發布
 *
 * 想調整政策只需要改這裡（資料庫函式 review_calendar_change 另外有一道底線：
 * 審核者必須是 admin / super_admin，改政策時記得一起改 supabase/auth-migration.sql）。
 */
import type { UserRole } from "@/lib/types/calendar";

export const STAFF_ROLES: readonly UserRole[] = ["editor", "admin", "super_admin"];

/** 可以送出行事曆變更的角色 */
export const SUBMITTER_ROLES: readonly UserRole[] = STAFF_ROLES;

/** 送出時可以直接發布、不需要別人核准的角色（目前沒有） */
export const DIRECT_PUBLISH_ROLES: readonly UserRole[] = [];

/** 可以審核別人行事曆變更的角色（一律不能審核自己的） */
export const APPROVER_ROLES: readonly UserRole[] = ["admin", "super_admin"];

/** 可以查看職員名單的角色 */
export const STAFF_LIST_ROLES: readonly UserRole[] = ["admin", "super_admin"];

/** 可以新增、移除職員與移交會長的角色 */
export const STAFF_MANAGER_ROLES: readonly UserRole[] = ["super_admin"];

export function isStaff(role: UserRole): boolean {
  return STAFF_ROLES.includes(role);
}

export function canSubmit(role: UserRole): boolean {
  return SUBMITTER_ROLES.includes(role);
}

export function canPublishDirectly(role: UserRole): boolean {
  return DIRECT_PUBLISH_ROLES.includes(role);
}

export function isApprover(role: UserRole): boolean {
  return APPROVER_ROLES.includes(role);
}

/** 是否能審核「作者為 authorId」的變更：必須是審核角色，且不是本人 */
export function canReview(role: UserRole, reviewerId: string, authorId: string): boolean {
  return isApprover(role) && reviewerId !== authorId;
}
