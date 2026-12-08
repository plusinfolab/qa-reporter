<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('qa_issue_reports')) {
            return;
        }

        Schema::table('qa_issue_reports', function (Blueprint $table): void {
            if (! Schema::hasColumn('qa_issue_reports', 'started_by')) {
                $table->string('started_by', 120)->nullable()->after('assigned_to');
            }
            if (! Schema::hasColumn('qa_issue_reports', 'started_at')) {
                $table->timestamp('started_at')->nullable()->after('started_by');
            }
            if (! Schema::hasColumn('qa_issue_reports', 'resolution_branch')) {
                $table->string('resolution_branch', 150)->nullable()->after('resolution_commit');
            }
            if (! Schema::hasColumn('qa_issue_reports', 'resolution_pr')) {
                $table->string('resolution_pr', 100)->nullable()->after('resolution_branch');
            }
            if (! Schema::hasColumn('qa_issue_reports', 'reopened_count')) {
                $table->unsignedInteger('reopened_count')->default(0)->after('resolved_at');
            }
            if (! Schema::hasColumn('qa_issue_reports', 'last_reopened_at')) {
                $table->timestamp('last_reopened_at')->nullable()->after('reopened_count');
            }
        });
    }

    public function down(): void
    {
        if (! Schema::hasTable('qa_issue_reports')) {
            return;
        }

        Schema::table('qa_issue_reports', function (Blueprint $table): void {
            $dropColumns = [];
            foreach (['started_by', 'started_at', 'resolution_branch', 'resolution_pr', 'reopened_count', 'last_reopened_at'] as $col) {
                if (Schema::hasColumn('qa_issue_reports', $col)) {
                    $dropColumns[] = $col;
                }
            }
            if ($dropColumns !== []) {
                $table->dropColumn($dropColumns);
            }
        });
    }
};
