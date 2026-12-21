package com.mutang.gcashforwarder;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.provider.Settings;

import java.util.UUID;

public final class ConfigStore {
    private static final String PREF_NAME = "mutang_gcash_forwarder_prefs";
    private static final String KEY_SERVER_URL = "server_url";
    private static final String KEY_API_KEY = "api_key";
    private static final String KEY_DEVICE_ID = "device_id";
    private static final String KEY_DEVICE_NAME = "device_name";
    private static final String KEY_LAST_STATUS = "last_status";
    private static final String KEY_LAST_HEARTBEAT = "last_heartbeat";
    private static final String KEY_LAST_FORWARD = "last_forward";

    public static final String APP_VERSION = "1.0.0";

    private ConfigStore() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
    }

    public static String getServerUrl(Context ctx) {
        String value = prefs(ctx).getString(KEY_SERVER_URL, "");
        return value == null ? "" : value.trim();
    }

    public static String getNormalizedBaseUrl(Context ctx) {
        String raw = getServerUrl(ctx);
        while (raw.endsWith("/")) {
            raw = raw.substring(0, raw.length() - 1);
        }
        return raw;
    }

    public static String getApiKey(Context ctx) {
        String value = prefs(ctx).getString(KEY_API_KEY, "");
        return value == null ? "" : value.trim();
    }

    public static String getDeviceId(Context ctx) {
        SharedPreferences p = prefs(ctx);
        String existing = p.getString(KEY_DEVICE_ID, "");
        if (existing != null && !existing.trim().isEmpty()) {
            return existing.trim();
        }
        String androidId = Settings.Secure.getString(ctx.getContentResolver(), Settings.Secure.ANDROID_ID);
        String generated = (androidId != null && !androidId.trim().isEmpty())
                ? "mutang-" + androidId.trim()
                : "mutang-" + UUID.randomUUID().toString().substring(0, 8);
        p.edit().putString(KEY_DEVICE_ID, generated).apply();
        return generated;
    }

    public static String getDeviceName(Context ctx) {
        String value = prefs(ctx).getString(KEY_DEVICE_NAME, "");
        if (value != null && !value.trim().isEmpty()) {
            return value.trim();
        }
        String fallback = (Build.MANUFACTURER + " " + Build.MODEL).trim();
        return fallback.isEmpty() ? "MUtang-Phone" : fallback;
    }

    public static void saveConfig(Context ctx, String serverUrl, String apiKey, String deviceName) {
        String cleanedUrl = serverUrl == null ? "" : serverUrl.trim();
        while (cleanedUrl.endsWith("/")) {
            cleanedUrl = cleanedUrl.substring(0, cleanedUrl.length() - 1);
        }
        prefs(ctx).edit()
                .putString(KEY_SERVER_URL, cleanedUrl)
                .putString(KEY_API_KEY, apiKey == null ? "" : apiKey.trim())
                .putString(KEY_DEVICE_NAME, deviceName == null ? "" : deviceName.trim())
                .apply();
    }

    public static boolean isConfigured(Context ctx) {
        String url = getNormalizedBaseUrl(ctx);
        String key = getApiKey(ctx);
        return (url.startsWith("https://") || url.startsWith("http://")) && !key.isEmpty();
    }

    public static void setLastStatus(Context ctx, String status) {
        prefs(ctx).edit().putString(KEY_LAST_STATUS, status).apply();
    }

    public static String getLastStatus(Context ctx) {
        return prefs(ctx).getString(KEY_LAST_STATUS, "대기 중");
    }

    public static void setLastHeartbeat(Context ctx, String info) {
        prefs(ctx).edit().putString(KEY_LAST_HEARTBEAT, info).apply();
    }

    public static String getLastHeartbeat(Context ctx) {
        return prefs(ctx).getString(KEY_LAST_HEARTBEAT, "전송 이력 없음");
    }

    public static void setLastForward(Context ctx, String info) {
        prefs(ctx).edit().putString(KEY_LAST_FORWARD, info).apply();
    }

    public static String getLastForward(Context ctx) {
        return prefs(ctx).getString(KEY_LAST_FORWARD, "전송 이력 없음");
    }
}
