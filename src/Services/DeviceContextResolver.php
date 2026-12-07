<?php

namespace SkillBloomer\QaReporter\Services;

use Illuminate\Http\Request;

/**
 * Extracts client IP, User-Agent browser/OS/device classification, and viewport
 * details for reproducible bug triage and reporter accountability.
 */
class DeviceContextResolver
{
    /**
     * @param  array<string, mixed>  $clientDevice
     * @return array{ip: string|null, summary: string, context: array<string, mixed>}
     */
    public function resolve(Request $request, array $clientDevice = []): array
    {
        $userAgent = (string) ($request->userAgent() ?? ($clientDevice['user_agent'] ?? ''));
        $browser = $this->detectBrowser($userAgent);
        $os = $this->detectOs($userAgent);
        $deviceType = $this->detectDeviceType($userAgent, $clientDevice);
        $viewport = (string) ($clientDevice['viewport'] ?? '');

        $summaryParts = array_values(array_filter([$browser, $os, $deviceType, $viewport]));
        $summary = implode(' · ', $summaryParts) ?: 'Unknown device';

        return [
            'ip' => $request->ip(),
            'summary' => substr($summary, 0, 255),
            'context' => array_filter([
                'browser' => $browser,
                'os' => $os,
                'device_type' => $deviceType,
                'user_agent' => substr($userAgent, 0, 500),
                'viewport' => $viewport ?: null,
                'screen' => $clientDevice['screen'] ?? null,
                'pixel_ratio' => $clientDevice['pixel_ratio'] ?? null,
                'language' => $clientDevice['language'] ?? $request->getPreferredLanguage(),
                'timezone' => $clientDevice['timezone'] ?? null,
                'theme' => $clientDevice['theme'] ?? null,
                'connection' => $clientDevice['connection'] ?? null,
                'referrer' => $request->headers->get('referer'),
                'breadcrumbs' => is_array($clientDevice['breadcrumbs'] ?? null) && $clientDevice['breadcrumbs'] !== []
                    ? array_slice($clientDevice['breadcrumbs'], -35)
                    : null,
            ], static fn (mixed $value): bool => $value !== null && $value !== ''),
        ];
    }

    private function detectBrowser(string $ua): string
    {
        return match (true) {
            str_contains($ua, 'Edg/') => 'Edge',
            str_contains($ua, 'OPR/') || str_contains($ua, 'Opera') => 'Opera',
            str_contains($ua, 'Chrome/') && ! str_contains($ua, 'Chromium') => 'Chrome',
            str_contains($ua, 'Firefox/') => 'Firefox',
            str_contains($ua, 'Safari/') && ! str_contains($ua, 'Chrome/') => 'Safari',
            $ua !== '' => 'Browser',
            default => 'Unknown Browser',
        };
    }

    private function detectOs(string $ua): string
    {
        return match (true) {
            str_contains($ua, 'iPhone') || str_contains($ua, 'iPad') => 'iOS',
            str_contains($ua, 'Android') => 'Android',
            str_contains($ua, 'Windows') => 'Windows',
            str_contains($ua, 'Mac OS X') || str_contains($ua, 'Macintosh') => 'macOS',
            str_contains($ua, 'Linux') => 'Linux',
            default => 'Unknown OS',
        };
    }

    /**
     * @param  array<string, mixed>  $clientDevice
     */
    private function detectDeviceType(string $ua, array $clientDevice): string
    {
        $width = (int) ($clientDevice['viewport_width'] ?? 0);

        if (preg_match('/iPhone|Android.*Mobile|Mobile/i', $ua) === 1 || ($width > 0 && $width < 768)) {
            return 'Mobile';
        }

        if (preg_match('/iPad|Tablet/i', $ua) === 1 || ($width >= 768 && $width < 1024)) {
            return 'Tablet';
        }

        return 'Desktop';
    }
}
