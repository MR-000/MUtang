import crypto from 'crypto';

export interface ParsedGcashMessage {
  amount: number | null;
  referenceNo: string | null;
  effectiveRefNo: string;
  isHashRef: boolean;
  isIncoming: boolean;
  normalizedMessage: string;
}

const INCOMING_KEYWORDS = [
  /you\s+have\s+received/i,
  /received\s+(?:php|p|₱)?\s*[0-9]/i,
  /sent\s+you\s+(?:php|p|₱)?\s*[0-9]/i,
  /was\s+sent\s+to\s+you/i,
  /cash[\s-]?in/i,
  /express\s+send/i,
  /credited/i,
];

const OUTGOING_KEYWORDS = [
  /you\s+have\s+sent/i,
  /you\s+sent\s+(?:php|p|₱)?\s*[0-9]/i,
  /you\s+paid\s+(?:php|p|₱)?\s*[0-9]/i,
  /successfully\s+paid/i,
  /payment\s+to\s+/i,
  /withdrawn/i,
  /deducted/i,
];

const AMOUNT_PATTERNS: RegExp[] = [
  // "received PHP 1,000.37" / "received P1,000.37" / "received ₱1,000.37"
  /(?:received|sent\s+you|credited|cash[\s-]?in(?:\s+of)?)\s*(?:php|p|₱)\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)/i,
  // "received 1,000.37 PHP" / "received 1000.37 PHP"
  /(?:received|sent\s+you|credited)\s+([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)\s*(?:php|pesos?)/i,
  // "PHP 1,000.37 was sent to you" / "P1,000.37 has been received" / "₱1,000.37 received"
  /(?:php|p|₱)\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)\s*(?:was\s+sent\s+to\s+you|has\s+been\s+(?:received|credited)|received|credited)/i,
  // Fallback currency-first match (only used when message is verified incoming)
  /(?:php|₱)\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)/i,
  /(?:^|\s)p\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)(?=\s|$|[.,!?;:])/i,
  // Fallback amount-first match
  /([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)\s*(?:php|pesos?)/i,
];

const REF_PATTERNS: RegExp[] = [
  /(?:ref\.?\s*no\.?|reference\s*(?:no\.?|number|#)|ref\s*#?)\s*[:.-]?\s*([0-9]{6,20})/i,
  /\b([0-9]{13})\b/,
];

function normalizeMessage(message: string): string {
  return message
    .replace(/\r\n/g, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildMessageHash(message: string): string {
  const normalized = normalizeMessage(message).toLowerCase();
  const digest = crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
  return `HASH_${digest.slice(0, 24)}`;
}

export function parseAmountValue(rawAmount: string): number | null {
  const cleaned = rawAmount.replace(/,/g, '').trim();
  const parsed = Number.parseFloat(cleaned);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }
  return Number(parsed.toFixed(2));
}

export function parseGcashMessage(rawMessage: string): ParsedGcashMessage {
  const normalizedMessage = normalizeMessage(rawMessage);
  const looksOutgoing = OUTGOING_KEYWORDS.some((pattern) => pattern.test(normalizedMessage));
  const looksIncoming = INCOMING_KEYWORDS.some((pattern) => pattern.test(normalizedMessage));
  const isIncoming = looksIncoming && !looksOutgoing;

  let amount: number | null = null;
  if (isIncoming) {
    for (const pattern of AMOUNT_PATTERNS) {
      const match = normalizedMessage.match(pattern);
      if (match?.[1]) {
        const parsed = parseAmountValue(match[1]);
        if (parsed !== null) {
          amount = parsed;
          break;
        }
      }
    }
  }

  let referenceNo: string | null = null;
  for (const pattern of REF_PATTERNS) {
    const match = normalizedMessage.match(pattern);
    if (match?.[1]) {
      referenceNo = match[1].trim();
      break;
    }
  }

  const isHashRef = !referenceNo;
  const effectiveRefNo = referenceNo ?? buildMessageHash(normalizedMessage);

  return {
    amount,
    referenceNo,
    effectiveRefNo,
    isHashRef,
    isIncoming,
    normalizedMessage,
  };
}
