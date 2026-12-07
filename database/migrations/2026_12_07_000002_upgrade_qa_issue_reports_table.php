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
            if (! Schema::hasColumn('qa_issue_reports', 'fingerprint')) {
                $table->string('fingerprint', 64)->nullable()->index()->after('category');
            }
            if (! Schema::hasColumn('qa_issue_reports', 'occurrence_count')) {
                $table->unsignedInteger('occurrence_count')->default(1)->after('fingerprint');
            }
            if (! Schema::hasColumn('qa_issue_reports', 'video_path')) {
                $table->string('video_path')->nullable()->after('screenshot_path');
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
            foreach (['fingerprint', 'occurrence_count', 'video_path'] as $col) {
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
