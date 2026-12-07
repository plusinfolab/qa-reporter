<?php

namespace SkillBloomer\QaReporter;

use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Contracts\Http\Kernel;
use Illuminate\Support\ServiceProvider;
use Inertia\Inertia;
use Laravel\Mcp\Facades\Mcp;
use SkillBloomer\QaReporter\Console\Commands\QaDoctorCommand;
use SkillBloomer\QaReporter\Console\Commands\QaInstallCommand;
use SkillBloomer\QaReporter\Console\Commands\QaListCommand;
use SkillBloomer\QaReporter\Console\Commands\QaPromptCommand;
use SkillBloomer\QaReporter\Console\Commands\QaPruneCommand;
use SkillBloomer\QaReporter\Console\Commands\QaResolveCommand;
use SkillBloomer\QaReporter\Console\Commands\QaShowCommand;
use SkillBloomer\QaReporter\Http\Middleware\AttachQaRequestContext;
use SkillBloomer\QaReporter\Http\Middleware\EnsureQaEnabled;
use SkillBloomer\QaReporter\Http\Middleware\EnsureQaTriageAccess;
use SkillBloomer\QaReporter\Mcp\QaReporterMcpServer;
use SkillBloomer\QaReporter\Services\DeviceContextResolver;
use SkillBloomer\QaReporter\Services\LaravelLogExcerptService;
use SkillBloomer\QaReporter\Services\LaravelRequestProfiler;
use SkillBloomer\QaReporter\Services\PayloadRedactor;
use SkillBloomer\QaReporter\Services\QaAccessGate;
use SkillBloomer\QaReporter\Services\QaReportService;
use SkillBloomer\QaReporter\Services\QaSettingsService;
use SkillBloomer\QaReporter\Services\QaWebhookNotifier;
use SkillBloomer\QaReporter\Services\SourceLocationResolver;

class QaReporterServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->mergeConfigFrom(__DIR__.'/../config/qa-reporter.php', 'qa-reporter');

        $this->app->singleton(PayloadRedactor::class);
        $this->app->singleton(DeviceContextResolver::class);
        $this->app->singleton(LaravelLogExcerptService::class);
        $this->app->singleton(QaSettingsService::class);
        $this->app->singleton(LaravelRequestProfiler::class);
        $this->app->singleton(QaWebhookNotifier::class);
        $this->app->singleton(QaAccessGate::class);
        $this->app->singleton(SourceLocationResolver::class);
        $this->app->singleton(QaReportService::class);
    }

    public function boot(): void
    {
        $this->loadMigrationsFrom(__DIR__.'/../database/migrations');
        $this->loadViewsFrom(__DIR__.'/../resources/views', 'qa-reporter');

        if ($this->app->runningInConsole()) {
            $this->publishes([
                __DIR__.'/../config/qa-reporter.php' => config_path('qa-reporter.php'),
            ], 'qa-reporter-config');

            $this->publishes([
                __DIR__.'/../dist' => public_path('vendor/qa-reporter'),
            ], 'qa-reporter-assets');

            $this->commands([
                QaInstallCommand::class,
                QaDoctorCommand::class,
                QaPruneCommand::class,
                QaListCommand::class,
                QaShowCommand::class,
                QaPromptCommand::class,
                QaResolveCommand::class,
            ]);
        }

        if (class_exists(Mcp::class)) {
            Mcp::local('qa-reporter', QaReporterMcpServer::class);
        }

        $this->loadRoutesFrom(__DIR__.'/../routes/web.php');

        if (class_exists(Mcp::class)) {
            $prefix = trim((string) config('qa-reporter.route_prefix', '_qa'), '/');
            Mcp::web('/'.$prefix.'/mcp', QaReporterMcpServer::class)
                ->middleware([EnsureQaEnabled::class, EnsureQaTriageAccess::class]);
        }

        $kernel = $this->app->make(Kernel::class);
        if (method_exists($kernel, 'prependToMiddlewarePriority')) {
            $kernel->prependToMiddlewarePriority(EnsureQaEnabled::class);
        }
        if (method_exists($kernel, 'pushMiddleware')) {
            $kernel->pushMiddleware(AttachQaRequestContext::class);
        }

        if (class_exists(Inertia::class)) {
            Inertia::share('qaReporter', fn (): array => $this->app->make(QaAccessGate::class)->inertiaSharedProps(request()));
        }

        if ($this->app->runningInConsole()) {
            $this->callAfterResolving(Schedule::class, function (Schedule $schedule): void {
                $settings = $this->app->make(QaSettingsService::class)->get();
                if ($settings['auto_prune_schedule'] && $settings['prune_after_days'] > 0) {
                    $schedule->command('qa:prune', ['--days' => $settings['prune_after_days']])
                        ->dailyAt('03:15')
                        ->withoutOverlapping();
                }
            });
        }
    }
}
