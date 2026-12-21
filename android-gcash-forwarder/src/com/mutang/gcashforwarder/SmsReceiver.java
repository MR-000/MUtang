package com.mutang.gcashforwarder;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.telephony.SmsMessage;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class SmsReceiver extends BroadcastReceiver {
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !"android.provider.Telephony.SMS_RECEIVED".equals(intent.getAction())) {
            return;
        }

        Bundle bundle = intent.getExtras();
        if (bundle == null) {
            return;
        }

        Object[] pdus = (Object[]) bundle.get("pdus");
        String format = bundle.getString("format");
        if (pdus == null || pdus.length == 0) {
            return;
        }

        StringBuilder fullMessage = new StringBuilder();
        String sender = "";

        for (Object pdu : pdus) {
            if (!(pdu instanceof byte[])) {
                continue;
            }
            SmsMessage sms = SmsMessage.createFromPdu((byte[]) pdu, format);
            if (sms == null) {
                continue;
            }
            if (sender.isEmpty() && sms.getOriginatingAddress() != null) {
                sender = sms.getOriginatingAddress();
            }
            if (sms.getMessageBody() != null) {
                fullMessage.append(sms.getMessageBody());
            }
        }

        String messageBody = fullMessage.toString().trim();
        if (messageBody.isEmpty()) {
            return;
        }

        String lower = messageBody.toLowerCase();
        String senderLower = sender.toLowerCase();
        boolean isGcashRelated = senderLower.contains("gcash")
                || lower.contains("gcash")
                || lower.contains("ref. no")
                || lower.contains("ref no");
        boolean isIncoming = lower.contains("received")
                || lower.contains("sent you")
                || lower.contains("was sent to you")
                || lower.contains("credited");

        if (!isGcashRelated || !isIncoming) {
            return;
        }

        if (NotificationDeduper.isDuplicate("sms", messageBody)) {
            return;
        }

        final Context appContext = context.getApplicationContext();
        final String finalSender = sender;
        EXECUTOR.execute(() -> {
            ForwarderQueue.enqueue(appContext, "sms", finalSender, messageBody);
            ForwarderQueue.flush(appContext);
        });
    }
}
