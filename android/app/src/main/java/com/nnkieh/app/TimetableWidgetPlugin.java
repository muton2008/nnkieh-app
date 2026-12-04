package com.nnkieh.app;

import android.content.Context;
import android.content.SharedPreferences;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Capacitor 原生插件：將課表資料寫入 SharedPreferences，
 * 並觸發桌面 Widget 刷新。
 *
 * 前端呼叫方式：
 *   import { TimetableWidget } from '@/lib/timetable-widget';
 *   await TimetableWidget.updateWidget({ schedule: {...}, className: '...' });
 */
@CapacitorPlugin(name = "TimetableWidget")
public class TimetableWidgetPlugin extends Plugin {

    @PluginMethod()
    public void updateWidget(PluginCall call) {
        try {
            String scheduleJson = call.getString("schedule", "{}");
            String className = call.getString("className", "");

            SharedPreferences prefs = getContext().getSharedPreferences(
                    "TimetableWidgetData", Context.MODE_PRIVATE);
            SharedPreferences.Editor editor = prefs.edit();
            editor.putString("schedule", scheduleJson);
            editor.putString("class_name", className);
            editor.putLong("updated_at", System.currentTimeMillis());
            editor.apply();

            // 觸發所有 Widget 刷新
            TimetableWidgetProvider.refreshAllWidgets(getContext());

            JSObject ret = new JSObject();
            ret.put("success", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to update widget: " + e.getMessage());
        }
    }

    @PluginMethod()
    public void forceRefresh(PluginCall call) {
        TimetableWidgetProvider.refreshAllWidgets(getContext());
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    /**
     * 將考試行事曆資料寫入 SharedPreferences，並觸發考試倒數 Widget 刷新。
     * 前端傳入 { events: "[{\"date\":\"...\",\"title\":\"...\",\"description\":\"...\"}]" }
     */
    @PluginMethod()
    public void updateExamWidget(PluginCall call) {
        try {
            String eventsJson = call.getString("events", "[]");

            SharedPreferences prefs = getContext().getSharedPreferences(
                    "ExamWidgetData", Context.MODE_PRIVATE);
            SharedPreferences.Editor editor = prefs.edit();
            editor.putString("exam_events", eventsJson);
            editor.putLong("updated_at", System.currentTimeMillis());
            editor.apply();

            ExamCountdownWidgetProvider.refreshAllWidgets(getContext());

            JSObject ret = new JSObject();
            ret.put("success", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to update exam widget: " + e.getMessage());
        }
    }
}
