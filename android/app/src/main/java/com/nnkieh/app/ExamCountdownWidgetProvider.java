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

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

/**
 * 考試倒數桌面小工具
 * 從 SharedPreferences 讀取學校行事曆中 category="考試" 的事件，
 * 顯示最近 2 場考試的倒數天數。
 */
public class ExamCountdownWidgetProvider extends AppWidgetProvider {

    private static final String TAG = "ExamCountdownWidget";
    public static final String ACTION_REFRESH = "com.nnkieh.app.EXAM_WIDGET_REFRESH";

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
                int[] ids = mgr.getAppWidgetIds(new ComponentName(context, ExamCountdownWidgetProvider.class));
                onUpdate(context, mgr, ids);
            } catch (Exception e) { Log.e(TAG, "refresh error", e); }
        }
    }

    // ── 主更新邏輯 ──

    static void updateWidget(Context context, AppWidgetManager mgr, int appWidgetId) {
        RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_exam_countdown);

        // 點擊整個 Widget 開啟 App
        Intent launch = new Intent(context, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(context, 2, launch,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        v.setOnClickPendingIntent(R.id.exam_widget_root, pi);

        // 今天日期
        Calendar cal = Calendar.getInstance();
        int month = cal.get(Calendar.MONTH) + 1;
        int date = cal.get(Calendar.DAY_OF_MONTH);
        v.setTextViewText(R.id.exam_widget_date, month + "/" + date);

        // 讀取考試事件
        List<ExamEvent> exams = loadUpcomingExams(context);

        if (exams.isEmpty()) {
            v.setViewVisibility(R.id.exam_card_1, View.GONE);
            v.setViewVisibility(R.id.exam_spacer, View.GONE);
            v.setViewVisibility(R.id.exam_card_2, View.GONE);
            v.setViewVisibility(R.id.exam_widget_empty, View.VISIBLE);
            v.setTextViewText(R.id.exam_widget_empty, "近期沒有考試");
            mgr.updateAppWidget(appWidgetId, v);
            return;
        }

        v.setViewVisibility(R.id.exam_widget_empty, View.GONE);

        // Card 1: 最近的考試
        ExamEvent first = exams.get(0);
        v.setViewVisibility(R.id.exam_card_1, View.VISIBLE);
        fillExamCard1(v, first);

        // Card 2: 第二近的考試
        if (exams.size() >= 2) {
            ExamEvent second = exams.get(1);
            v.setViewVisibility(R.id.exam_spacer, View.VISIBLE);
            v.setViewVisibility(R.id.exam_card_2, View.VISIBLE);
            fillExamCard2(v, second);
        } else {
            v.setViewVisibility(R.id.exam_spacer, View.GONE);
            v.setViewVisibility(R.id.exam_card_2, View.GONE);
        }

        mgr.updateAppWidget(appWidgetId, v);
        Log.d(TAG, "Exam widget updated, " + exams.size() + " upcoming exams");
    }

    // ── 填充卡片 ──

    private static void fillExamCard1(RemoteViews v, ExamEvent exam) {
        String daysText;
        if (exam.daysLeft == 0) {
            daysText = "今天";
            v.setTextColor(R.id.exam_card_1_days, 0xFFDC2626);
        } else if (exam.daysLeft == 1) {
            daysText = "明天";
            v.setTextColor(R.id.exam_card_1_days, 0xFFDC2626);
        } else {
            daysText = String.valueOf(exam.daysLeft);
            // 3天內紅色，7天內橙色，其他深色
            if (exam.daysLeft <= 3) {
                v.setTextColor(R.id.exam_card_1_days, 0xFFDC2626);
            } else if (exam.daysLeft <= 7) {
                v.setTextColor(R.id.exam_card_1_days, 0xFFD97706);
            } else {
                v.setTextColor(R.id.exam_card_1_days, 0xFF1A1A1A);
            }
        }
        v.setTextViewText(R.id.exam_card_1_days, daysText);
        v.setTextViewText(R.id.exam_card_1_title, exam.title);
        v.setTextViewText(R.id.exam_card_1_date, exam.dateDisplay);

        if (exam.description != null && !exam.description.isEmpty()) {
            v.setViewVisibility(R.id.exam_card_1_desc, View.VISIBLE);
            String desc = exam.description.length() > 25
                    ? exam.description.substring(0, 25) + "…"
                    : exam.description;
            v.setTextViewText(R.id.exam_card_1_desc, desc);
        } else {
            v.setViewVisibility(R.id.exam_card_1_desc, View.GONE);
        }
    }

    private static void fillExamCard2(RemoteViews v, ExamEvent exam) {
        String daysText = (exam.daysLeft == 0) ? "今天"
                        : (exam.daysLeft == 1) ? "明天"
                        : String.valueOf(exam.daysLeft);
        v.setTextViewText(R.id.exam_card_2_days, daysText);
        v.setTextViewText(R.id.exam_card_2_title, exam.title);
        v.setTextViewText(R.id.exam_card_2_date, exam.dateDisplay);
    }

    // ── 資料讀取 ──

    private static List<ExamEvent> loadUpcomingExams(Context context) {
        List<ExamEvent> result = new ArrayList<>();
        try {
            SharedPreferences prefs = context.getSharedPreferences(
                    "ExamWidgetData", Context.MODE_PRIVATE);
            String eventsJson = prefs.getString("exam_events", "[]");
            Log.d(TAG, "Raw exam_events JSON length: " + eventsJson.length());
            JSONArray arr = new JSONArray(eventsJson);

            SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd", Locale.getDefault());
            Date today = stripTime(new Date());

            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj == null) continue;

                String dateStr = obj.optString("date", "");
                String title = obj.optString("title", "");
                String desc = obj.optString("description", "");
                String endDateStr = obj.optString("end_date", "");

                if (dateStr.isEmpty() || title.isEmpty()) continue;

                Date examDate = sdf.parse(dateStr);
                if (examDate == null) continue;
                examDate = stripTime(examDate);

                // 跨日事件取最後一天（但倒數到第一天）
                // 只顯示尚未完全結束的考試
                Date endDate = examDate;
                if (!endDateStr.isEmpty()) {
                    Date parsed = sdf.parse(endDateStr);
                    if (parsed != null) endDate = stripTime(parsed);
                }

                // 已完全過期的跳過
                if (endDate.before(today)) continue;

                long diffMs = examDate.getTime() - today.getTime();
                int daysLeft = (int) TimeUnit.MILLISECONDS.toDays(diffMs);
                if (daysLeft < 0) daysLeft = 0; // 正在進行中的考試顯示 0

                // 日期顯示
                Calendar examCal = Calendar.getInstance();
                examCal.setTime(examDate);
                String dateDisplay = (examCal.get(Calendar.MONTH) + 1) + "/" + examCal.get(Calendar.DAY_OF_MONTH);
                if (!endDateStr.isEmpty() && !endDateStr.equals(dateStr)) {
                    Calendar endCal = Calendar.getInstance();
                    endCal.setTime(endDate);
                    dateDisplay += " - " + (endCal.get(Calendar.MONTH) + 1) + "/" + endCal.get(Calendar.DAY_OF_MONTH);
                }

                // 加上星期
                String[] weekdays = {"日", "一", "二", "三", "四", "五", "六"};
                dateDisplay += " (" + weekdays[examCal.get(Calendar.DAY_OF_WEEK) - 1] + ")";

                ExamEvent event = new ExamEvent();
                event.title = title;
                event.description = desc;
                event.daysLeft = daysLeft;
                event.dateDisplay = dateDisplay;
                event.examDate = examDate;
                result.add(event);
            }

            // 按日期排序
            Collections.sort(result, new Comparator<ExamEvent>() {
                @Override
                public int compare(ExamEvent a, ExamEvent b) {
                    return a.examDate.compareTo(b.examDate);
                }
            });

        } catch (Exception e) {
            Log.e(TAG, "loadUpcomingExams error", e);
        }
        return result;
    }

    private static Date stripTime(Date d) {
        Calendar cal = Calendar.getInstance();
        cal.setTime(d);
        cal.set(Calendar.HOUR_OF_DAY, 0);
        cal.set(Calendar.MINUTE, 0);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);
        return cal.getTime();
    }

    // ── 外部刷新 ──

    public static void refreshAllWidgets(Context context) {
        Intent intent = new Intent(context, ExamCountdownWidgetProvider.class);
        intent.setAction(ACTION_REFRESH);
        context.sendBroadcast(intent);
    }

    static class ExamEvent {
        String title = "";
        String description = "";
        int daysLeft = 0;
        String dateDisplay = "";
        Date examDate;
    }
}
