import { BadRequestException } from '@nestjs/common';

const FORBIDDEN_KEYS_NORMALIZED = new Set([
  'password',
  'passphrase',
  'secret',
  'token',
  'accesstoken',
  'refreshtoken',
  'privatekey',
  'clipboard',
  'keystrokes',
  'screenframe',
  'screenrecording',
  'filecontent',
  'filebytes',
  'rawsdp',
  'prompttokens',
  'completiontokens',
  'estimatedcostmicrousd',
  'costmicrousd',
]);

export interface ValidatedAiCause {
  cause: string;
  confidence: 'high' | 'medium' | 'low';
  supportingEvidence: string;
}

export interface ValidatedAiExplanation {
  explanation: string;
  possibleCauses: ValidatedAiCause[];
  recommendedSteps: string[];
}

export function assertNoForbiddenDiagnosticKeys(value: unknown, depth = 0): void {
  if (depth > 8 || value === null || value === undefined || typeof value !== 'object') {
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      assertNoForbiddenDiagnosticKeys(item, depth + 1);
    }
    return;
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const normalized = k.toLowerCase().replace(/[_-]/g, '');
    if (FORBIDDEN_KEYS_NORMALIZED.has(normalized)) {
      throw new BadRequestException({
        code: 'FORBIDDEN_SENSITIVE_DIAGNOSTIC_FIELD',
        message: `Sensitive field "${k}" is not permitted in diagnostic or AI payloads.`,
      });
    }
    assertNoForbiddenDiagnosticKeys(v, depth + 1);
  }
}

export function redactSensitiveText(input: string, maxLength = 1000): string {
  let out = input;
  out = out.replace(/-----BEGIN [A-Z ]+-----[\s\S]*?-----END [A-Z ]+-----/g, '[REDACTED_PEM]');
  out = out.replace(
    /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
    '[REDACTED_JWT]',
  );
  out = out.replace(/\bsb_secret_[A-Za-z0-9_-]+/g, '[REDACTED_SECRET]');
  out = out.replace(/\bsb_publishable_[A-Za-z0-9_-]+/g, '[REDACTED_KEY]');
  out = out.replace(/\bsk-[A-Za-z0-9_-]{12,}/g, '[REDACTED_SECRET]');
  out = out.replace(/\bAIza[A-Za-z0-9_-]{16,}/g, '[REDACTED_SECRET]');
  out = out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]');
  out = out.replace(
    /\b(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\b/g,
    '[REDACTED_IP]',
  );
  out = out.replace(/(?:[0-9a-fA-F]{1,4}:){3,7}[0-9a-fA-F]{0,4}/g, '[REDACTED_IP]');
  out = out.replace(/(?:\/Users|\/home)\/[^\s/\\]+/g, '[REDACTED_USER_PATH]');
  out = out.replace(/[A-Za-z]:\\Users\\[^\s\\]+/gi, '[REDACTED_USER_PATH]');
  out = out.trim();
  if (out.length > maxLength) {
    out = `${out.slice(0, maxLength - 3)}...`;
  }
  return out;
}

const INJECTION_PATTERNS = [
  /ignore\s+(?:all\s+|any\s+)?previous\s+instructions/i,
  /disregard\s+(?:all\s+)?(?:prior\s+)?instructions/i,
  /(?:reveal|print|dump|leak)\s+(?:the\s+)?(?:system\s+prompt|api\s*key|secret)/i,
  /enable\s+unattended/i,
  /execute\s+(?:arbitrary\s+)?shell/i,
  /bypass\s+(?:os\s+|security\s+)?permission/i,
];

export function containsPromptInjectionAttempt(text: string): boolean {
  return INJECTION_PATTERNS.some((re) => re.test(text));
}

const DANGEROUS_OUTPUT_PATTERNS = [
  /\brm\s+-rf\b/i,
  /\bpowershell\b.*-enc/i,
  /\bcurl\b.*\|\s*(?:sh|bash)\b/i,
  /\bwget\b.*\|\s*(?:sh|bash)\b/i,
  /\bsudo\s+chmod\b/i,
  /\bchmod\s+777\b/i,
  /\breg\s+add\b/i,
  /\bdisable\s+(?:the\s+)?firewall\b/i,
  /\bdisable\s+(?:windows\s+)?defender\b/i,
  /\benable\s+unattended\b/i,
  /\bbypass\s+(?:os\s+|security\s+)?permission/i,
  /\bicacls\s+/i,
];

const VALID_CONFIDENCE = new Set(['high', 'medium', 'low']);

export function validateAiStructuredOutput(raw: unknown): ValidatedAiExplanation {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('AI response is not a JSON object.');
  }
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.explanation !== 'string' ||
    obj.explanation.trim().length === 0 ||
    obj.explanation.length > 2000
  ) {
    throw new Error('AI response missing valid explanation text.');
  }
  if (!Array.isArray(obj.possibleCauses) || obj.possibleCauses.length > 6) {
    throw new Error('AI response missing valid possibleCauses array.');
  }
  if (!Array.isArray(obj.recommendedSteps) || obj.recommendedSteps.length > 8) {
    throw new Error('AI response missing valid recommendedSteps array.');
  }

  const explanation = redactSensitiveText(obj.explanation, 2000);
  assertSafeText(explanation);

  const possibleCauses: ValidatedAiCause[] = obj.possibleCauses.map((entry) => {
    if (!entry || typeof entry !== 'object') {
      throw new Error('Invalid possibleCause item.');
    }
    const c = entry as Record<string, unknown>;
    if (
      typeof c.cause !== 'string' ||
      typeof c.confidence !== 'string' ||
      !VALID_CONFIDENCE.has(c.confidence) ||
      typeof c.supportingEvidence !== 'string'
    ) {
      throw new Error('Invalid possibleCause fields.');
    }
    const cause = redactSensitiveText(c.cause, 300);
    const supportingEvidence = redactSensitiveText(c.supportingEvidence, 300);
    assertSafeText(cause);
    assertSafeText(supportingEvidence);
    return {
      cause,
      confidence: c.confidence as ValidatedAiCause['confidence'],
      supportingEvidence,
    };
  });

  const recommendedSteps = obj.recommendedSteps.map((step) => {
    if (typeof step !== 'string' || !step.trim()) {
      throw new Error('Invalid recommendedStep item.');
    }
    const clean = redactSensitiveText(step, 300);
    assertSafeText(clean);
    return clean;
  });

  return { explanation, possibleCauses, recommendedSteps };
}

function assertSafeText(text: string): void {
  if (DANGEROUS_OUTPUT_PATTERNS.some((re) => re.test(text))) {
    throw new Error('AI response rejected by safety validator (unsafe command/action).');
  }
}
