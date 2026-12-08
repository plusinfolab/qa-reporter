<?php

use Illuminate\Foundation\Http\Middleware\ValidateCsrfToken;
use Illuminate\Foundation\Http\Middleware\VerifyCsrfToken;
use Illuminate\Support\Facades\Route;
use SkillBloomer\QaReporter\Http\Controllers\QaAssetController;
use SkillBloomer\QaReporter\Http\Controllers\QaAuthController;
use SkillBloomer\QaReporter\Http\Controllers\QaReportController;
use SkillBloomer\QaReporter\Http\Controllers\QaTriageController;
use SkillBloomer\QaReporter\Http\Middleware\EnsureQaCsrfExceptApiToken;
use SkillBloomer\QaReporter\Http\Middleware\EnsureQaEnabled;
use SkillBloomer\QaReporter\Http\Middleware\EnsureQaTriageAccess;

$prefix = trim((string) config('qa-reporter.route_prefix', '_qa'), '/');
$rateLimit = max(3, (int) config('qa-reporter.submit_per_minute', 15));

Route::middleware([EnsureQaEnabled::class, 'web'])
    ->prefix($prefix)
    ->as('qa-reporter.')
    ->group(function () use ($rateLimit): void {
        Route::get('assets/{file}', [QaAssetController::class, 'asset'])
            ->where('file', '[A-Za-z0-9_.\\-/]+')
            ->name('assets');
        Route::get('csrf', fn () => response()->json(['csrf_token' => csrf_token()]))->name('csrf');
        Route::get('login', [QaAuthController::class, 'showLogin'])->name('login');
        Route::post('login', [QaAuthController::class, 'authenticate'])->middleware('throttle:10,1')->name('login.post');
        Route::post('logout', [QaAuthController::class, 'logout'])->name('logout');

        Route::post('reports', [QaReportController::class, 'store'])
            ->middleware('throttle:'.$rateLimit.',1')
            ->name('reports.store');

        Route::get('my-reports', [QaReportController::class, 'myReports'])->name('my-reports.index');
        Route::post('my-reports/{reportId}/verify', [QaReportController::class, 'verifyOwnReport'])
            ->whereNumber('reportId')
            ->name('my-reports.verify');

        Route::middleware(EnsureQaTriageAccess::class)->group(function (): void {
            Route::get('/', [QaTriageController::class, 'index'])->name('triage');
            Route::get('api/settings', [QaTriageController::class, 'settings'])->name('api.settings.show');
            Route::get('reports', fn () => redirect()->route('qa-reporter.triage'))->name('reports.legacy');
            Route::get('api/stats', [QaReportController::class, 'stats'])->name('api.stats');
            Route::get('api/reports', [QaReportController::class, 'index'])->name('api.reports.index');
            Route::get('api/reports/{reportId}', [QaReportController::class, 'show'])->whereNumber('reportId')->name('api.reports.show');
            Route::get('reports/{reportId}/prompt', [QaReportController::class, 'prompt'])->whereNumber('reportId')->name('reports.prompt');
            Route::get('reports/{reportId}/screenshot', [QaReportController::class, 'screenshot'])->whereNumber('reportId')->name('reports.screenshot');
            Route::get('reports/{reportId}/target-screenshot/{index}', [QaReportController::class, 'targetScreenshot'])->whereNumber(['reportId', 'index'])->name('reports.target-screenshot');
            Route::get('reports/{reportId}/video', [QaReportController::class, 'video'])->whereNumber('reportId')->name('reports.video');

            Route::withoutMiddleware([ValidateCsrfToken::class, VerifyCsrfToken::class])
                ->middleware(EnsureQaCsrfExceptApiToken::class)
                ->group(function (): void {
                    Route::put('api/settings', [QaTriageController::class, 'updateSettings'])->name('api.settings.update');
                    Route::post('api/prune', [QaTriageController::class, 'prune'])->name('api.prune');
                    Route::patch('api/reports/{reportId}', [QaReportController::class, 'update'])->whereNumber('reportId')->name('api.reports.update');
                    Route::delete('api/reports/{reportId}', [QaReportController::class, 'destroy'])->whereNumber('reportId')->name('api.reports.destroy');
                    Route::post('api/reports/{reportId}/comment', [QaReportController::class, 'comment'])->whereNumber('reportId')->name('api.reports.comment');
                    Route::post('api/reports/{reportId}/reopen', [QaReportController::class, 'reopen'])->whereNumber('reportId')->name('api.reports.reopen');
                });
        });
    });
