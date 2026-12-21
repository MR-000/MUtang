package com.mutang.gcashforwarder;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;

public final class NotificationDeduper {
    private static final long WINDOW_MS = 60_000L;
    private static final int MAX_ENTRIES = 200;
    private static final LinkedHashMap<String, Long> SEEN = new LinkedHashMap<>();

    private NotificationDeduper() {}

    public static synchronized boolean isDuplicate(String source, String text) {
        long now = System.currentTimeMillis();
        prune(now);

        String key = sha256(source + "|" + normalize(text));
        Long prev = SEEN.get(key);
        if (prev != null && (now - prev) < WINDOW_MS) {
            return true;
        }
        SEEN.put(key, now);
        while (SEEN.size() > MAX_ENTRIES) {
            Iterator<String> it = SEEN.keySet().iterator();
            if (it.hasNext()) {
                it.next();
                it.remove();
            }
        }
        return false;
    }

    private static void prune(long now) {
        Iterator<Map.Entry<String, Long>> it = SEEN.entrySet().iterator();
        while (it.hasNext()) {
            Map.Entry<String, Long> entry = it.next();
            if ((now - entry.getValue()) >= WINDOW_MS) {
                it.remove();
            }
        }
    }

    private static String normalize(String input) {
        if (input == null) {
            return "";
        }
        return input.replaceAll("\\s+", " ").trim().toLowerCase();
    }

    private static String sha256(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] hash = md.digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder();
            for (byte b : hash) {
                hex.append(String.format("%02x", b));
            }
            return hex.toString();
        } catch (Exception e) {
            return input;
        }
    }
}
