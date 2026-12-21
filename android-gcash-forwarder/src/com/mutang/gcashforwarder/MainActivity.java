package com.mutang.gcashforwarder;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    private EditText urlInput;
    private EditText apiKeyInput;
    private EditText deviceNameInput;
    private TextView statusText;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        ScrollView scrollView = new ScrollView(this);
        scrollView.setBackgroundColor(Color.parseColor("#F5F7FA"));

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(20);
        root.setPadding(pad, dp(28), pad, dp(32));

        TextView title = new TextView(this);
        title.setText("MUtang GCash 알림 전달기");
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22);
        title.setTextColor(Color.parseColor("#0F172A"));
        title.setPadding(0, 0, 0, dp(6));
        root.addView(title);

        TextView subtitle = new TextView(this);
        subtitle.setText("GCash 입금 알림을 서버로 전달하고 5분마다 온라인 신호를 보냅니다.");
        subtitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        subtitle.setTextColor(Color.parseColor("#475569"));
        subtitle.setPadding(0, 0, 0, dp(16));
        root.addView(subtitle);

        root.addView(makeLabel("서버 주소 (예: https://your-domain.com)"));
        urlInput = makeInput("https://your-domain.com", InputType.TYPE_TEXT_VARIATION_URI);
        urlInput.setText(ConfigStore.getServerUrl(this));
        root.addView(urlInput);

        root.addView(makeLabel("웹훅 API 키 (x-api-key)"));
        apiKeyInput = makeInput("WEBHOOK_API_KEY 입력", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        apiKeyInput.setText(ConfigStore.getApiKey(this));
        root.addView(apiKeyInput);

        root.addView(makeLabel("기기 이름"));
        deviceNameInput = makeInput("예: MUtang-Phone-1", InputType.TYPE_CLASS_TEXT);
        deviceNameInput.setText(ConfigStore.getDeviceName(this));
        root.addView(deviceNameInput);

        Button saveBtn = makeButton("1. 설정 저장 및 모니터링 시작", "#0052CC");
        saveBtn.setOnClickListener(v -> {
            String url = urlInput.getText().toString().trim();
            String key = apiKeyInput.getText().toString().trim();
            String name = deviceNameInput.getText().toString().trim();
            if (!(url.startsWith("https://") || url.startsWith("http://"))) {
                Toast.makeText(this, "서버 주소는 https:// 또는 http://로 시작해야 합니다.", Toast.LENGTH_LONG).show();
                return;
            }
            if (key.isEmpty()) {
                Toast.makeText(this, "웹훅 API 키를 입력해 주세요.", Toast.LENGTH_LONG).show();
                return;
            }
            ConfigStore.saveConfig(this, url, key, name);
            HeartbeatService.start(this);
            Toast.makeText(this, "저장되었습니다. 모니터링을 시작합니다.", Toast.LENGTH_SHORT).show();
            refreshStatus();
        });
        root.addView(saveBtn);

        Button listenerBtn = makeButton("2. 알림 접근 권한 설정 열기", "#1E293B");
        listenerBtn.setOnClickListener(v -> {
            try {
                startActivity(new Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS"));
            } catch (Exception e) {
                Toast.makeText(this, "알림 설정 화면을 열 수 없습니다.", Toast.LENGTH_SHORT).show();
            }
        });
        root.addView(listenerBtn);

        Button batteryBtn = makeButton("3. 배터리 최적화 해제", "#334155");
        batteryBtn.setOnClickListener(v -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                try {
                    PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
                    if (pm != null && pm.isIgnoringBatteryOptimizations(getPackageName())) {
                        Toast.makeText(this, "이미 배터리 최적화가 해제되어 있습니다.", Toast.LENGTH_SHORT).show();
                        return;
                    }
                    Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                    intent.setData(Uri.parse("package:" + getPackageName()));
                    startActivity(intent);
                } catch (Exception e) {
                    startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
                }
            }
        });
        root.addView(batteryBtn);

        Button heartbeatBtn = makeButton("연결 테스트 (하트비트 즉시 전송)", "#0F766E");
        heartbeatBtn.setOnClickListener(v -> {
            ConfigStore.saveConfig(
                    this,
                    urlInput.getText().toString(),
                    apiKeyInput.getText().toString(),
                    deviceNameInput.getText().toString()
            );
            Toast.makeText(this, "하트비트 전송 중...", Toast.LENGTH_SHORT).show();
            executor.execute(() -> {
                HttpClientHelper.Result res = HeartbeatService.sendHeartbeatNow(getApplicationContext());
                runOnUiThread(() -> {
                    Toast.makeText(
                            this,
                            res.isOk() ? "서버 연결 정상 (HTTP " + res.code + ")" : "연결 실패: " + res.summary(),
                            Toast.LENGTH_LONG
                    ).show();
                    refreshStatus();
                });
            });
        });
        root.addView(heartbeatBtn);

        statusText = new TextView(this);
        statusText.setBackgroundColor(Color.WHITE);
        statusText.setTextColor(Color.parseColor("#0F172A"));
        statusText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        statusText.setPadding(dp(14), dp(14), dp(14), dp(14));
        LinearLayout.LayoutParams statusParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        statusParams.topMargin = dp(18);
        statusText.setLayoutParams(statusParams);
        root.addView(statusText);

        scrollView.addView(root);
        setContentView(scrollView);

        if (ConfigStore.isConfigured(this)) {
            HeartbeatService.start(this);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        refreshStatus();
    }

    @Override
    protected void onDestroy() {
        executor.shutdownNow();
        super.onDestroy();
    }

    private void refreshStatus() {
        boolean listenerEnabled = HeartbeatService.isNotificationListenerEnabled(this);
        boolean batteryIgnored = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            batteryIgnored = pm != null && pm.isIgnoringBatteryOptimizations(getPackageName());
        }

        String summary = "현재 상태 요약\n"
                + "------------------------\n"
                + "기기 ID: " + ConfigStore.getDeviceId(this) + "\n"
                + "알림 접근 권한: " + (listenerEnabled ? "허용됨" : "미허용 (설정 필요)") + "\n"
                + "배터리 최적화 해제: " + (batteryIgnored ? "완료" : "미해제 (해제 권장)") + "\n"
                + "대기 중인 큐: " + ForwarderQueue.size(this) + "건\n"
                + "최근 상태: " + ConfigStore.getLastStatus(this) + "\n"
                + "최근 하트비트: " + ConfigStore.getLastHeartbeat(this) + "\n"
                + "최근 입금알림 전송: " + ConfigStore.getLastForward(this);

        statusText.setText(summary);
    }

    private TextView makeLabel(String text) {
        TextView tv = new TextView(this);
        tv.setText(text);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        tv.setTextColor(Color.parseColor("#334155"));
        tv.setPadding(0, dp(10), 0, dp(4));
        return tv;
    }

    private EditText makeInput(String hint, int inputType) {
        EditText et = new EditText(this);
        et.setHint(hint);
        et.setInputType(inputType);
        et.setBackgroundColor(Color.WHITE);
        et.setTextColor(Color.parseColor("#0F172A"));
        et.setHintTextColor(Color.parseColor("#94A3B8"));
        et.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        et.setPadding(dp(12), dp(12), dp(12), dp(12));
        et.setMinHeight(dp(48));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        et.setLayoutParams(params);
        return et;
    }

    private Button makeButton(String text, String colorHex) {
        Button btn = new Button(this);
        btn.setText(text);
        btn.setTextColor(Color.WHITE);
        btn.setBackgroundColor(Color.parseColor(colorHex));
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        btn.setGravity(Gravity.CENTER);
        btn.setMinHeight(dp(48));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        params.topMargin = dp(10);
        btn.setLayoutParams(params);
        return btn;
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                getResources().getDisplayMetrics()
        ));
    }
}
