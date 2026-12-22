// @ts-ignore
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
// @ts-ignore
import { createClient } from "jsr:@supabase/supabase-js@2";

declare const Deno: any;

const encoder = new TextEncoder();

// 길이가 달라도 안전한 상수시간 비교 (SHA-256 해시 후 XOR 비교)
async function safeEqual(a: string, b: string): Promise<boolean> {
  const hashA = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(a)));
  const hashB = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(b)));
  let diff = 0;
  for (let i = 0; i < hashA.length; i++) {
    diff |= hashA[i] ^ hashB[i];
  }
  return diff === 0;
}

function base64urlEncode(bytes: Uint8Array): string {
  let str = "";
  for (let i = 0; i < bytes.length; i++) {
    str += String.fromCharCode(bytes[i]);
  }
  return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64urlDecode(input: string): Uint8Array {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((acc, a) => acc + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

// HMAC-SHA256 기반 HKDF-Extract & Expand
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const prkKey = await crypto.subtle.importKey(
    "raw",
    salt.length > 0 ? salt : new Uint8Array(32),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const prk = new Uint8Array(await crypto.subtle.sign("HMAC", prkKey, ikm));
  const expandKey = await crypto.subtle.importKey(
    "raw",
    prk,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const t = new Uint8Array(await crypto.subtle.sign("HMAC", expandKey, concatBytes(info, new Uint8Array([1]))));
  return t.slice(0, length);
}

// RFC 8291 (aes128gcm) Web Push 페이로드 암호화
async function encryptWebPushPayload(
  payload: string,
  p256dhBase64: string,
  authBase64: string,
): Promise<Uint8Array> {
  const uaPublicBytes = base64urlDecode(p256dhBase64);
  const authSecret = base64urlDecode(authBase64);

  const uaPublicKey = await crypto.subtle.importKey(
    "raw",
    uaPublicBytes,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );

  // 송신측 임시 ECDH 키쌍 생성
  const asKeyPair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  );

  const asPublicBytes = new Uint8Array(await crypto.subtle.exportKey("raw", asKeyPair.publicKey));
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: uaPublicKey }, asKeyPair.privateKey, 256),
  );

  // IKM 도출
  const keyInfo = concatBytes(
    encoder.encode("WebPush: info\0"),
    uaPublicBytes,
    asPublicBytes,
  );
  const ikm = await hkdf(authSecret, sharedSecret, keyInfo, 32);

  // Content Encryption Key 및 Nonce 도출
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode("Content-Encoding: nonce\0"), 12);

  // 페이로드 패딩 (마지막 레코드 구분자 0x02)
  const plaintext = concatBytes(encoder.encode(payload), new Uint8Array([2]));

  const aesKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, plaintext),
  );

  // aes128gcm 헤더: salt(16) + rs(4, BE) + idlen(1) + keyid(65)
  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096, false);
  const header = concatBytes(salt, rs, new Uint8Array([asPublicBytes.length]), asPublicBytes);

  return concatBytes(header, ciphertext);
}

// 표준 JWK 방식 VAPID 서명 + aes128gcm Web Push 전송
async function sendWebPush(
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: string,
  vapidPublicKey: string,
  vapidPrivateKey: string,
  vapidSubject: string,
): Promise<boolean> {
  try {
    if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
      return false;
    }

    const pubBytes = base64urlDecode(vapidPublicKey);
    if (pubBytes.length !== 65 || pubBytes[0] !== 0x04) {
      throw new Error("Invalid uncompressed P-256 VAPID public key");
    }

    const x = base64urlEncode(pubBytes.slice(1, 33));
    const y = base64urlEncode(pubBytes.slice(33, 65));

    // 표준 JWK 포맷으로 ECDSA P-256 개인키 import (raw import는 WebCrypto 미지원)
    const signingKey = await crypto.subtle.importKey(
      "jwk",
      {
        kty: "EC",
        crv: "P-256",
        x,
        y,
        d: vapidPrivateKey,
        ext: true,
      },
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"],
    );

    const audience = new URL(subscription.endpoint).origin;
    const exp = Math.floor(Date.now() / 1000) + 12 * 60 * 60;
    const signingInput =
      base64urlEncode(encoder.encode(JSON.stringify({ typ: "JWT", alg: "ES256" }))) +
      "." +
      base64urlEncode(encoder.encode(JSON.stringify({ aud: audience, exp, sub: vapidSubject })));

    const signature = new Uint8Array(
      await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signingKey, encoder.encode(signingInput)),
    );
    const jwt = `${signingInput}.${base64urlEncode(signature)}`;

    const encryptedBody = await encryptWebPushPayload(
      payload,
      subscription.keys.p256dh,
      subscription.keys.auth,
    );

    const response = await fetch(subscription.endpoint, {
      method: "POST",
      headers: {
        Authorization: `vapid t=${jwt}, k=${vapidPublicKey}`,
        "Content-Type": "application/octet-stream",
        "Content-Encoding": "aes128gcm",
        TTL: "86400",
      },
      body: encryptedBody,
    });

    if (response.status !== 200 && response.status !== 201) {
      console.warn(`[Push] Push endpoint responded with status ${response.status}`);
      return false;
    }
    return true;
  } catch (error) {
    // 푸시 암호화/전송 실패 시 인앱 알림은 유지하고 에러만 로그
    console.error("[Push] Web Push failed (falling back to in-app notification):", error);
    return false;
  }
}

type ReminderKind = "due_reminder_d1" | "due_reminder_d2" | "overdue_reminder";

Deno.serve(async (req: Request) => {
  try {
    // 1. 진입부 CRON_SECRET 검증 (Fail-Closed + 상수시간 비교)
    const expectedSecret = Deno.env.get("CRON_SECRET")?.trim();
    if (!expectedSecret) {
      console.error("[DueNotif] CRON_SECRET is not configured.");
      return new Response(JSON.stringify({ error: "Function not configured" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }

    const authHeader = req.headers.get("Authorization") || "";
    const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const cronHeader = req.headers.get("x-cron-secret")?.trim() || "";
    const providedSecret = cronHeader || bearerToken;

    if (!providedSecret || !(await safeEqual(providedSecret, expectedSecret))) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY")?.trim() || "";
    const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY")?.trim() || "";
    const vapidSubject = Deno.env.get("VAPID_SUBJECT")?.trim() || "mailto:admin@mutang.com";
    const pushEnabled = Boolean(vapidPublicKey && vapidPrivateKey);

    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const todayStartIso = today.toISOString();
    const todayStr = todayStartIso.slice(0, 10);

    const tomorrow = new Date(today);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const tomorrowStr = tomorrow.toISOString().slice(0, 10);

    const dayAfter = new Date(today);
    dayAfter.setUTCDate(dayAfter.getUTCDate() + 2);
    const dayAfterStr = dayAfter.toISOString().slice(0, 10);

    // 2. active 및 overdue 상태 대출 모두 조회
    const { data: loans, error: loansError } = await supabase
      .from("loans")
      .select("id, lender_id, borrower_id, amount, due_date, repay_amount, status")
      .in("status", ["active", "overdue"])
      .not("due_date", "is", null);

    if (loansError) {
      console.error("[DueNotif] Loans query error:", loansError);
      return new Response(JSON.stringify({ error: "Failed to query loans" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }

    const targetLoans = (loans || []).filter((loan: any) => {
      const due = String(loan.due_date || "").slice(0, 10);
      if (!due) return false;
      if (loan.status === "overdue") return true;
      return due === tomorrowStr || due === dayAfterStr || due < todayStr;
    });

    if (targetLoans.length === 0) {
      return new Response(
        JSON.stringify({ message: "만기 임박 및 연체 대출 없음", processed: 0, push_enabled: pushEnabled }),
        { headers: { "Content-Type": "application/json" } },
      );
    }

    // 3. 당일 중복 발송 방지용 기존 알림 목록 미리 조회 (날짜 + 종류 + 대출 ID 기준)
    const { data: todayNotifications } = await supabase
      .from("notifications")
      .select("user_id, type, message")
      .gte("created_at", todayStartIso)
      .in("type", ["due_reminder_d1", "due_reminder_d2", "overdue_reminder"]);

    const sentKeys = new Set<string>();
    for (const row of todayNotifications || []) {
      const match = String(row.message || "").match(/\[Loan:\s*([a-f0-9-]+)\]/i);
      if (match?.[1]) {
        sentKeys.add(`${row.user_id}|${row.type}|${match[1].toLowerCase()}`);
      }
    }

    let notificationsInserted = 0;
    let duplicatesSkipped = 0;
    let pushSent = 0;
    let pushFailed = 0;

    const notifyParty = async (
      userId: string,
      loanId: string,
      kind: ReminderKind,
      title: string,
      message: string,
    ) => {
      const dedupeKey = `${userId}|${kind}|${loanId.toLowerCase()}`;
      if (sentKeys.has(dedupeKey)) {
        duplicatesSkipped++;
        return;
      }

      const fullMessage = `${message} [Loan: ${loanId}]`;
      const { error: notifError } = await supabase.from("notifications").insert({
        user_id: userId,
        title,
        message: fullMessage,
        type: kind,
      });

      if (notifError) {
        console.error("[DueNotif] Notification insert failed:", notifError.message);
        return;
      }

      sentKeys.add(dedupeKey);
      notificationsInserted++;

      if (!pushEnabled) return;

      const { data: subRows } = await supabase
        .from("push_subscriptions")
        .select("subscription")
        .eq("user_id", userId);

      for (const row of subRows || []) {
        if (!row?.subscription) continue;
        const ok = await sendWebPush(
          row.subscription as any,
          JSON.stringify({ title, body: message, loanId, type: kind }),
          vapidPublicKey,
          vapidPrivateKey,
          vapidSubject,
        );
        if (ok) pushSent++;
        else pushFailed++;
      }
    };

    for (const loan of targetLoans) {
      const due = String(loan.due_date || "").slice(0, 10);
      const displayAmount = Number(loan.repay_amount || loan.amount || 0).toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });

      let kind: ReminderKind;
      let borrowerTitle: string;
      let borrowerMessage: string;
      let lenderTitle: string;
      let lenderMessage: string;

      if (loan.status === "overdue" || due < todayStr) {
        kind = "overdue_reminder";
        borrowerTitle = "상환 기한 경과 (연체 안내)";
        borrowerMessage = `₱${displayAmount} 상환 만기일(${due})이 지났습니다. 빠른 상환을 진행해 주세요.`;
        lenderTitle = "대출 연체 발생 안내";
        lenderMessage = `₱${displayAmount} 대출의 만기일(${due})이 경과되어 연체 상태입니다.`;
      } else if (due === tomorrowStr) {
        kind = "due_reminder_d1";
        borrowerTitle = "상환 만기 내일까지 (D-1)";
        borrowerMessage = `₱${displayAmount} 상환이 내일(${due}) 만기입니다.`;
        lenderTitle = "대출 만기 내일까지 (D-1)";
        lenderMessage = `₱${displayAmount} 상환 만기일이 내일(${due})입니다.`;
      } else {
        kind = "due_reminder_d2";
        borrowerTitle = "상환 만기 모레까지 (D-2)";
        borrowerMessage = `₱${displayAmount} 상환이 모레(${due}) 만기입니다.`;
        lenderTitle = "대출 만기 모레까지 (D-2)";
        lenderMessage = `₱${displayAmount} 상환 만기일이 모레(${due})입니다.`;
      }

      if (loan.borrower_id) {
        await notifyParty(loan.borrower_id, loan.id, kind, borrowerTitle, borrowerMessage);
      }
      if (loan.lender_id) {
        await notifyParty(loan.lender_id, loan.id, kind, lenderTitle, lenderMessage);
      }
    }

    return new Response(
      JSON.stringify({
        message: "알림 발송 완료",
        loans_processed: targetLoans.length,
        notifications_inserted: notificationsInserted,
        duplicates_skipped: duplicatesSkipped,
        push_enabled: pushEnabled,
        push_sent: pushSent,
        push_failed: pushFailed,
      }),
      { headers: { "Content-Type": "application/json" } },
    );
  } catch (error) {
    console.error("[DueNotif] Edge function error:", error);
    return new Response(JSON.stringify({ error: "Internal Server Error" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
});
