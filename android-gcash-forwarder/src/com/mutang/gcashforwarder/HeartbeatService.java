package com.mutang.gcashforwarder;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;

import org.json.JSONObject;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class HeartbeatService extends Service {
    private static final String CHANNEL_ID = "mutang_gcash_monitor";
    private static final int NOTIFICATION_ID = 1001;
    private static final long HEARTBEAT_INTERVAL_MS = 5 * 60 * 1000L;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private boolean running = false;

    private final Runnable heartbeatTask = new Runnable() {
        @Override
        public void run() {
            executor.execute(() -> {
                Context appCtx = getApplicationContext();
                ForwarderQueue.flush(appCtx);
                sendHeartbeatNow(appCtx);
            });
            if (running) {
                handler.postDelayed(this, HEARTBEAT_INTERVAL_MS);
            }
        }
    };

    public static void start(Context context) {
        Intent intent = new Intent(context, HeartbeatService.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(intent);
        } else {
            context.startService(intent);
        }
    }

    public static boolean isNotificationListenerEnabled(Context context) {
        String enabled = Settings.Secure.getString(context.getContentResolver(), "enabled_notification_listeners");
        if (enabled == null || enabled.isEmpty()) {
            return false;
        }
        return enabled.contains(context.getPackageName());
    }

    public static HttpClientHelper.Result sendHeartbeatNow(Context ctx) {
        if (!ConfigStore.isConfigured(ctx)) {
            ConfigStore.setLastHeartbeat(ctx, "서버 주소/API 키 미설정");
            return new HttpClientHelper.Result(0, "", "Not configured");
        }

        try {
            Intent batteryIntent = ctx.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            int batteryLevel = -1;
            boolean isCharging = false;
            if (batteryIntent != null) {
                int level = batteryIntent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
                int scale = batteryIntent.getIntExtra(BatteryManager.EXTRA_SCALE, -1);
                if (level >= 0 && scale > 0) {
                    batteryLevel = Math.round((level * 100f) / scale);
                }
                int status = batteryIntent.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
                isCharging = status == BatteryManager.BATTERY_STATUS_CHARGING
                        || status == BatteryManager.BATTERY_STATUS_FULL;
            }

            JSONObject payload = new JSONObject();
            payload.put("deviceId", ConfigStore.getDeviceId(ctx));
            payload.put("deviceName", ConfigStore.getDeviceName(ctx));
            payload.put("appVersion", ConfigStore.APP_VERSION);
            if (batteryLevel >= 0) {
                payload.put("batteryLevel", batteryLevel);
            }
            payload.put("isCharging", isCharging);
            payload.put("listenerEnabled", isNotificationListenerEnabled(ctx));
            payload.put("pendingQueueCount", ForwarderQueue.size(ctx));

            String endpoint = ConfigStore.getNormalizedBaseUrl(ctx) + "/api/webhooks/payments/gcash/heartbeat";
            HttpClientHelper.Result result = HttpClientHelper.postJson(
                    endpoint,
                    ConfigStore.getApiKey(ctx),
                    payload.toString()
            );

            String now = ForwarderQueue.formatTime();
            if (result.isOk()) {
                ConfigStore.setLastHeartbeat(ctx, now + " 온라인 전송 성공");
            } else {
                ConfigStore.setLastHeartbeat(ctx, now + " 실패: " + result.summary());
            }
            return result;
        } catch (Exception e) {
            ConfigStore.setLastHeartbeat(ctx, "오류: " + e.getMessage());
            return new HttpClientHelper.Result(0, "", e.getMessage());
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        startForeground(NOTIFICATION_ID, buildNotification());
        if (!running) {
            running = true;
            handler.removeCallbacks(heartbeatTask);
            handler.post(heartbeatTask);
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        running = false;
        handler.removeCallbacks(heartbeatTask);
        executor.shutdownNow();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "MUtang GCash Monitor",
                    NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("GCash notification forwarding and 5-minute heartbeat service");
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    private Notification buildNotification() {
        Intent openIntent = new Intent(this, MainActivity.class);
        int pendingFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                ? PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
                : PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent pendingIntent = PendingIntent.getActivity(this, 0, openIntent, pendingFlags);

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);

        return builder
                .setSmallIcon(android.R.drawable.stat_notify_sync)
                .setContentTitle("MUtang GCash 감시 실행 중")
                .setContentText("GCash 알림 자동 전달 및 5분 하트비트 활성")
                .setOngoing(true)
                .setContentIntent(pendingIntent)
                .build();
    }
}
