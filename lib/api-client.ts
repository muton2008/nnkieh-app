import { UserProfile } from "@/lib/types/user";
import { PrivateNoteStore } from "@/lib/types/timetable";
import {
  FetchTimetableRequest,
  FetchTimetableResponse,
  SaveTimetableRequest,
  SaveTimetableResponse,
  GenerateCodeRequest,
  GenerateCodeResponse,
  JoinClassRequest,
  JoinClassResponse,
  FetchSchoolCalendarResponse,
  FetchAnnouncementsResponse,
  FetchAnnouncementByIdResponse,
  TransportDataResponse,
  AddNoteRequest,
  AddNoteResponse,
  SyncUserProfileRequest,
  SyncUserProfileResponse,
  GetUserProfileResponse,
  GoogleLoginRequest,
  LoginResponse,
  SubmitCalendarChangeRequest,
  SubmitCalendarChangeResponse,
  FetchCalendarChangesResponse,
  ReviewCalendarChangeRequest,
  ReviewCalendarChangeResponse,
  ManageStaffRequest,
  ManageStaffResponse,
  FetchStaffResponse,
  HandoverRequest,
  HandoverResponse,
} from "@/lib/types/api";
import { PrivateCalendarEvent } from "@/lib/types/calendar";
import { getAuthToken, clearSession, AUTH_EXPIRED_EVENT } from "@/lib/auth-client";
import { APP_VERSION } from "./version";
import { getApiBaseUrl } from "./platform";

// --- 自定義錯誤 ---

/** 攜帶 HTTP 狀態碼的 API 錯誤 */
export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly body?: Record<string, unknown>
  ) {
    super(message);
    this.name = "ApiError";
  }
}

// --- 設定與工具 ---

const CACHE_TTL_MS = 60_000;

function getCachedData<T>(key: string): { data: T; fresh: boolean } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { data: T; timestamp: number };
    const isFresh = Date.now() - parsed.timestamp < CACHE_TTL_MS;
    return { data: parsed.data, fresh: isFresh };
  } catch { return null; }
}

function setCachedData<T>(key: string, data: T): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(key, JSON.stringify({ data, timestamp: Date.now() }));
}

function authHeaders(): Record<string, string> {
  const token = getAuthToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** 登入已失效：清掉本機 Session 並通知畫面回到登入頁 */
function handleUnauthorized(hadToken: boolean) {
  if (!hadToken || typeof window === "undefined") return;
  clearSession();
  window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
}

/** 統一 Fetch 工具（自動加上平台對應的 base URL 與登入 token） */
async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const baseUrl = getApiBaseUrl();
  const fullUrl = url.startsWith('http') ? url : `${baseUrl}${url}`;
  const hadToken = !!getAuthToken();
  const res = await fetch(fullUrl, {
    ...options,
    headers: { "Content-Type": "application/json", ...authHeaders(), ...options?.headers },
  });
  if (!res.ok) {
    let body: Record<string, unknown> = {};
    try { body = await res.json(); } catch { /* ignore */ }
    const serverMessage = (body?.message as string) || "";

    if (res.status === 401) handleUnauthorized(hadToken);

    throw new ApiError(
      serverMessage || `API Error: ${res.status}`,
      res.status,
      body
    );
  }
  return res.json();
}

/** 低階 Fetch — 回傳原始 Response，讓呼叫端自行處理狀態碼 */
async function rawRequest(url: string, options?: RequestInit): Promise<Response> {
  const baseUrl = getApiBaseUrl();
  const fullUrl = url.startsWith('http') ? url : `${baseUrl}${url}`;
  const hadToken = !!getAuthToken();
  const res = await fetch(fullUrl, {
    ...options,
    headers: { "Content-Type": "application/json", ...authHeaders(), ...options?.headers },
  });
  if (res.status === 401) handleUnauthorized(hadToken);
  return res;
}

// ============================================================
// 1. 使用者個人設定 (LocalStorage)
// ============================================================

export function getLocalUserProfile(): UserProfile | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem("user_profile");
  return raw ? JSON.parse(raw) : null;
}

export function saveLocalUserProfile(profile: UserProfile): void {
  if (typeof window === "undefined") return;
  localStorage.setItem("user_profile", JSON.stringify(profile));
}

/** 同步使用者個人資料至雲端 */
export async function syncUserProfile(profile: UserProfile): Promise<SyncUserProfileResponse> {
  return request<SyncUserProfileResponse>("/api/user/profile/sync", {
    method: "POST",
    body: JSON.stringify({ ...profile, app_version: APP_VERSION } as SyncUserProfileRequest),
  });
}

/** 從後端取得「我自己」的個人資料 */
export async function fetchUserProfile(): Promise<GetUserProfileResponse> {
  return request<GetUserProfileResponse>("/api/user/profile");
}

// ============================================================
// 2. 課表系統
// ============================================================

/** 取得雲端課表 */
export async function fetchTimetable(req: FetchTimetableRequest): Promise<FetchTimetableResponse> {
  const cached = getCachedData<FetchTimetableResponse>("cache_timetable");
  if (cached?.fresh) return cached.data;

  const data = await request<FetchTimetableResponse>(`/api/timetable?invite_code=${encodeURIComponent(req.invite_code)}`);
  setCachedData("cache_timetable", data);
  return data;
}

/** 儲存雲端課表 */
export async function saveTimetable(req: SaveTimetableRequest): Promise<SaveTimetableResponse> {
  return request<SaveTimetableResponse>("/api/timetable", {
    method: "POST",
    body: JSON.stringify(req),
  });
}

/** 生成/找回班級代碼 */
export async function generateClassCode(req: GenerateCodeRequest): Promise<GenerateCodeResponse> {
  return request<GenerateCodeResponse>("/api/class/generate", {
    method: "POST",
    body: JSON.stringify(req),
  });
}

export async function joinClass(req: JoinClassRequest): Promise<JoinClassResponse> {
  return request<JoinClassResponse>("/api/class/join", {
    method: "POST",
    body: JSON.stringify(req),
  });
}

/** 建立者退出班級 — 從資料庫刪除該課表 */
export async function leaveClass(req: { invite_code: string }): Promise<{ success: boolean; message?: string }> {
  return request<{ success: boolean; message?: string }>("/api/class/leave", {
    method: "POST",
    body: JSON.stringify(req),
  });
}

/** 新增課表備註 */
export async function addTimetableNote(req: AddNoteRequest): Promise<AddNoteResponse> {
  return request<AddNoteResponse>("/api/timetable/notes", {
    method: "POST",
    body: JSON.stringify(req),
  });
}

export function getLocalPrivateNotes(): PrivateNoteStore {
  if (typeof window === "undefined") return {};
  const raw = localStorage.getItem("private_notes");
  return raw ? JSON.parse(raw) : {};
}

export function saveLocalPrivateNotes(notes: PrivateNoteStore): void {
  if (typeof window === "undefined") return;
  localStorage.setItem("private_notes", JSON.stringify(notes));
}
// ============================================================
// 3. 公告 
// ============================================================

export async function fetchAnnouncements(
  page = 1,
  options?: { tab?: string | number; query?: string }
): Promise<FetchAnnouncementsResponse> {
  const params = new URLSearchParams({ page: page.toString() });
  
  if (options?.tab) {
    params.append('tab', options.tab.toString());
  }
  
  if (options?.query) {
    params.append('q', options.query);
  }
  
  return request<FetchAnnouncementsResponse>(`/api/announcements?${params.toString()}`);
}

/** 依 post_id 取得單篇公告（通知導頁使用） */
export async function fetchAnnouncementByPostId(postId: number) {
  if (!Number.isInteger(postId) || postId <= 0) {
    throw new ApiError("Invalid announcement id", 400);
  }
  const data = await request<FetchAnnouncementByIdResponse>(`/api/announcements/${postId}`);
  return data.announcement;
}

/** 取得已讀公告 ID 集合 */
export function getReadAnnouncementIds(): Set<number> {
  if (typeof window === "undefined") return new Set();
  const raw = localStorage.getItem("read_announcements");
  try {
    return new Set(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
}

/** 標記公告為已讀 */
export function markAnnouncementAsRead(postId: number): void {
  if (typeof window === "undefined") return;
  const ids = getReadAnnouncementIds();
  ids.add(postId);
  localStorage.setItem("read_announcements", JSON.stringify([...ids]));
}

// ============================================================
// 4. 行事曆 (Calendar)
// ============================================================

/** 取得全校行事曆 (帶快取) */
export async function fetchSchoolCalendar(start?: string, end?: string): Promise<FetchSchoolCalendarResponse> {
  const cacheKey = `cache_calendar_${start}_${end}`;
  const cached = getCachedData<FetchSchoolCalendarResponse>(cacheKey);
  if (cached?.fresh) return cached.data;

  const params = new URLSearchParams();
  if (start) params.append("start_date", start);
  if (end) params.append("end_date", end);

  const data = await request<FetchSchoolCalendarResponse>(`/api/calendar/school?${params.toString()}`);
  setCachedData(cacheKey, data);
  return data;
}

/** 清除行事曆快取（送出或審核後，讓畫面立刻讀到最新內容） */
export function clearCalendarCache(): void {
  if (typeof window === "undefined") return;
  Object.keys(localStorage)
    .filter((k) => k.startsWith("cache_calendar_"))
    .forEach((k) => localStorage.removeItem(k));
}

/** 送出行事曆變更：職員直接發布，一般使用者進入待審核 */
export async function submitCalendarChange(
  req: SubmitCalendarChangeRequest
): Promise<SubmitCalendarChangeResponse> {
  const res = await request<SubmitCalendarChangeResponse>("/api/calendar/changes", {
    method: "POST",
    body: JSON.stringify(req),
  });
  if (res.status === "published") clearCalendarCache();
  return res;
}

/** scope = mine：我送出的申請；pending：等待我審核的申請（職員） */
export async function fetchCalendarChanges(
  scope: "mine" | "pending"
): Promise<FetchCalendarChangesResponse> {
  return request<FetchCalendarChangesResponse>(`/api/calendar/changes?scope=${scope}`);
}

/** 審核（approve / reject）或撤回（withdraw）一筆變更 */
export async function reviewCalendarChange(
  id: string,
  req: ReviewCalendarChangeRequest
): Promise<ReviewCalendarChangeResponse> {
  const res = await request<ReviewCalendarChangeResponse>(`/api/calendar/changes/${encodeURIComponent(id)}`, {
    method: "POST",
    body: JSON.stringify(req),
  });
  if (res.status === "approved") clearCalendarCache();
  return res;
}

// --- 登入 (Auth) ---

/** 以學校 Google 帳號的 ID token 登入 */
export async function loginWithGoogle(idToken: string): Promise<LoginResponse> {
  return request<LoginResponse>("/api/auth/google", {
    method: "POST",
    body: JSON.stringify({ id_token: idToken } as GoogleLoginRequest),
  });
}

/** Google Play 審核員用審核碼登入唯讀體驗帳號 */
export async function loginWithReviewCode(code: string): Promise<LoginResponse> {
  return request<LoginResponse>("/api/auth/review", {
    method: "POST",
    body: JSON.stringify({ code }),
  });
}

/** 確認登入仍有效、取得最新角色並換發 token */
export async function fetchMe(): Promise<LoginResponse> {
  return request<LoginResponse>("/api/auth/me");
}

// --- 職員管理 ---

/** 取得職員名單 */
export async function fetchStaff(): Promise<FetchStaffResponse> {
  return request<FetchStaffResponse>("/api/admin/whitelist");
}

/** 用學校信箱新增職員 / 變更角色 / 移除職員（會長專用） */
export async function manageStaff(data: ManageStaffRequest): Promise<ManageStaffResponse> {
  return request<ManageStaffResponse>("/api/admin/whitelist", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

/** 職位移交（會長 → 新會長） */
export async function handoverSuperAdmin(newSuperAdminEmail: string): Promise<HandoverResponse> {
  return request<HandoverResponse>("/api/admin/handover", {
    method: "POST",
    body: JSON.stringify({ new_super_admin_email: newSuperAdminEmail } as HandoverRequest),
  });
}

// --- 私人事件 (LocalStorage) ---

export function getLocalPrivateEvents(): PrivateCalendarEvent[] {
  if (typeof window === "undefined") return [];
  const raw = localStorage.getItem("private_calendar_events");
  return raw ? JSON.parse(raw) : [];
}

export function saveLocalPrivateEvents(events: PrivateCalendarEvent[]): void {
  if (typeof window === "undefined") return;
  localStorage.setItem("private_calendar_events", JSON.stringify(events));
}

// ============================================================
// 5. 交通資訊 (Transport)
// ============================================================

export async function fetchTransportData(forceRefresh = false): Promise<TransportDataResponse> {
  if (!forceRefresh) {
    const cached = getCachedData<TransportDataResponse>("cache_transport");
    if (cached?.fresh) return cached.data;
  }

  // 加上時間戳防止 HTTP 層快取（CapacitorHttp / CDN / browser）
  const data = await request<TransportDataResponse>(`/api/transport?_t=${Date.now()}`);
  setCachedData("cache_transport", data);
  return data;
}
