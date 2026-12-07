-- Secure group deletion and guarded account deletion for My Santa.
-- All group cleanup runs in a single PostgreSQL transaction. Auth users are
-- removed only through Supabase Auth Admin from the delete-account Edge Function.

create or replace function public.delete_secret_santa_group(p_group_id uuid)
returns jsonb
language plpgsql
security definer
set search_path=''
as $$
declare
  caller uuid := auth.uid();
  target public.exchange_groups%rowtype;
begin
  if caller is null or not private.is_verified_user() then
    raise exception using errcode='42501',message='Verified sign-in required.';
  end if;

  select g.* into target
  from public.exchange_groups g
  where g.id=p_group_id
  for update;

  if not found then
    raise exception using errcode='P0002',message='This group no longer exists.';
  end if;
  if target.host_id<>caller then
    raise exception using errcode='42501',message='Only the group host can delete this group.';
  end if;

  -- The audit row references both the recipient-facing message and assignment,
  -- so remove it before either parent. Every statement is part of this RPC's
  -- transaction; an error rolls all of the deletion back.
  delete from public.private_message_audit where group_id=p_group_id;
  delete from public.messages where group_id=p_group_id;
  delete from public.assignments where group_id=p_group_id;
  delete from public.packets where group_id=p_group_id;
  delete from public.group_members where group_id=p_group_id;
  delete from public.exchange_groups where id=p_group_id;

  return jsonb_build_object('deleted',true,'groupId',p_group_id);
end;
$$;

create or replace function public.transfer_secret_santa_group_host(
  p_group_id uuid,p_new_host_id uuid
) returns void
language plpgsql
security definer
set search_path=''
as $$
declare
  caller uuid := auth.uid();
  current_host uuid;
begin
  if caller is null or not private.is_verified_user() then
    raise exception using errcode='42501',message='Verified sign-in required.';
  end if;
  select g.host_id into current_host
  from public.exchange_groups g where g.id=p_group_id for update;
  if not found then raise exception using errcode='P0002',message='This group no longer exists.'; end if;
  if current_host<>caller then raise exception using errcode='42501',message='Only the group host can transfer hosting.'; end if;
  if p_new_host_id is null or p_new_host_id=caller
     or not exists(select 1 from public.group_members m where m.group_id=p_group_id and m.user_id=p_new_host_id) then
    raise exception using errcode='22023',message='Choose another current group member as the new host.';
  end if;

  update public.exchange_groups set host_id=p_new_host_id where id=p_group_id;
  update public.group_members set role='member' where group_id=p_group_id and user_id=caller;
  update public.group_members set role='host' where group_id=p_group_id and user_id=p_new_host_id;
end;
$$;

-- Keep the Auth Admin deletion atomic with profile cleanup. A host may only
-- lose their account while hosting groups that have no other participants;
-- those empty circles are removed in the same transaction. Users participating
-- in a drawn exchange are blocked so assignments can never become invalid.
create or replace function private.guard_profile_account_deletion()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
  -- Serialize account deletion with joins, draws, group deletion and transfers.
  perform g.id
  from public.exchange_groups g
  join public.group_members m on m.group_id=g.id
  where m.user_id=old.id
  order by g.id
  for update of g;

  if exists(
    select 1
    from public.exchange_groups g
    join public.group_members m on m.group_id=g.id
    where g.host_id=old.id and m.user_id<>old.id
  ) then
    raise exception using errcode='55000',
      message='Transfer hosting or delete each group with other members before deleting your account.';
  end if;

  -- This also removes all group data for a host's empty group, without
  -- touching any member's account, profile, address, or other group.
  delete from public.exchange_groups g
  where g.host_id=old.id
    and not exists(
      select 1 from public.group_members m
      where m.group_id=g.id and m.user_id<>old.id
    );

  if exists(
    select 1 from public.assignments a
    where a.giver_id=old.id or a.recipient_id=old.id
  ) then
    raise exception using errcode='55000',
      message='Your account is part of a drawn exchange. Ask its host to delete that group before deleting your account.';
  end if;

  return old;
end;
$$;

drop trigger if exists guard_profile_account_deletion on public.profiles;
create trigger guard_profile_account_deletion
before delete on public.profiles
for each row execute function private.guard_profile_account_deletion();

revoke all on function private.guard_profile_account_deletion() from public,anon,authenticated,service_role;
revoke all on function public.delete_secret_santa_group(uuid) from public,anon;
revoke all on function public.transfer_secret_santa_group_host(uuid,uuid) from public,anon;
grant execute on function public.delete_secret_santa_group(uuid) to authenticated;
grant execute on function public.transfer_secret_santa_group_host(uuid,uuid) to authenticated;
