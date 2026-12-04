package com.nnkieh.app;

import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "AppIcon")
public class AppIconPlugin extends Plugin {
    private static final String PREFS_NAME = "AppIconPrefs";
    private static final String PREF_KEY = "app_icon_variant";
    private static final String DEFAULT_ICON = "C";

    private static final String COMPONENT_A = "com.nnkieh.app.MainActivityA";
    private static final String COMPONENT_B = "com.nnkieh.app.MainActivityB";
    private static final String COMPONENT_C = "com.nnkieh.app.MainActivityC";

    @Override
    public void load() {
        super.load();
        applyIcon(readStoredIcon());
    }

    @PluginMethod()
    public void setIcon(PluginCall call) {
        String icon = normalizeIcon(call.getString("icon", DEFAULT_ICON));
        applyIcon(icon);

        JSObject ret = new JSObject();
        ret.put("success", true);
        ret.put("icon", icon);
        call.resolve(ret);
    }

    @PluginMethod()
    public void getIcon(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("icon", readStoredIcon());
        call.resolve(ret);
    }

    private void applyIcon(String icon) {
        Context context = getContext();
        if (context == null) {
            return;
        }

        PackageManager packageManager = context.getPackageManager();
        setComponentEnabled(packageManager, COMPONENT_A, "A".equals(icon));
        setComponentEnabled(packageManager, COMPONENT_B, "B".equals(icon));
        setComponentEnabled(packageManager, COMPONENT_C, "C".equals(icon));

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(PREF_KEY, icon).apply();
    }

    private void setComponentEnabled(PackageManager packageManager, String componentClassName, boolean enabled) {
        ComponentName componentName = new ComponentName(getContext(), componentClassName);
        int state = enabled
            ? PackageManager.COMPONENT_ENABLED_STATE_ENABLED
            : PackageManager.COMPONENT_ENABLED_STATE_DISABLED;
        packageManager.setComponentEnabledSetting(componentName, state, PackageManager.DONT_KILL_APP);
    }

    private String readStoredIcon() {
        Context context = getContext();
        if (context == null) {
            return DEFAULT_ICON;
        }

        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            return normalizeIcon(prefs.getString(PREF_KEY, DEFAULT_ICON));
        } catch (Exception ignored) {
            return DEFAULT_ICON;
        }
    }

    private String normalizeIcon(String raw) {
        if ("A".equals(raw) || "B".equals(raw) || "C".equals(raw)) {
            return raw;
        }
        return DEFAULT_ICON;
    }
}