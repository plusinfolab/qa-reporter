<?php

namespace SkillBloomer\QaReporter\Services;

/**
 * Recursively sanitizes structured payloads and log lines so secrets, tokens,
 * passwords, and sensitive headers never persist inside QA bug packets.
 */
class PayloadRedactor
{
    /**
     * @param  array<string, mixed>|array<int, mixed>  $payload
     * @return array<string, mixed>|array<int, mixed>
     */
    public function redactArray(array $payload, int $depth = 0): array
    {
        if ($depth > 8) {
            return ['_truncated' => 'Max depth exceeded'];
        }

        $sensitiveKeys = $this->normalizedSensitiveKeys();
        $result = [];

        foreach ($payload as $key => $value) {
            $keyString = strtolower((string) $key);
            if ($this->matchesSensitiveKey($keyString, $sensitiveKeys)) {
                $result[$key] = '[REDACTED]';

                continue;
            }

            if (is_array($value)) {
                $result[$key] = $this->redactArray($value, $depth + 1);

                continue;
            }

            if (is_string($value)) {
                $result[$key] = $this->redactString($value);

                continue;
            }

            $result[$key] = $value;
        }

        return $result;
    }

    public function redactString(string $input): string
    {
        if ($input === '') {
            return '';
        }

        $patterns = [
            '/Bearer\s+[A-Za-z0-9\-._~+\/]+=*/i' => 'Bearer [REDACTED]',
            '/(["\']?(?:password|secret|token|api[_-]?key|authorization|cookie|xsrf|csrf)["\']?\s*[:=]\s*["\']?)([^"\'\s,&;]+)/i' => '$1[REDACTED]',
            '/(?:AIza|sk-|ghp_|gho_|xoxb-|rk_live_|rzp_live_)[A-Za-z0-9_\-]+/' => '[REDACTED_KEY]',
        ];

        $sanitized = preg_replace(array_keys($patterns), array_values($patterns), $input) ?? $input;

        if (strlen($sanitized) > 4000) {
            return substr($sanitized, 0, 4000).'…[truncated]';
        }

        return $sanitized;
    }

    /**
     * @return list<string>
     */
    private function normalizedSensitiveKeys(): array
    {
        return array_values(array_map(
            static fn (mixed $item): string => strtolower((string) $item),
            (array) config('qa-reporter.sensitive_keys', [])
        ));
    }

    /**
     * @param  list<string>  $sensitiveKeys
     */
    private function matchesSensitiveKey(string $key, array $sensitiveKeys): bool
    {
        foreach ($sensitiveKeys as $needle) {
            if ($needle !== '' && str_contains($key, $needle)) {
                return true;
            }
        }

        return false;
    }
}
