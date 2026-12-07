select jsonb_pretty(jsonb_build_object(
  'public_tables', (select jsonb_agg(table_name order by table_name)
    from information_schema.tables where table_schema='public' and table_type='BASE TABLE'),
  'private_schema_exists', exists(select 1 from information_schema.schemata where schema_name='private'),
  'app_functions', (select jsonb_agg(jsonb_build_object('schema',n.nspname,'name',p.proname,
      'security_definer',p.prosecdef,'search_path',p.proconfig) order by n.nspname,p.proname)
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('public','private') and p.prokind='f'),
  'public_functions', (select jsonb_agg(p.proname order by p.proname)
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.prokind='f'),
  'rls', (select jsonb_agg(jsonb_build_object('table',c.relname,'enabled',c.relrowsecurity,'forced',c.relforcerowsecurity)
    order by c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relkind='r'),
  'policies', (select jsonb_agg(jsonb_build_object('table',tablename,'name',policyname,'command',cmd)
    order by tablename,policyname) from pg_policies where schemaname='public'),
  'private_message_audit_foreign_keys', (select count(*) from pg_constraint
    where conrelid='public.private_message_audit'::regclass and contype='f'),
  'auth_profile_trigger', exists(select 1 from pg_trigger t join pg_class c on c.oid=t.tgrelid
    join pg_namespace n on n.oid=c.relnamespace where n.nspname='auth' and c.relname='users'
      and t.tgname='on_auth_user_created_my_santa' and not t.tgisinternal),
  'security_definer_functions_without_empty_search_path', (select coalesce(jsonb_agg(n.nspname||'.'||p.proname), '[]'::jsonb)
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where p.prosecdef and (p.proconfig is null or not p.proconfig @> array['search_path=""'])),
  'anon_can_select_sensitive_tables', (select coalesce(jsonb_agg(t.table_name), '[]'::jsonb)
    from (values ('private_addresses'),('assignments'),('private_message_audit'),('messages'),('notification_subscriptions')) as t(table_name)
    where has_table_privilege('anon','public.'||t.table_name,'SELECT')),
  'authenticated_can_select_private_audit', has_table_privilege('authenticated','public.private_message_audit','SELECT'),
  'postgrest_exposed_schemas_setting', current_setting('pgrst.db_schemas',true),
  'expiry_cron_job', (select jsonb_agg(jsonb_build_object('name',jobname,'schedule',schedule,'command',command)
    order by jobname) from cron.job where jobname='my-santa-expire-draws'),
  'applied_migration', (select version from supabase_migrations.schema_migrations where version='20261206000100')
  ,'applied_envelope_claim_migration', (select version from supabase_migrations.schema_migrations where version='20261206000200')
  ,'open_envelope_function', pg_get_functiondef('public.open_secret_santa_packet(uuid,uuid)'::regprocedure)
)) as remote_migration_verification;
