package com.nnkieh.app;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;

/**
 * 為課表 Widget 的 ListView 提供資料的 RemoteViewsService / Factory
 */
public class TimetableWidgetService extends RemoteViewsService {

    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new TimetableRemoteViewsFactory(this.getApplicationContext());
    }

    static class TimetableRemoteViewsFactory implements RemoteViewsFactory {

        private final Context context;
        private final List<PeriodItem> items = new ArrayList<>();

        // 課表 8 節的標示 (排除午休)
        private static final String[] PERIOD_LABELS = {"1", "2", "3", "4", "5", "6", "7", "8"};
        private static final String[] PERIOD_TIMES = {
                "08:05", "09:05", "10:15", "11:15", "13:10", "14:10", "15:10", "16:20"
        };
        // JSON 陣列中的索引對應 (0=第1節, 1=第2節, 2=第3節, 3=第4節, 4=午休, 5=第5節, ...)
        private static final int[] JSON_INDICES = {0, 1, 2, 3, 5, 6, 7, 8};

        private static final String[] WEEKDAY_KEYS = {"", "一", "二", "三", "四", "五", ""};

        TimetableRemoteViewsFactory(Context context) {
            this.context = context;
        }

        @Override
        public void onCreate() {
            loadData();
        }

        @Override
        public void onDataSetChanged() {
            loadData();
        }

        private void loadData() {
            items.clear();

            Calendar cal = Calendar.getInstance();
            int dow = cal.get(Calendar.DAY_OF_WEEK); // 1=Sun, 2=Mon...6=Fri, 7=Sat
            if (dow < 2 || dow > 6) {
                // 週末不顯示
                return;
            }
            String dayKey = WEEKDAY_KEYS[dow - 1];

            // 計算今天日期 → YYYY-MM-DD（用於備註過濾）
            int year = cal.get(Calendar.YEAR);
            int month = cal.get(Calendar.MONTH) + 1;
            int date = cal.get(Calendar.DAY_OF_MONTH);
            String todayStr = String.format("%04d-%02d-%02d", year, month, date);

            // 計算目前是第幾節（用於高亮當前節次）
            int currentPeriodIndex = getCurrentPeriodIndex(cal);

            try {
                SharedPreferences prefs = context.getSharedPreferences(
                        "TimetableWidgetData", Context.MODE_PRIVATE);
                String scheduleJson = prefs.getString("schedule", "{}");
                JSONObject schedule = new JSONObject(scheduleJson);
                JSONArray dayArr = schedule.optJSONArray(dayKey);

                for (int i = 0; i < PERIOD_LABELS.length; i++) {
                    PeriodItem item = new PeriodItem();
                    item.periodLabel = PERIOD_LABELS[i];
                    item.periodTime = PERIOD_TIMES[i];
                    item.isCurrent = (i == currentPeriodIndex);

                    int jsonIdx = JSON_INDICES[i];
                    if (dayArr != null && jsonIdx < dayArr.length()) {
                        JSONObject course = dayArr.optJSONObject(jsonIdx);
                        if (course != null) {
                            item.subject = course.optString("subject", "");
                            item.teacher = course.optString("teacher", "");
                            item.room = course.optString("room", "");

                            // 收集備註（過濾日期）
                            JSONArray notes = course.optJSONArray("notes");
                            if (notes != null) {
                                StringBuilder noteTexts = new StringBuilder();
                                int noteCount = 0;
                                for (int n = 0; n < notes.length(); n++) {
                                    JSONObject note = notes.optJSONObject(n);
                                    if (note != null) {
                                        String noteDate = note.optString("date", "");
                                        if (noteDate.isEmpty() || noteDate.equals(todayStr)) {
                                            noteCount++;
                                            String category = note.optString("category", "");
                                            String text = note.optString("text", "");
                                            // 記錄第一個備註的類別
                                            if (noteCount == 1) {
                                                item.firstNoteCategory = category;
                                            }
                                            // 組合備註文字: [考試] 第三章
                                            if (noteTexts.length() > 0) noteTexts.append("  ");
                                            String label = getNoteLabel(category);
                                            if (!label.isEmpty()) {
                                                noteTexts.append("[").append(label).append("] ");
                                            }
                                            noteTexts.append(text);
                                        }
                                    }
                                }
                                item.noteCount = noteCount;
                                item.noteText = noteTexts.toString();
                            }
                        }
                    }
                    items.add(item);
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        /**
         * 根據目前時間判斷在第幾節課 (-1 表示不在任何節次)
         */
        private int getCurrentPeriodIndex(Calendar cal) {
            int hour = cal.get(Calendar.HOUR_OF_DAY);
            int minute = cal.get(Calendar.MINUTE);
            int now = hour * 60 + minute;

            // 各節次時間範圍 (起始分鐘, 結束分鐘) — 對應 PERIOD_LABELS 的索引
            int[][] ranges = {
                    {485, 535},   // 1: 08:05-08:55
                    {545, 595},   // 2: 09:05-09:55
                    {615, 665},   // 3: 10:15-11:05
                    {675, 725},   // 4: 11:15-12:05
                    {790, 840},   // 5: 13:10-14:00
                    {850, 900},   // 6: 14:10-15:00
                    {910, 960},   // 7: 15:10-16:00
                    {980, 1020},  // 8: 16:20-17:00
            };
            for (int i = 0; i < ranges.length; i++) {
                if (now >= ranges[i][0] && now <= ranges[i][1]) {
                    return i;
                }
            }
            return -1;
        }

        @Override
        public void onDestroy() {
            items.clear();
        }

        @Override
        public int getCount() {
            return items.size();
        }

        @Override
        public RemoteViews getViewAt(int position) {
            RemoteViews rv = new RemoteViews(context.getPackageName(), R.layout.widget_timetable_row);
            if (position >= items.size()) return rv;

            PeriodItem item = items.get(position);

            rv.setTextViewText(R.id.widget_row_period, item.periodLabel);
            rv.setTextViewText(R.id.widget_row_subject,
                    item.subject.isEmpty() ? "—" : item.subject);
            rv.setTextViewText(R.id.widget_row_room, item.room);

            // 當前節次高亮
            if (item.isCurrent) {
                rv.setInt(R.id.widget_row_container, "setBackgroundResource",
                        R.drawable.widget_row_highlight);
                rv.setTextColor(R.id.widget_row_period, 0xFF1A1A1A);
            } else {
                rv.setInt(R.id.widget_row_container, "setBackgroundResource",
                        item.subject.isEmpty() ? android.R.color.transparent : R.drawable.widget_row_normal);
                rv.setTextColor(R.id.widget_row_period, 0xFF999999);
            }

            // 空堂顯示灰色
            if (item.subject.isEmpty()) {
                rv.setTextColor(R.id.widget_row_subject, 0xFFCCCCCC);
            } else {
                rv.setTextColor(R.id.widget_row_subject, 0xFF1A1A1A);
            }

            // 備註顯示
            if (item.noteCount > 0 && !item.noteText.isEmpty()) {
                // 顯示備註文字在科目下方
                rv.setViewVisibility(R.id.widget_row_note_text, View.VISIBLE);
                rv.setTextViewText(R.id.widget_row_note_text, item.noteText);

                // 根據類別設定備註文字顏色
                int noteColor = getNoteColor(item.firstNoteCategory);
                rv.setTextColor(R.id.widget_row_note_text, noteColor);

                // 顯示類別標示 badge
                rv.setViewVisibility(R.id.widget_row_note_badge, View.VISIBLE);
                String badgeText = getNoteLabel(item.firstNoteCategory);
                if (item.noteCount > 1) {
                    badgeText += " +" + (item.noteCount - 1);
                }
                rv.setTextViewText(R.id.widget_row_note_badge, badgeText);
            } else {
                rv.setViewVisibility(R.id.widget_row_note_text, View.GONE);
                rv.setViewVisibility(R.id.widget_row_note_badge, View.GONE);
            }

            // 點擊行項目 → 開啟 App
            Intent fillIntent = new Intent();
            rv.setOnClickFillInIntent(R.id.widget_row_container, fillIntent);

            return rv;
        }

        private String getNoteLabel(String category) {
            if (category == null) return "";
            switch (category) {
                case "exam":     return "考試";
                case "swap":     return "調課";
                case "homework": return "作業";
                case "private":  return "私人";
                case "other":    return "備註";
                default:         return "備註";
            }
        }

        private int getNoteColor(String category) {
            if (category == null) return 0xFF666666;
            switch (category) {
                case "exam":     return 0xFFDC2626; // red
                case "swap":     return 0xFFD97706; // amber
                case "homework": return 0xFF2563EB; // blue
                case "private":  return 0xFF7C3AED; // violet
                default:         return 0xFF16A34A; // green
            }
        }

        @Override
        public RemoteViews getLoadingView() {
            return null;
        }

        @Override
        public int getViewTypeCount() {
            return 1;
        }

        @Override
        public long getItemId(int position) {
            return position;
        }

        @Override
        public boolean hasStableIds() {
            return true;
        }

        /** 內部資料模型 */
        static class PeriodItem {
            String periodLabel = "";
            String periodTime = "";
            String subject = "";
            String teacher = "";
            String room = "";
            boolean isCurrent = false;
            int noteCount = 0;
            String firstNoteCategory = "";
            String noteText = "";
        }
    }
}
