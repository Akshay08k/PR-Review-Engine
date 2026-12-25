export interface RedactionResult {
  redactedText: string;
  redactionCount: number;
  kinds: string[];
}

interface SecretRule {
  kind: string;
  pattern: RegExp;
  replace: (...args: string[]) => string;
}

const SECRET_RULES: SecretRule[] = [
  {
    kind: 'PRIVATE_KEY',
    pattern:
      /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    replace: () => '[REDACTED:PRIVATE_KEY]',
  },
  {
    kind: 'GITHUB_TOKEN',
    pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
    replace: () => '[REDACTED:GITHUB_TOKEN]',
  },
  {
    kind: 'AWS_ACCESS_KEY',
    pattern: /\bAKIA[0-9A-Z]{16}\b/g,
    replace: () => '[REDACTED:AWS_ACCESS_KEY]',
  },
  {
    kind: 'API_KEY',
    pattern: /\bsk-[A-Za-z0-9_-]{16,}\b/g,
    replace: () => '[REDACTED:API_KEY]',
  },
  {
    kind: 'BEARER_TOKEN',
    pattern: /\bBearer\s+[A-Za-z0-9\-._~+/]{12,}=*/gi,
    replace: () => 'Bearer [REDACTED:TOKEN]',
  },
  {
    kind: 'CREDENTIAL',
    pattern:
      /(\b(?:api[_-]?key|secret|password|passwd|access[_-]?token|auth[_-]?token|private[_-]?key)\b\s*[:=]\s*['"])([^'"]{6,})(['"])/gi,
    replace: (_full, prefix, _secret, suffix) =>
      `${prefix}[REDACTED:CREDENTIAL]${suffix}`,
  },
];

/**
 * Detects and redacts secrets/credentials before caching or external AI egress.
 */
export function redactSecrets(text: string): RedactionResult {
  if (!text) {
    return { redactedText: text, redactionCount: 0, kinds: [] };
  }

  let redactedText = text;
  let redactionCount = 0;
  const kinds = new Set<string>();

  for (const rule of SECRET_RULES) {
    redactedText = redactedText.replace(rule.pattern, (...args: string[]) => {
      redactionCount += 1;
      kinds.add(rule.kind);
      return rule.replace(...args);
    });
  }

  return {
    redactedText,
    redactionCount,
    kinds: Array.from(kinds),
  };
}
