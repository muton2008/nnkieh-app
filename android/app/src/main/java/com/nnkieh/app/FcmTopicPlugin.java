package com.nnkieh.app;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.firebase.messaging.FirebaseMessaging;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

@CapacitorPlugin(name = "FcmTopic")
public class FcmTopicPlugin extends Plugin {

    @PluginMethod()
    public void subscribe(PluginCall call) {
        FirebaseMessaging.getInstance().setAutoInitEnabled(true);
        List<String> topics = readTopics(call);
        if (topics.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("success", true);
            call.resolve(ret);
            return;
        }

        AtomicInteger remaining = new AtomicInteger(topics.size());
        List<String> failed = Collections.synchronizedList(new ArrayList<>());

        for (String topic : topics) {
            FirebaseMessaging.getInstance().subscribeToTopic(topic)
                .addOnCompleteListener(task -> {
                    if (task.isSuccessful()) {
                        android.util.Log.i("FcmTopic", "Subscribed to topic: " + topic);
                    } else {
                        android.util.Log.w("FcmTopic", "Subscribe failed: " + topic, task.getException());
                    }
                    if (!task.isSuccessful()) {
                        failed.add(topic);
                    }
                    if (remaining.decrementAndGet() == 0) {
                        JSObject ret = new JSObject();
                        ret.put("success", failed.isEmpty());
                        ret.put("failed", toJsArray(failed));
                        call.resolve(ret);
                    }
                });
        }
    }

    @PluginMethod()
    public void unsubscribe(PluginCall call) {
        FirebaseMessaging.getInstance().setAutoInitEnabled(true);
        List<String> topics = readTopics(call);
        if (topics.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("success", true);
            call.resolve(ret);
            return;
        }

        AtomicInteger remaining = new AtomicInteger(topics.size());
        List<String> failed = Collections.synchronizedList(new ArrayList<>());

        for (String topic : topics) {
            FirebaseMessaging.getInstance().unsubscribeFromTopic(topic)
                .addOnCompleteListener(task -> {
                    if (task.isSuccessful()) {
                        android.util.Log.i("FcmTopic", "Unsubscribed from topic: " + topic);
                    } else {
                        android.util.Log.w("FcmTopic", "Unsubscribe failed: " + topic, task.getException());
                    }
                    if (!task.isSuccessful()) {
                        failed.add(topic);
                    }
                    if (remaining.decrementAndGet() == 0) {
                        JSObject ret = new JSObject();
                        ret.put("success", failed.isEmpty());
                        ret.put("failed", toJsArray(failed));
                        call.resolve(ret);
                    }
                });
        }
    }

    private List<String> readTopics(PluginCall call) {
        JSArray topics = call.getArray("topics");
        if (topics == null || topics.length() == 0) {
            return Collections.emptyList();
        }

        List<String> results = new ArrayList<>();
        for (int i = 0; i < topics.length(); i++) {
            try {
                String topic = topics.getString(i);
                if (topic != null && !topic.trim().isEmpty()) {
                    results.add(topic.trim());
                }
            } catch (Exception ignored) {
                // Ignore malformed entries
            }
        }

        return results;
    }

    private JSArray toJsArray(List<String> items) {
        JSArray array = new JSArray();
        for (String item : items) {
            array.put(item);
        }
        return array;
    }
}
