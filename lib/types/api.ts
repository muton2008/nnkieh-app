import { WeekSchedule } from './timetable';
import { TrainInfo, BusInfo, STSPBusInfo, YouBikeStation, STSP_TARGET_STOPS } from './transport';
import {
  SchoolCalendarEvent,
  AuthUser,
  UserRole,
  AdminRole,
  StaffMember,
  ChangeAction,
  CalendarEventInput,
  CalendarChangeRequest,
} from './calendar';
import { Announcement } from './announcement';
import { UserProfile } from './user';

// ============================================================
// 1. 班級與課表 (Class & Timetable)
// ============================================================

/** 備註分類：調課、作業、考試、私人 */
export type NoteType = 'reschedule' | 'assignment' | 'exam' | 'private';

/** 單一備註結構 */
export interface CellNote {
  id: string;
  type: NoteType;
  content: string;
  is_public: boolean; // 調課/作業/考試為 true (存 DB)，私人為 false (存 Local)
  created_at: string;
}

/** 加入班級 */
export interface JoinClassRequest {
  invite_code: string;
}

export interface JoinClassResponse {
  success: boolean;
  class_name?: string;
  message?: string;
}

/** 生成/取得邀請碼 */
export interface GenerateCodeRequest {
  schedule?: WeekSchedule;
  class_name?: string;
}

export interface GenerateCodeResponse {
  success: boolean;
  invite_code: string;
  created_at: string;
}

/** 儲存課表 (僅含 class_name, semester_tag 等公共資訊與公共備註) */
export interface SaveTimetableRequest {
  invite_code: string;
  schedule: WeekSchedule; 
  class_name?: string;
}

export interface SaveTimetableResponse {
  success: boolean;
  message?: string;
}

/** 取得課表與班級資訊 */
export interface FetchTimetableRequest {
  invite_code: string;
}

export interface FetchTimetableResponse {
  success: boolean;
  schedule: WeekSchedule;
  class_name: string;
  default_room?: string; // 改為選填，因為 DB 目前無此欄位
  updated_at: string;
  message?: string;
}

/** 新增課表備註 */
export interface AddNoteRequest {
  invite_code: string;
  day: string;
  period_idx: number;
  note: {
    text: string;
    category: string;
    date: string; // YYYY-MM-DD
  };
}

export interface AddNoteResponse {
  success: boolean;
  note_id?: string;
  message?: string;
}

// ============================================================
// 2. 行事曆 (Calendar)
// ============================================================

/** 取得全校行事曆 */
export interface FetchSchoolCalendarRequest {
  start_date: string; // YYYY-MM-DD
  end_date: string;   // YYYY-MM-DD
}

export interface FetchSchoolCalendarResponse {
  success: boolean;
  events: SchoolCalendarEvent[];
  updated_at: string;
}

/** 登入 */
export interface GoogleLoginRequest {
  id_token: string;
}

export interface LoginResponse {
  success: boolean;
  message?: string;
  token?: string;
  user?: AuthUser;
}

/** 行事曆變更：送出 */
export interface SubmitCalendarChangeRequest {
  action: ChangeAction;
  event_id?: string;
  event?: CalendarEventInput;
}

export interface SubmitCalendarChangeResponse {
  success: boolean;
  status?: 'published' | 'pending';
  change_id?: string;
  message?: string;
}

export interface FetchCalendarChangesResponse {
  success: boolean;
  changes: CalendarChangeRequest[];
  message?: string;
}

/** 行事曆變更：審核 / 撤回 */
export interface ReviewCalendarChangeRequest {
  decision: 'approve' | 'reject' | 'withdraw';
  reason?: string;
}

export interface ReviewCalendarChangeResponse {
  success: boolean;
  status?: 'approved' | 'rejected' | 'withdrawn' | 'stale';
  message?: string;
}

/** 職員管理 (Super Admin 專用)：用學校信箱新增、改角色、移除 */
export interface ManageStaffRequest {
  action: 'set_role';
  email: string;
  name?: string;
  /** member = 移除職員身分 */
  role: Exclude<UserRole, 'super_admin'>;
}

export interface ManageStaffResponse {
  success: boolean;
  message?: string;
}

export interface FetchStaffResponse {
  success: boolean;
  staff: StaffMember[];
  currentRole: AdminRole;
}

/** 職位移交 (Super Admin 專用) */
export interface HandoverRequest {
  new_super_admin_email: string;
}

export interface HandoverResponse {
  success: boolean;
  message?: string;
  newSuperAdmin?: string;
}

// ============================================================
// 3. 公告 (Announcements)
// ============================================================

export interface FetchAnnouncementsRequest {
  page?: number;
  category?: string;
  query?: string;
}

export interface FetchAnnouncementsResponse {
  announcements: Announcement[];
  total: number;
  page: number;
  totalPages: number;
  hasMore: boolean;
  updated_at: string;
}

export interface FetchAnnouncementByIdResponse {
  announcement: Announcement;
}

// ============================================================
// 4. 交通資訊 (Transport)
// ============================================================

export interface TransportDataResponse {
  trains_south: TrainInfo[];
  trains_north: TrainInfo[];
  buses: BusInfo[];
  STSP_buses: Record<typeof STSP_TARGET_STOPS[number], STSPBusInfo[]>;
  youbike: YouBikeStation[];
  updated_at: string;
}

// ============================================================
// 5. 使用者個人資料 (User Profile) - 同步至後端
// ============================================================

export interface GetUserProfileResponse {
  success: boolean;
  profile: UserProfile;
  message?: string;
}

export interface SyncUserProfileRequest extends UserProfile {
  app_version: string;
}

export interface SyncUserProfileResponse {
  success: boolean;
  updated_at?: string;
  message?: string;
}
