export type EventCategory = '考試' | '升學' | '活動' | '放假' | '社團' | '其他';

export type PrivateEventCategory = EventCategory | '讀書' | '運動';

/** * 全校行事曆事件 (由後端提供) 
 */
export interface SchoolCalendarEvent {
  id: string;
  date: string; // YYYY-MM-DD
  end_date?: string; // 支援跨日事件
  start_time?: string; // HH:mm (可選，若為全天事件則不提供)
  end_time?: string; // HH:mm (可選，若為全天事件則不提供)
  title: string;
  description: string | null;
  category: EventCategory;
  target_audience?: '全校' | '高一' | '高二' | '高三';

  updated_at: string; // ISO 字串
  updated_by: string; // 最後修改者的 user id
  is_deleted?: boolean;
}

/** * 私人行事曆事件 (使用者自行編輯，存於 LocalStorage / DB) 
 */
export interface PrivateCalendarEvent {
  id: string;
  date: string; // YYYY-MM-DD
  end_date?: string; // 支援跨日事件
  start_time?: string; // HH:mm (可選，若為全天事件則不提供)
  end_time?: string; // HH:mm (可選，若為全天事件則不提供)
  title: string;
  description: string | null;
  category: PrivateEventCategory;
}

/**
 * 用於 UI 顯示的統整型別
 */
export interface CombinedEvent extends Pick<SchoolCalendarEvent, 
  'id' | 'date' | 'end_date' | 'start_time' | 'end_time' | 'title' | 'description' | 'target_audience'
> {
  category: PrivateEventCategory;
  isPrivate: boolean;
  sourceId: string;
}

// 帳號、權限與行事曆審核

/** 職員角色（可直接發布行事曆，也能審核別人的變更） */
export type AdminRole = 'super_admin' | 'admin' | 'editor';

/** 所有使用者角色；member = 一般使用者（用學校 Google 帳號登入，但不在職員名單內） */
export type UserRole = AdminRole | 'member';

/** 登入後的使用者（由伺服器驗證學校 Google 帳號後建立） */
export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  /** Google Play 審核用體驗帳號（唯讀） */
  is_demo?: boolean;
}

/** 職員名單項目（職員管理用） */
export interface StaffMember {
  id: string;
  email: string;
  name: string;
  role: AdminRole;
  /** 已登入過（false 代表只是預先登記的信箱） */
  signed_in: boolean;
  created_at: string;
}

export type ChangeAction = 'create' | 'update' | 'delete';
export type ChangeStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn';

/** 一筆行事曆事件的可編輯內容 */
export interface CalendarEventInput {
  date: string;              // YYYY-MM-DD
  end_date: string | null;
  start_time: string | null; // HH:mm
  end_time: string | null;
  title: string;
  description: string | null;
  category: EventCategory;
  target_audience: SchoolCalendarEvent['target_audience'];
}

/** 行事曆變更申請（delete 時 payload 為被刪事件的快照） */
export interface CalendarChangeRequest {
  id: string;
  action: ChangeAction;
  event_id: string | null;
  payload: CalendarEventInput;
  status: ChangeStatus;
  author_id: string;
  author_name: string;
  reviewer_name: string | null;
  reject_reason: string | null;
  created_at: string;
  reviewed_at: string | null;
}
