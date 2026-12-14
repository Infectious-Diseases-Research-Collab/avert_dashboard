-- Give the service role (used only by the avert_data upload pipeline) a 60 s
-- statement timeout instead of the API's default 8 s. refresh_quality_issues()
-- had grown to ~9 s right after a full upload, so every pipeline run failed at
-- the data-quality refresh. Dashboard users run as `authenticated`, whose
-- timeout is unchanged.

alter role service_role set statement_timeout = '60s';

-- PostgREST reads role settings at startup; make it pick this one up now.
notify pgrst, 'reload config';
