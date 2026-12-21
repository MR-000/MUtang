package com.mutang.gcashforwarder;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

public final class HttpClientHelper {
    private static final int CONNECT_TIMEOUT_MS = 10000;
    private static final int READ_TIMEOUT_MS = 15000;

    public static final class Result {
        public final int code;
        public final String body;
        public final String error;

        public Result(int code, String body, String error) {
            this.code = code;
            this.body = body;
            this.error = error;
        }

        public boolean isOk() {
            return error == null && code >= 200 && code < 300;
        }

        public boolean isDelivered() {
            // 2xx is accepted; 400 is malformed payload that cannot succeed on retry.
            // Keep 401/403/5xx/network errors in queue so user can fix key or wait for recovery.
            return error == null && ((code >= 200 && code < 300) || code == 400);
        }

        public String summary() {
            if (error != null) {
                return error;
            }
            return "HTTP " + code;
        }
    }

    private HttpClientHelper() {}

    public static Result postJson(String urlString, String apiKey, String jsonPayload) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlString);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setDoOutput(true);
            conn.setUseCaches(false);
            conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            conn.setRequestProperty("Accept", "application/json");
            if (apiKey != null && !apiKey.isEmpty()) {
                conn.setRequestProperty("x-api-key", apiKey);
            }

            byte[] bytes = jsonPayload.getBytes(StandardCharsets.UTF_8);
            conn.setFixedLengthStreamingMode(bytes.length);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(bytes);
                os.flush();
            }

            int code = conn.getResponseCode();
            InputStream stream = (code >= 200 && code < 400) ? conn.getInputStream() : conn.getErrorStream();
            String body = readStream(stream);
            return new Result(code, body, null);
        } catch (Exception e) {
            return new Result(0, "", e.getClass().getSimpleName() + ": " + e.getMessage());
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private static String readStream(InputStream stream) {
        if (stream == null) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                sb.append(line);
                if (sb.length() > 1000) {
                    break;
                }
            }
        } catch (Exception ignored) {
        }
        return sb.toString();
    }
}
