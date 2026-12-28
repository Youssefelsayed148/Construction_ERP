-- The rows a scheduled report run produced, rendered per viewer when downloaded. Only the latest run keeps them.
ALTER TABLE scheduled_report_runs ADD COLUMN IF NOT EXISTS output JSONB;
