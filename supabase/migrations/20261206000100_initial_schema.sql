-- My Santa PostgreSQL schema and secure transactional operations.
-- Validate against staging/local Supabase before applying to production.
create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;

create type public.exchange_status as enum ('open','drawing','complete','closed');
create type public.member_role as enum ('host','member');
create type public.packet_status as enum ('sealed','opened');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.private_addresses (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  address_line1 text not null check (char_length(address_line1) between 1 and 200),
  address_line2 text check (address_line2 is null or char_length(address_line2)<=200),
  city text not null check (char_length(city) between 1 and 100),
  state text not null check (char_length(state) between 1 and 100),
  postal_code text not null check (char_length(postal_code) between 1 and 32),
  delivery_instructions text check (delivery_instructions is null or char_length(delivery_instructions)<=1000),
  updated_at timestamptz not null default now()
);
create table public.exchange_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 100),
  description text check (description is null or char_length(description)<=1000),
  host_id uuid not null references public.profiles(id),
  invite_code text not null unique check (char_length(invite_code) between 6 and 32),
  status public.exchange_status not null default 'open',
  registration_open boolean not null default true,
  max_members smallint not null default 7 check (max_members between 2 and 40),
  deadline timestamptz,
  created_at timestamptz not null default now(),
  draw_started_at timestamptz,
  completed_at timestamptz
);
create table public.group_members (
  group_id uuid not null references public.exchange_groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role public.member_role not null default 'member',
  is_ready boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key(group_id,user_id)
);
alter table public.exchange_groups add constraint exchange_groups_host_member_fk
  foreign key(id,host_id) references public.group_members(group_id,user_id)
  deferrable initially deferred;

create table public.packets (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.exchange_groups(id) on delete cascade,
  envelope_no smallint not null check(envelope_no>0),
  status public.packet_status not null default 'sealed',
  opened_at timestamptz,
  created_at timestamptz not null default now(),
  unique(group_id,envelope_no), unique(group_id,id),
  check((status='sealed' and opened_at is null) or (status='opened' and opened_at is not null))
);
create table public.assignments (
  group_id uuid not null references public.exchange_groups(id) on delete cascade,
  giver_id uuid not null,
  recipient_id uuid not null,
  packet_id uuid,
  assigned_at timestamptz not null default now(),
  primary key(group_id,giver_id),
  unique(group_id,recipient_id), unique(group_id,packet_id),
  unique(group_id,giver_id,recipient_id),
  check(giver_id<>recipient_id),
  foreign key(group_id,giver_id) references public.group_members(group_id,user_id),
  foreign key(group_id,recipient_id) references public.group_members(group_id,user_id),
  foreign key(group_id,packet_id) references public.packets(group_id,id)
);
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null,
  recipient_id uuid not null,
  content text not null check(char_length(content) between 1 and 500),
  created_at timestamptz not null default now(),
  is_read boolean not null default false,
  read_at timestamptz,
  foreign key(group_id,recipient_id) references public.group_members(group_id,user_id) on delete cascade,
  unique(id,group_id,recipient_id),
  check((is_read and read_at is not null) or (not is_read and read_at is null))
);
create table public.private_message_audit (
  message_id uuid primary key,
  group_id uuid not null,
  sender_id uuid not null,
  recipient_id uuid not null,
  created_at timestamptz not null default now(),
  foreign key(message_id,group_id,recipient_id)
    references public.messages(id,group_id,recipient_id) on delete cascade,
  foreign key(group_id,sender_id,recipient_id)
    references public.assignments(group_id,giver_id,recipient_id),
  check(sender_id<>recipient_id)
);
create table public.notification_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique, p256dh text not null, auth_secret text not null,
  created_at timestamptz not null default now()
);

create index group_members_user_idx on public.group_members(user_id,group_id);
create index exchange_groups_host_status_idx on public.exchange_groups(host_id,status);
create index packets_group_status_idx on public.packets(group_id,status);
create index assignments_giver_idx on public.assignments(giver_id,group_id);
create index messages_recipient_created_idx on public.messages(recipient_id,created_at desc);
create index message_audit_sender_created_idx on public.private_message_audit(sender_id,created_at desc);
create index notification_subscriptions_user_idx on public.notification_subscriptions(user_id);

-- Profile and address creation commit or roll back with auth.users insertion.
-- The address payload is removed from user_metadata immediately after copying.
create or replace function private.handle_auth_user_created()
returns trigger language plpgsql security definer set search_path=''
as $$
declare m jsonb:=coalesce(new.raw_user_meta_data,'{}'::jsonb); n text;
begin
  n:=left(coalesce(nullif(btrim(m->>'display_name'),''),nullif(split_part(coalesce(new.email,''),'@',1),''),'Santa friend'),100);
  insert into public.profiles(id,display_name) values(new.id,n) on conflict(id) do nothing;
  insert into public.private_addresses(user_id,address_line1,address_line2,city,state,postal_code,delivery_instructions)
  values(new.id,nullif(btrim(m->>'address_line1'),''),nullif(btrim(m->>'address_line2'),''),nullif(btrim(m->>'city'),''),
    nullif(btrim(m->>'state'),''),nullif(btrim(m->>'postal_code'),''),nullif(btrim(m->>'delivery_instructions'),''))
  on conflict(user_id) do nothing;
  update auth.users set raw_user_meta_data=m-'address_line1'-'address_line2'-'city'-'state'-'postal_code'-'delivery_instructions'
  where id=new.id;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created_my_santa on auth.users;
create trigger on_auth_user_created_my_santa after insert on auth.users
  for each row execute function private.handle_auth_user_created();

create or replace function private.is_verified_user()
returns boolean language sql stable security definer set search_path=''
as $$ select auth.uid() is not null and exists(
  select 1 from auth.users u where u.id=auth.uid() and u.email_confirmed_at is not null
); $$;
create or replace function private.is_group_member(target_group uuid)
returns boolean language sql stable security definer set search_path=''
as $$ select private.is_verified_user() and exists(
  select 1 from public.group_members m where m.group_id=target_group and m.user_id=auth.uid()
); $$;
create or replace function private.shares_group_with(target_user uuid)
returns boolean language sql stable security definer set search_path=''
as $$ select private.is_verified_user() and exists(
  select 1 from public.group_members a join public.group_members b on b.group_id=a.group_id
  where a.user_id=auth.uid() and b.user_id=target_user
); $$;
create or replace function private.is_assigned_recipient(target_user uuid)
returns boolean language sql stable security definer set search_path=''
as $$ select private.is_verified_user() and exists(
  select 1 from public.assignments a where a.giver_id=auth.uid() and a.recipient_id=target_user and a.packet_id is not null
); $$;

-- Uniform random integer in [1, upper_bound], without modulo bias.
create or replace function private.secure_random_index(upper_bound integer)
returns integer language plpgsql volatile security definer set search_path=''
as $$
declare b bytea; x bigint; lim bigint;
begin
  if upper_bound<1 or upper_bound>2147483647 then raise exception using errcode='22023',message='Invalid random bound.'; end if;
  if upper_bound=1 then return 1; end if;
  lim:=(4294967296::bigint/upper_bound::bigint)*upper_bound::bigint;
  loop
    b:=extensions.gen_random_bytes(4);
    x:=get_byte(b,0)::bigint*16777216+get_byte(b,1)::bigint*65536+get_byte(b,2)::bigint*256+get_byte(b,3)::bigint;
    exit when x<lim;
  end loop;
  return (x%upper_bound)::integer+1;
end;
$$;

create or replace function public.update_my_santa_profile(
  p_display_name text,p_address_line1 text,p_address_line2 text,p_city text,
  p_state text,p_postal_code text,p_delivery_instructions text
) returns void language plpgsql security definer set search_path=''
as $$
begin
  if auth.uid() is null or not private.is_verified_user() then raise exception using errcode='42501',message='Email verification required.'; end if;
  if char_length(btrim(p_display_name)) not between 1 and 100 then raise exception using errcode='22023',message='Enter a name up to 100 characters.'; end if;
  update public.profiles set display_name=btrim(p_display_name),updated_at=now() where id=auth.uid();
  if not found then raise exception using errcode='P0002',message='Profile not found.'; end if;
  insert into public.private_addresses(user_id,address_line1,address_line2,city,state,postal_code,delivery_instructions,updated_at)
  values(auth.uid(),btrim(p_address_line1),nullif(btrim(p_address_line2),''),btrim(p_city),btrim(p_state),btrim(p_postal_code),nullif(btrim(p_delivery_instructions),''),now())
  on conflict(user_id) do update set address_line1=excluded.address_line1,address_line2=excluded.address_line2,
    city=excluded.city,state=excluded.state,postal_code=excluded.postal_code,
    delivery_instructions=excluded.delivery_instructions,updated_at=now();
end;
$$;

create or replace function public.create_secret_santa_group(
  p_name text,p_description text,p_max_members smallint,p_deadline timestamptz
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare u uuid:=auth.uid(); gid uuid; code text;
begin
  if u is null or not private.is_verified_user() then raise exception using errcode='42501',message='Email verification required.'; end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 100 or p_max_members not between 2 and 40
    or (p_description is not null and char_length(p_description)>1000) or (p_deadline is not null and p_deadline<=now())
    then raise exception using errcode='22023',message='Check the group name, guest limit, description and date.'; end if;
  if not exists(select 1 from public.private_addresses a where a.user_id=u) then raise exception using errcode='55000',message='Complete your delivery address first.'; end if;
  loop
    gid:=gen_random_uuid(); code:=upper(encode(extensions.gen_random_bytes(12),'hex'));
    begin
      insert into public.exchange_groups(id,name,description,host_id,invite_code,max_members,deadline)
      values(gid,btrim(p_name),nullif(btrim(p_description),''),u,code,p_max_members,p_deadline);
      exit;
    exception when unique_violation then null;
    end;
  end loop;
  insert into public.group_members(group_id,user_id,role) values(gid,u,'host');
  return jsonb_build_object('groupId',gid,'inviteCode',code);
end;
$$;

create or replace function public.preview_secret_santa_invite(p_invite_code text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare g public.exchange_groups%rowtype; c integer;
begin
  if p_invite_code is null or char_length(btrim(p_invite_code)) not between 6 and 32 then raise exception using errcode='22023',message='Enter a valid invitation code.'; end if;
  select x.* into g from public.exchange_groups x where x.invite_code=upper(btrim(p_invite_code));
  if not found then raise exception using errcode='P0002',message='Invitation code not found.'; end if;
  select count(*) into c from public.group_members m where m.group_id=g.id;
  return jsonb_build_object('groupId',g.id,'name',g.name,'description',g.description,'memberCount',c,
    'maxMembers',g.max_members,'status',g.status,'registrationOpen',g.registration_open);
end;
$$;

create or replace function public.join_secret_santa_group(p_invite_code text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare u uuid:=auth.uid(); g public.exchange_groups%rowtype; c integer;
begin
  if u is null or not private.is_verified_user() then raise exception using errcode='42501',message='Email verification required.'; end if;
  if not exists(select 1 from public.private_addresses a where a.user_id=u) then raise exception using errcode='55000',message='Complete your profile and address first.'; end if;
  select x.* into g from public.exchange_groups x where x.invite_code=upper(btrim(p_invite_code)) for update;
  if not found then raise exception using errcode='P0002',message='Invitation code not found.'; end if;
  if g.status<>'open' or not g.registration_open then raise exception using errcode='55000',message='Group registration is closed.'; end if;
  if exists(select 1 from public.group_members m where m.group_id=g.id and m.user_id=u) then raise exception using errcode='23505',message='You are already a member.'; end if;
  select count(*) into c from public.group_members m where m.group_id=g.id;
  if c>=g.max_members then raise exception using errcode='54000',message='This group is full.'; end if;
  insert into public.group_members(group_id,user_id,role) values(g.id,u,'member');
  return jsonb_build_object('groupId',g.id);
end;
$$;

create or replace function public.set_secret_santa_ready(p_group_id uuid,p_is_ready boolean)
returns boolean language plpgsql security definer set search_path=''
as $$
declare s public.exchange_status;
begin
  if auth.uid() is null or not private.is_verified_user() then raise exception using errcode='42501',message='Email verification required.'; end if;
  select g.status into s from public.exchange_groups g where g.id=p_group_id for update;
  if not found or s<>'open' then raise exception using errcode='55000',message='Group is no longer preparing.'; end if;
  if p_is_ready and not exists(select 1 from public.private_addresses a where a.user_id=auth.uid()) then raise exception using errcode='55000',message='Complete your address before marking ready.'; end if;
  update public.group_members set is_ready=p_is_ready where group_id=p_group_id and user_id=auth.uid();
  if not found then raise exception using errcode='42501',message='Group membership required.'; end if;
  return true;
end;
$$;

create or replace function public.close_secret_santa_registration(p_group_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
begin
  if auth.uid() is null or not private.is_verified_user() then raise exception using errcode='42501',message='Email verification required.'; end if;
  update public.exchange_groups set registration_open=false where id=p_group_id and host_id=auth.uid() and status='open';
  if not found then raise exception using errcode='42501',message='Only the host can close registration.'; end if;
end;
$$;

create or replace function public.update_secret_santa_group(
  p_group_id uuid,p_name text,p_description text,p_max_members smallint,p_deadline timestamptz
) returns void language plpgsql security definer set search_path=''
as $$
declare g public.exchange_groups%rowtype; member_total integer;
begin
  if auth.uid() is null or not private.is_verified_user() then raise exception using errcode='42501',message='Email verification required.'; end if;
  select x.* into g from public.exchange_groups x where x.id=p_group_id for update;
  if not found or g.host_id<>auth.uid() or g.status<>'open' then raise exception using errcode='42501',message='Only the host can edit a group before the draw.'; end if;
  select count(*) into member_total from public.group_members m where m.group_id=p_group_id;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 100 or p_max_members<member_total or p_max_members>40
    or (p_description is not null and char_length(p_description)>1000) or (p_deadline is not null and p_deadline<=now())
    then raise exception using errcode='22023',message='Check the group details and participant limit.'; end if;
  update public.exchange_groups set name=btrim(p_name),description=nullif(btrim(p_description),''),
    max_members=p_max_members,deadline=p_deadline where id=p_group_id;
end;
$$;

create or replace function public.remove_secret_santa_member(p_group_id uuid,p_member_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare g public.exchange_groups%rowtype;
begin
  if auth.uid() is null or not private.is_verified_user() then raise exception using errcode='42501',message='Email verification required.'; end if;
  select x.* into g from public.exchange_groups x where x.id=p_group_id for update;
  if not found or g.host_id<>auth.uid() or g.status<>'open' then raise exception using errcode='42501',message='Only the host can manage members before the draw.'; end if;
  if p_member_id=g.host_id then raise exception using errcode='22023',message='The host cannot remove themselves from the exchange.'; end if;
  delete from public.group_members where group_id=p_group_id and user_id=p_member_id;
  if not found then raise exception using errcode='P0002',message='Group member not found.'; end if;
end;
$$;

-- Matching and packet creation are all-or-nothing in the caller's transaction.
create or replace function private.start_draw_core(target_group uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare
  u uuid:=auth.uid(); g public.exchange_groups%rowtype;
  participants uuid[]; recipients uuid[]; n integer; i integer; j integer; swap_id uuid;
begin
  if u is null or not private.is_verified_user() then raise exception using errcode='42501',message='Email verification required.'; end if;
  select x.* into g from public.exchange_groups x where x.id=target_group for update;
  if not found then raise exception using errcode='P0002',message='Group not found.'; end if;
  if g.host_id<>u then raise exception using errcode='42501',message='Only the host can start the draw.'; end if;
  if g.status<>'open' then raise exception using errcode='55000',message='The draw has already started.'; end if;
  -- Join/leave operations must lock this same group row before changing roster.
  perform m.user_id from public.group_members m where m.group_id=target_group order by m.user_id for update;
  select array_agg(m.user_id order by m.user_id) into participants from public.group_members m where m.group_id=target_group;
  n:=coalesce(array_length(participants,1),0);
  if n<2 or n>g.max_members then raise exception using errcode='23514',message='Invalid participant count.'; end if;
  if not exists(select 1 from public.group_members m where m.group_id=target_group and m.user_id=u and m.role='host') then raise exception using errcode='42501',message='Host membership is missing.'; end if;
  if exists(select 1 from public.group_members m where m.group_id=target_group and not m.is_ready) then raise exception using errcode='55000',message='Everyone must be ready before the draw.'; end if;
  if exists(select 1 from public.group_members m left join auth.users a on a.id=m.user_id where m.group_id=target_group and (a.id is null or a.email_confirmed_at is null)) then raise exception using errcode='42501',message='Every participant must verify their email.'; end if;
  if exists(select 1 from public.group_members m left join public.private_addresses a on a.user_id=m.user_id where m.group_id=target_group and a.user_id is null) then raise exception using errcode='55000',message='Every participant needs a complete address.'; end if;
  if exists(select 1 from public.assignments a where a.group_id=target_group) or exists(select 1 from public.packets p where p.group_id=target_group) then raise exception using errcode='55000',message='Draw records already exist.'; end if;

  -- Fisher-Yates permutations are uniform; rejecting fixed points gives a
  -- uniform derangement. At least two members were required above.
  loop
    recipients:=participants;
    for i in reverse n..2 loop
      j:=private.secure_random_index(i);
      swap_id:=recipients[i]; recipients[i]:=recipients[j]; recipients[j]:=swap_id;
    end loop;
    exit when not exists(
      select 1 from generate_subscripts(participants,1) pos(i)
      where participants[pos.i]=recipients[pos.i]
    );
  end loop;
  for i in 1..n loop
    insert into public.assignments(group_id,giver_id,recipient_id) values(target_group,participants[i],recipients[i]);
    insert into public.packets(group_id,envelope_no) values(target_group,i);
  end loop;
  update public.exchange_groups set status='drawing',draw_started_at=now() where id=target_group;
end;
$$;

create or replace function public.start_secret_santa_draw(target_group uuid)
returns void language plpgsql security definer set search_path=''
as $$
begin
  perform private.start_draw_core(target_group);
end;
$$;

create or replace function public.open_secret_santa_packet(target_group uuid,target_packet uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  u uuid:=auth.uid(); g public.exchange_groups%rowtype;
  p_status public.packet_status; recipient uuid; used_packet uuid; result jsonb;
begin
  if u is null or not private.is_verified_user() then raise exception using errcode='42501',message='Email verification required.'; end if;
  select x.* into g from public.exchange_groups x where x.id=target_group for update;
  if not found or g.status<>'drawing' then raise exception using errcode='55000',message='The draw is not active.'; end if;
  if not exists(select 1 from public.group_members m where m.group_id=target_group and m.user_id=u) then raise exception using errcode='42501',message='Group membership required.'; end if;
  select p.status into p_status from public.packets p where p.group_id=target_group and p.id=target_packet for update;
  if not found then raise exception using errcode='P0002',message='Envelope not found.'; end if;
  if p_status<>'sealed' then raise exception using errcode='55000',message='This envelope has already been opened.'; end if;
  select a.recipient_id,a.packet_id into recipient,used_packet from public.assignments a where a.group_id=target_group and a.giver_id=u for update;
  if not found then raise exception using errcode='42501',message='No assignment is available.'; end if;
  if used_packet is not null then raise exception using errcode='55000',message='You have already opened an envelope.'; end if;
  update public.assignments set packet_id=target_packet where group_id=target_group and giver_id=u;
  update public.packets set status='opened',opened_at=now() where group_id=target_group and id=target_packet;
  if not exists(select 1 from public.packets p where p.group_id=target_group and p.status<>'opened') then
    update public.exchange_groups set status='complete',completed_at=now() where id=target_group;
  end if;
  select jsonb_build_object('recipientId',a.recipient_id,'recipientName',pr.display_name,
    'addressLine1',ad.address_line1,'addressLine2',ad.address_line2,'city',ad.city,'state',ad.state,
    'postalCode',ad.postal_code,'deliveryInstructions',ad.delivery_instructions,'groupName',gr.name,'deadline',gr.deadline)
  into result from public.assignments a join public.profiles pr on pr.id=a.recipient_id
    join public.private_addresses ad on ad.user_id=a.recipient_id join public.exchange_groups gr on gr.id=a.group_id
  where a.group_id=target_group and a.giver_id=u;
  if result is null then raise exception using errcode='55000',message='Recipient details are unavailable.'; end if;
  return result;
end;
$$;

-- After 24 hours, atomically assign each unopened participant their already
-- reserved recipient and close the corresponding envelopes and draw. The
-- matching itself was committed at draw start, so expiry never rematches.
create or replace function private.finalize_expired_draws()
returns integer language plpgsql security definer set search_path=''
as $$
declare g record; affected integer; finalized integer:=0; remaining_givers integer; remaining_packets integer;
begin
  for g in
    select x.id from public.exchange_groups x
    where x.status='drawing' and x.draw_started_at<=now()-interval '24 hours'
    order by x.id for update skip locked
  loop
    select count(*) into remaining_givers from public.assignments a
      where a.group_id=g.id and a.packet_id is null;
    select count(*) into remaining_packets from public.packets p
      where p.group_id=g.id and p.status='sealed';
    if remaining_givers<>remaining_packets then
      raise exception using errcode='23514',message='Draw packet state is inconsistent.';
    end if;
    with givers as (
      select a.giver_id,row_number() over(order by a.giver_id) as rn
      from public.assignments a where a.group_id=g.id and a.packet_id is null
    ), envelopes as (
      select p.id,row_number() over(order by p.envelope_no) as rn
      from public.packets p where p.group_id=g.id and p.status='sealed'
    )
    update public.assignments a set packet_id=e.id
    from givers v join envelopes e using(rn)
    where a.group_id=g.id and a.giver_id=v.giver_id;
    update public.packets p set status='opened',opened_at=now()
    where p.group_id=g.id and p.status='sealed';
    update public.exchange_groups x set status='complete',completed_at=now()
    where x.id=g.id and x.status='drawing';
    get diagnostics affected=row_count;
    finalized:=finalized+affected;
  end loop;
  return finalized;
end;
$$;

-- Supabase's pg_cron extension invokes the expiry sweep once per minute.
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;
select cron.unschedule(jobid) from cron.job where jobname='my-santa-expire-draws';
select cron.schedule('my-santa-expire-draws','* * * * *','select private.finalize_expired_draws();');

create or replace function public.get_my_secret_santa_assignment(p_group_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare result jsonb;
begin
  if auth.uid() is null or not private.is_verified_user() then raise exception using errcode='42501',message='Email verification required.'; end if;
  select jsonb_build_object('recipientId',a.recipient_id,'recipientName',pr.display_name,
    'addressLine1',ad.address_line1,'addressLine2',ad.address_line2,'city',ad.city,'state',ad.state,
    'postalCode',ad.postal_code,'deliveryInstructions',ad.delivery_instructions,'groupName',g.name,'deadline',g.deadline)
  into result from public.assignments a join public.profiles pr on pr.id=a.recipient_id
    join public.private_addresses ad on ad.user_id=a.recipient_id join public.exchange_groups g on g.id=a.group_id
  where a.group_id=p_group_id and a.giver_id=auth.uid() and a.packet_id is not null;
  if result is null then raise exception using errcode='P0002',message='Open your envelope first.'; end if;
  return result;
end;
$$;

create or replace function public.send_anonymous_letter(p_group_id uuid,p_content text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare u uuid:=auth.uid(); r uuid; mid uuid:=gen_random_uuid();
begin
  if u is null or not private.is_verified_user() then raise exception using errcode='42501',message='Email verification required.'; end if;
  if p_content is null or char_length(btrim(p_content)) not between 1 and 500 then raise exception using errcode='22023',message='Letters must contain 1 to 500 characters.'; end if;
  select a.recipient_id into r from public.assignments a where a.group_id=p_group_id and a.giver_id=u and a.packet_id is not null;
  if not found then raise exception using errcode='55000',message='Open your envelope before writing.'; end if;
  insert into public.messages(id,group_id,recipient_id,content) values(mid,p_group_id,r,btrim(p_content));
  insert into public.private_message_audit(message_id,group_id,sender_id,recipient_id) values(mid,p_group_id,u,r);
  return mid;
end;
$$;

create or replace function public.mark_secret_santa_letter_read(p_message_id uuid)
returns boolean language plpgsql security definer set search_path=''
as $$
begin
  if auth.uid() is null or not private.is_verified_user() then raise exception using errcode='42501',message='Email verification required.'; end if;
  update public.messages set is_read=true,read_at=coalesce(read_at,now()) where id=p_message_id and recipient_id=auth.uid();
  if not found then raise exception using errcode='P0002',message='Letter not found.'; end if;
  return true;
end;
$$;

-- The sender can authorize push delivery for their own message ID, but this
-- RPC returns no message content and no sender identity to the recipient.
create or replace function public.get_my_sent_letter_recipient(p_message_id uuid)
returns uuid language plpgsql security definer set search_path=''
as $$
declare recipient uuid;
begin
  if auth.uid() is null or not private.is_verified_user() then
    raise exception using errcode='42501',message='Email verification required.';
  end if;
  select a.recipient_id into recipient from public.private_message_audit a
  where a.message_id=p_message_id and a.sender_id=auth.uid();
  if not found then raise exception using errcode='42501',message='Letter not found.'; end if;
  return recipient;
end;
$$;

-- Internal helpers stay in private, which is excluded from the Data API schema list.
revoke all on schema private from public,anon,authenticated;
grant usage on schema private to authenticated;
revoke all on function private.handle_auth_user_created() from public,anon,authenticated;
revoke all on function private.is_verified_user() from public,anon;
revoke all on function private.is_group_member(uuid) from public,anon;
revoke all on function private.shares_group_with(uuid) from public,anon;
revoke all on function private.is_assigned_recipient(uuid) from public,anon;
revoke all on function private.secure_random_index(integer) from public,anon,authenticated;
revoke all on function private.start_draw_core(uuid) from public,anon,authenticated;
revoke all on function private.finalize_expired_draws() from public,anon,authenticated,service_role;
grant execute on function private.is_verified_user() to authenticated;
grant execute on function private.is_group_member(uuid) to authenticated;
grant execute on function private.shares_group_with(uuid) to authenticated;
grant execute on function private.is_assigned_recipient(uuid) to authenticated;

revoke all on function public.update_my_santa_profile(text,text,text,text,text,text,text) from public,anon;
revoke all on function public.create_secret_santa_group(text,text,smallint,timestamptz) from public,anon;
revoke all on function public.preview_secret_santa_invite(text) from public,anon;
revoke all on function public.join_secret_santa_group(text) from public,anon;
revoke all on function public.set_secret_santa_ready(uuid,boolean) from public,anon;
revoke all on function public.close_secret_santa_registration(uuid) from public,anon;
revoke all on function public.update_secret_santa_group(uuid,text,text,smallint,timestamptz) from public,anon;
revoke all on function public.remove_secret_santa_member(uuid,uuid) from public,anon;
revoke all on function public.start_secret_santa_draw(uuid) from public,anon;
revoke all on function public.open_secret_santa_packet(uuid,uuid) from public,anon;
revoke all on function public.get_my_secret_santa_assignment(uuid) from public,anon;
revoke all on function public.send_anonymous_letter(uuid,text) from public,anon;
revoke all on function public.mark_secret_santa_letter_read(uuid) from public,anon;
revoke all on function public.get_my_sent_letter_recipient(uuid) from public,anon;
grant execute on function public.update_my_santa_profile(text,text,text,text,text,text,text) to authenticated;
grant execute on function public.create_secret_santa_group(text,text,smallint,timestamptz) to authenticated;
grant execute on function public.preview_secret_santa_invite(text) to authenticated;
grant execute on function public.join_secret_santa_group(text) to authenticated;
grant execute on function public.set_secret_santa_ready(uuid,boolean) to authenticated;
grant execute on function public.close_secret_santa_registration(uuid) to authenticated;
grant execute on function public.update_secret_santa_group(uuid,text,text,smallint,timestamptz) to authenticated;
grant execute on function public.remove_secret_santa_member(uuid,uuid) to authenticated;
grant execute on function public.start_secret_santa_draw(uuid) to authenticated;
grant execute on function public.open_secret_santa_packet(uuid,uuid) to authenticated;
grant execute on function public.get_my_secret_santa_assignment(uuid) to authenticated;
grant execute on function public.send_anonymous_letter(uuid,text) to authenticated;
grant execute on function public.mark_secret_santa_letter_read(uuid) to authenticated;
grant execute on function public.get_my_sent_letter_recipient(uuid) to authenticated;

alter table public.profiles enable row level security;
alter table public.private_addresses enable row level security;
alter table public.exchange_groups enable row level security;
alter table public.group_members enable row level security;
alter table public.packets enable row level security;
alter table public.assignments enable row level security;
alter table public.messages enable row level security;
alter table public.private_message_audit enable row level security;
alter table public.notification_subscriptions enable row level security;

create policy profiles_read_self_or_group on public.profiles for select to authenticated
using(private.is_verified_user() and (id=auth.uid() or private.shares_group_with(id)));
create policy profiles_update_self on public.profiles for update to authenticated
using(private.is_verified_user() and id=auth.uid()) with check(private.is_verified_user() and id=auth.uid());
create policy private_addresses_read_self_or_assigned on public.private_addresses for select to authenticated
using(private.is_verified_user() and (user_id=auth.uid() or private.is_assigned_recipient(user_id)));
create policy exchange_groups_read_members on public.exchange_groups for select to authenticated
using(private.is_group_member(id));
create policy group_members_read_members on public.group_members for select to authenticated
using(private.is_group_member(group_id));
create policy packets_read_members on public.packets for select to authenticated
using(private.is_group_member(group_id));
create policy assignments_read_own_after_open on public.assignments for select to authenticated
using(private.is_verified_user() and giver_id=auth.uid() and packet_id is not null);
create policy messages_read_recipient on public.messages for select to authenticated
using(private.is_verified_user() and recipient_id=auth.uid());

revoke all on table public.profiles,public.private_addresses,public.exchange_groups,
  public.group_members,public.packets,public.assignments,public.messages,
  public.private_message_audit,public.notification_subscriptions from public,anon,authenticated;
grant select on public.profiles,public.exchange_groups,public.group_members,
  public.packets,public.assignments,public.messages to authenticated;
grant update(display_name,updated_at) on public.profiles to authenticated;
grant select on public.private_addresses to authenticated;
grant all on public.notification_subscriptions to service_role;

-- Realtime delivers only recipient-facing message rows; they contain no sender field.
do $$
begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') and not exists(
    select 1 from pg_publication_tables where pubname='supabase_realtime'
      and schemaname='public' and tablename='messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end;
$$;

