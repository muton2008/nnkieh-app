package com.nnkieh.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.util.Log;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Calendar;

/**
 * 課表桌面小工具 Provider
 * 只顯示「目前」與「下一節」兩張卡片，精簡不爆版面。
 */
public class TimetableWidgetProvider extends AppWidgetProvider {

    private static final String TAG = "TimetableWidget";
    public static final String ACTION_REFRESH = "com.nnkieh.app.WIDGET_REFRESH";

    private static final String[] WEEKDAY_LABELS = {"週日", "週一", "週二", "週三", "週四", "週五", "週六"};
    private static final String[] WEEKDAY_KEYS   = {"",     "一",   "二",   "三",   "四",   "五",   ""};

    // 8 節（不含午休）在 JSON 陣列中的索引
    private static final int[] JSON_INDICES   = {0, 1, 2, 3, 5, 6, 7, 8};
    private static final String[] PERIOD_NUMS = {"1", "2", "3", "4", "5", "6", "7", "8"};
    private static final String[] PERIOD_TIMES = {
        "08:05-08:55", "09:05-09:55", "10:15-11:05", "11:15-12:05",
        "13:10-14:00", "14:10-15:00", "15:10-16:00", "16:20-17:00"
    };
    // 各節起止（分鐘）
    private static final int[][] PERIOD_RANGES = {
        {485, 535}, {545, 595}, {615, 665}, {675, 725},
        {790, 840}, {850, 900}, {910, 960}, {980, 1020}
    };

    @Override
    public void onUpdate(Context context, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) {
            try { updateWidget(context, mgr, id); }
            catch (Exception e) { Log.e(TAG, "onUpdate error", e); }
        }
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (ACTION_REFRESH.equals(intent.getAction())) {
            try {
                AppWidgetManager mgr = AppWidgetManager.getInstance(context);
                int[] ids = mgr.getAppWidgetIds(new ComponentName(context, TimetableWidgetProvider.class));
                onUpdate(context, mgr, ids);
            } catch (Exception e) { Log.e(TAG, "refresh error", e); }
        }
    }

    // ── 主更新邏輯 ──────────────────────────────────────────

    static void updateWidget(Context context, AppWidgetManager mgr, int appWidgetId) {
        RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_timetable);

        Calendar cal = Calendar.getInstance();
        int dow = cal.get(Calendar.DAY_OF_WEEK); // 1=Sun
        String dayLabel = WEEKDAY_LABELS[dow - 1];
        int month = cal.get(Calendar.MONTH) + 1;
        int date  = cal.get(Calendar.DAY_OF_MONTH);
        v.setTextViewText(R.id.widget_title, "今日課表");
        v.setTextViewText(R.id.widget_day_label, dayLabel + " " + month + "/" + date);

        // 點擊標題開啟 App
        Intent launch = new Intent(context, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(context, 0, launch,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        v.setOnClickPendingIntent(R.id.widget_root, pi);

        // 週末
        String dayKey = (dow >= 2 && dow <= 6) ? WEEKDAY_KEYS[dow - 1] : "";
        if (dayKey.isEmpty()) {
            showEmpty(v, "今天沒有課，好好休息！");
            mgr.updateAppWidget(appWidgetId, v);
            return;
        }

        // 讀取課表
        SharedPreferences prefs = context.getSharedPreferences("TimetableWidgetData", Context.MODE_PRIVATE);
        String json = prefs.getString("schedule", "{}");
        JSONArray dayArr;
        try {
            dayArr = new JSONObject(json).optJSONArray(dayKey);
        } catch (Exception e) {
            dayArr = null;
        }
        if (dayArr == null) {
            showEmpty(v, "尚未設定課表\n請開啟 App");
            mgr.updateAppWidget(appWidgetId, v);
            return;
        }

        // 今天日期字串
        String todayStr = String.format("%04d-%02d-%02d",
                cal.get(Calendar.YEAR), cal.get(Calendar.MONTH) + 1, cal.get(Calendar.DAY_OF_MONTH));

        // 找當前節次 & 下一節
        int now = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE);
        int curIdx  = -1;  // PERIOD index (0-7)
        int nextIdx = -1;

        for (int i = 0; i < PERIOD_RANGES.length; i++) {
            if (now >= PERIOD_RANGES[i][0] && now <= PERIOD_RANGES[i][1]) {
                curIdx = i;
                break;
            }
        }

        if (curIdx >= 0) {
            // 正在上課 → 下一節
            nextIdx = (curIdx + 1 < PERIOD_RANGES.length) ? curIdx + 1 : -1;
        } else {
            // 不在任何節次中 → 找下一個即將開始的節次
            for (int i = 0; i < PERIOD_RANGES.length; i++) {
                if (now < PERIOD_RANGES[i][0]) {
                    nextIdx = i;
                    break;
                }
            }
            // 如果找到了下一節但沒有「當前」，把下一節當作即將到來的第一張卡
            if (nextIdx >= 0) {
                curIdx = nextIdx;
                nextIdx = (curIdx + 1 < PERIOD_RANGES.length) ? curIdx + 1 : -1;
            }
        }

        // 全部結束了
        if (curIdx < 0 && nextIdx < 0) {
            showEmpty(v, "今日課程已結束");
            mgr.updateAppWidget(appWidgetId, v);
            return;
        }

        // ── 填充卡片 ──
        v.setViewVisibility(R.id.widget_cards_container, View.VISIBLE);
        v.setViewVisibility(R.id.widget_empty, View.GONE);
        v.setViewVisibility(R.id.widget_card_current, View.VISIBLE);

        boolean isCurrentActuallyNow = (now >= PERIOD_RANGES[curIdx][0] && now <= PERIOD_RANGES[curIdx][1]);
        fillCard(v, dayArr, curIdx, todayStr, true, isCurrentActuallyNow);

        if (nextIdx >= 0) {
            v.setViewVisibility(R.id.widget_card_spacer, View.VISIBLE);
            v.setViewVisibility(R.id.widget_card_next, View.VISIBLE);
            fillCard(v, dayArr, nextIdx, todayStr, false, false);
        } else {
            v.setViewVisibility(R.id.widget_card_spacer, View.GONE);
            v.setViewVisibility(R.id.widget_card_next, View.GONE);
        }

        mgr.updateAppWidget(appWidgetId, v);
        Log.d(TAG, "Widget updated: cur=" + curIdx + " next=" + nextIdx);
    }

    // ── 填充單張卡片 ──

    private static void fillCard(RemoteViews v, JSONArray dayArr, int periodIdx,
                                  String todayStr, boolean isCurrent, boolean isNow) {
        int jsonIdx = JSON_INDICES[periodIdx];
        String num  = PERIOD_NUMS[periodIdx];
        String time = PERIOD_TIMES[periodIdx];

        // IDs
        int labelId   = isCurrent ? R.id.widget_current_label   : R.id.widget_next_label;
        int subjectId = isCurrent ? R.id.widget_current_subject : R.id.widget_next_subject;
        int roomId    = isCurrent ? R.id.widget_current_room    : R.id.widget_next_room;
        int noteId    = isCurrent ? R.id.widget_current_note    : R.id.widget_next_note;

        // 標籤（精簡，時間放到教室行）
        if (isCurrent) {
            v.setTextViewText(labelId, (isNow ? "目前" : "即將") + " · 第" + num + "節");
        } else {
            v.setTextViewText(labelId, "下一節 · 第" + num + "節");
        }

        // 課程資料
        String subject = "";
        String room    = "";
        String noteStr = "";

        if (dayArr != null && jsonIdx < dayArr.length()) {
            JSONObject course = dayArr.optJSONObject(jsonIdx);
            if (course != null) {
                subject = course.optString("subject", "");
                room    = course.optString("room", "");
                noteStr = buildNoteText(course, todayStr);
            }
        }

        v.setTextViewText(subjectId, subject.isEmpty() ? "空堂" : subject);
        // 教室行附帶時間資訊
        String roomDisplay = room.isEmpty() ? time : room + " · " + time;
        v.setTextViewText(roomId, roomDisplay);

        if (subject.isEmpty()) {
            v.setTextColor(subjectId, 0xFFAAAAAA);
        } else {
            v.setTextColor(subjectId, 0xFF1A1A1A);
        }

        if (!noteStr.isEmpty()) {
            v.setViewVisibility(noteId, View.VISIBLE);
            v.setTextViewText(noteId, noteStr);
        } else {
            v.setViewVisibility(noteId, View.GONE);
        }
    }

    // ── 組合備註文字 (限制長度，超過顯示 …) ──

    private static String buildNoteText(JSONObject course, String todayStr) {
        JSONArray notes = course.optJSONArray("notes");
        if (notes == null || notes.length() == 0) return "";

        StringBuilder sb = new StringBuilder();
        int count = 0;
        int maxLen = 30; // 最多顯示 30 字元

        for (int i = 0; i < notes.length(); i++) {
            JSONObject n = notes.optJSONObject(i);
            if (n == null) continue;

            String noteDate = n.optString("date", "");
            if (!noteDate.isEmpty() && !noteDate.equals(todayStr)) continue;

            count++;
            String cat  = n.optString("category", "");
            String text = n.optString("text", "");
            String label = getCategoryLabel(cat);

            if (sb.length() > 0) sb.append(" | ");
            if (!label.isEmpty()) sb.append(label).append(": ");
            sb.append(text);

            // 超過 maxLen 就截斷
            if (sb.length() > maxLen) {
                sb.setLength(maxLen);
                sb.append("…");
                // 如果還有更多備註
                int remaining = countRemainingNotes(notes, i + 1, todayStr);
                if (remaining > 0) {
                    sb.append(" (+").append(remaining).append("則)");
                }
                break;
            }
        }
        return sb.toString();
    }

    private static int countRemainingNotes(JSONArray notes, int fromIdx, String todayStr) {
        int count = 0;
        for (int i = fromIdx; i < notes.length(); i++) {
            JSONObject n = notes.optJSONObject(i);
            if (n == null) continue;
            String d = n.optString("date", "");
            if (d.isEmpty() || d.equals(todayStr)) count++;
        }
        return count;
    }

    private static String getCategoryLabel(String cat) {
        if (cat == null) return "";
        switch (cat) {
            case "exam":     return "考試";
            case "swap":     return "調課";
            case "homework": return "作業";
            case "private":  return "私人";
            case "other":    return "備註";
            default:         return "";
        }
    }

    // ── 空狀態 ──

    private static void showEmpty(RemoteViews v, String text) {
        v.setViewVisibility(R.id.widget_cards_container, View.GONE);
        v.setViewVisibility(R.id.widget_empty, View.VISIBLE);
        v.setTextViewText(R.id.widget_empty, text);
    }

    // ── 外部刷新 ──

    public static void refreshAllWidgets(Context context) {
        Intent intent = new Intent(context, TimetableWidgetProvider.class);
        intent.setAction(ACTION_REFRESH);
        context.sendBroadcast(intent);
    }
}
