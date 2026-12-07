<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('qa_issue_reports')) {
            Schema::create('qa_issue_reports', function (Blueprint $table): void {
                $table->id();
                $table->string('reference', 32)->unique();
                $table->string('title');
                $table->text('description')->nullable();
                $table->string('severity', 20)->default('medium')->index();
                $table->string('status', 30)->default('open')->index();
                $table->string('category', 40)->default('bug')->index();

                $table->string('environment', 32)->default('local')->index();
                $table->string('page_url', 1024);
                $table->string('route_name')->nullable()->index();
                $table->string('inertia_component')->nullable()->index();
                $table->string('request_id', 64)->nullable()->index();

                $table->string('reporter_guard', 40)->nullable()->index();
                $table->unsignedBigInteger('reporter_user_id')->nullable()->index();
                $table->string('reporter_name')->nullable();
                $table->string('reporter_email')->nullable();
                $table->string('reporter_role')->nullable();
                $table->unsignedBigInteger('effective_owner_id')->nullable();
                $table->string('reporter_ip', 64)->nullable();
                $table->string('device_summary')->nullable();
                $table->json('device_context')->nullable();

                $table->json('element_context')->nullable();
                $table->json('page_state')->nullable();
                $table->json('console_errors')->nullable();
                $table->json('network_calls')->nullable();
                $table->longText('server_log_excerpt')->nullable();
                $table->string('screenshot_path')->nullable();

                $table->string('assigned_to')->nullable();
                $table->string('resolved_by')->nullable();
                $table->string('resolution_commit', 100)->nullable();
                $table->text('resolution_notes')->nullable();
                $table->timestamp('resolved_at')->nullable();
                $table->timestamps();
            });
        }

        if (! Schema::hasTable('qa_issue_events')) {
            Schema::create('qa_issue_events', function (Blueprint $table): void {
                $table->id();
                $table->foreignId('qa_issue_report_id')
                    ->constrained('qa_issue_reports')
                    ->cascadeOnDelete();
                $table->string('event_type', 40)->index();
                $table->string('actor_name')->nullable();
                $table->string('actor_type', 40)->nullable();
                $table->text('note')->nullable();
                $table->json('meta')->nullable();
                $table->timestamps();
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('qa_issue_events');
        Schema::dropIfExists('qa_issue_reports');
    }
};
