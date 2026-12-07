begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

select has_table('public','profiles');
select has_table('public','private_addresses');
select has_table('public','exchange_groups');
select has_table('public','group_members');
select has_table('public','assignments');
select has_table('public','messages');
select has_table('public','private_message_audit');
select has_table('public','notification_subscriptions');
select col_not_exists('public','messages','sender_id');
select ok((select c.relrowsecurity from pg_class c where c.oid='public.private_message_audit'::regclass), 'private audit has RLS enabled');
select ok((select bool_and(c.relrowsecurity) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'), 'RLS is enabled on every public table');
select ok((select count(*)>=2 from pg_constraint where conrelid='public.private_message_audit'::regclass and contype='f'), 'audit rows have message and assignment foreign keys');
select ok((select count(*)>=1 from pg_policies where schemaname='public' and tablename='assignments' and cmd='SELECT'), 'assignment access is policy controlled');
select ok((select count(*)=1 from cron.job where jobname='my-santa-expire-draws'), '24-hour draw expiry job is scheduled');
select ok((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid='private.finalize_expired_draws()'::regprocedure), 'expiry function is security definer with an empty search_path');

select * from finish();
rollback;

