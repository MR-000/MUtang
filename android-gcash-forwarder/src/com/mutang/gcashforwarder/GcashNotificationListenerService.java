package com.mutang.gcashforwarder;

import android.app.Notification;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class GcashNotificationListenerService extends NotificationListenerService {
    private static final String GCASH_PACKAGE = "com.globe.gcash.android";
    private static final Set<String> SMS_PACKAGES = new HashSet<>(Arrays.asList(
            "com.google.android.apps.messaging",
            "com.android.mms",
            "com.samsung.android.messaging",
            "com.android.messaging"
    ));

    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();
    private static volatile boolean isConnected = false;

    public static boolean isConnected() {
        return isConnected;
    }

    @Override
    public void onListenerConnected() {
        super.onListenerConnected();
        isConnected = true;
        ConfigStore.setLastStatus(getApplicationContext(), "알림 감시 정상 연결됨");
    }

    @Override
    public void onListenerDisconnected() {
        super.onListenerDisconnected();
        isConnected = false;
        ConfigStore.setLastStatus(getApplicationContext(), "알림 감시 연결 해제됨");
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null || sbn.getNotification() == null) {
            return;
        }

        String packageName = sbn.getPackageName();
        if (packageName == null || packageName.equals(getPackageName())) {
            return;
        }

        boolean isGcashApp = GCASH_PACKAGE.equalsIgnoreCase(packageName);
        boolean isSmsApp = SMS_PACKAGES.contains(packageName.toLowerCase());

        if (!isGcashApp && !isSmsApp) {
            return;
        }

        Notification notification = sbn.getNotification();
        Bundle extras = notification.extras;
        if (extras == null) {
            return;
        }

        CharSequence titleSeq = extras.getCharSequence(Notification.EXTRA_TITLE);
        CharSequence textSeq = extras.getCharSequence(Notification.EXTRA_TEXT);
        CharSequence bigTextSeq = extras.getCharSequence(Notification.EXTRA_BIG_TEXT);

        String title = titleSeq == null ? "" : titleSeq.toString().trim();
        String body = bigTextSeq != null && bigTextSeq.length() > 0
                ? bigTextSeq.toString().trim()
                : (textSeq == null ? "" : textSeq.toString().trim());

        String combined = (title.isEmpty() ? body : (title + " - " + body)).trim();
        if (combined.isEmpty()) {
            return;
        }

        String lower = combined.toLowerCase();
        if (isSmsApp) {
            boolean mentionsGcash = lower.contains("gcash")
                    || lower.contains("received")
                    || lower.contains("sent you")
                    || lower.contains("ref. no")
                    || lower.contains("ref no");
            if (!mentionsGcash) {
                return;
            }
        }

        if (!containsIncomingHint(lower)) {
            return;
        }

        final String source = isGcashApp ? "gcash_app" : "sms_notif";
        if (NotificationDeduper.isDuplicate(source, combined)) {
            return;
        }

        final String finalPkg = packageName;
        final String finalMsg = combined;
        EXECUTOR.execute(() -> {
            ForwarderQueue.enqueue(getApplicationContext(), source, finalPkg, finalMsg);
            ForwarderQueue.flush(getApplicationContext());
        });
    }

    private boolean containsIncomingHint(String lower) {
        return lower.contains("received")
                || lower.contains("sent you")
                || lower.contains("was sent to you")
                || lower.contains("cash in")
                || lower.contains("cash-in")
                || lower.contains("express send")
                || lower.contains("credited");
    }
}
