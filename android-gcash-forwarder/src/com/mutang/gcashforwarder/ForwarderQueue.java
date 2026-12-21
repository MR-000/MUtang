package com.mutang.gcashforwarder;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

public final class ForwarderQueue {
    private static final String PREF_NAME = "mutang_gcash_queue";
    private static final String KEY_ITEMS = "pending_items";
    private static final int MAX_QUEUE_SIZE = 100;
    private static final Object LOCK = new Object();

    private ForwarderQueue() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
    }

    public static void enqueue(Context ctx, String source, String packageName, String message) {
        synchronized (LOCK) {
            try {
                JSONArray array = readArray(ctx);
                JSONObject item = new JSONObject();
                item.put("source", source);
                item.put("packageName", packageName == null ? "" : packageName);
                item.put("deviceId", ConfigStore.getDeviceId(ctx));
                item.put("message", message);
                item.put("receivedAt", System.currentTimeMillis());
                array.put(item);

                while (array.length() > MAX_QUEUE_SIZE) {
                    array.remove(0);
                }

                prefs(ctx).edit().putString(KEY_ITEMS, array.toString()).apply();
            } catch (Exception e) {
                ConfigStore.setLastStatus(ctx, "큐 저장 오류: " + e.getMessage());
            }
        }
    }

    public static int size(Context ctx) {
        synchronized (LOCK) {
            return readArray(ctx).length();
        }
    }

    public static int flush(Context ctx) {
        if (!ConfigStore.isConfigured(ctx)) {
            return 0;
        }

        String baseUrl = ConfigStore.getNormalizedBaseUrl(ctx);
        String apiKey = ConfigStore.getApiKey(ctx);
        String endpoint = baseUrl + "/api/webhooks/payments/gcash";
        int sentCount = 0;

        while (true) {
            JSONObject item;
            synchronized (LOCK) {
                JSONArray array = readArray(ctx);
                if (array.length() == 0) {
                    break;
                }
                item = array.optJSONObject(0);
                if (item == null) {
                    array.remove(0);
                    prefs(ctx).edit().putString(KEY_ITEMS, array.toString()).apply();
                    continue;
                }
            }

            HttpClientHelper.Result result = HttpClientHelper.postJson(endpoint, apiKey, item.toString());
            if (result.isDelivered()) {
                synchronized (LOCK) {
                    JSONArray array = readArray(ctx);
                    if (array.length() > 0) {
                        array.remove(0);
                        prefs(ctx).edit().putString(KEY_ITEMS, array.toString()).apply();
                    }
                }
                sentCount++;
                String now = formatTime();
                ConfigStore.setLastForward(ctx, now + " 성공 (HTTP " + result.code + ")");
                ConfigStore.setLastStatus(ctx, "알림 전송 완료 (" + now + ")");
            } else {
                ConfigStore.setLastForward(ctx, formatTime() + " 실패: " + result.summary());
                ConfigStore.setLastStatus(ctx, "전송 재시도 대기 중");
                break;
            }
        }

        return sentCount;
    }

    private static JSONArray readArray(Context ctx) {
        String raw = prefs(ctx).getString(KEY_ITEMS, "[]");
        try {
            return new JSONArray(raw);
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    public static String formatTime() {
        return new SimpleDateFormat("MM-dd HH:mm:ss", Locale.KOREA).format(new Date());
    }
}
