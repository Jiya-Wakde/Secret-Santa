-- Keep the visual envelope collection identical for every participant.
-- A tap prefers that envelope when still sealed, but transparently claims the
-- next sealed envelope if another participant claimed it first. Recipient
-- assignments are generated at draw start and are never changed here.
create or replace function public.open_secret_santa_packet(target_group uuid,target_packet uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  u uuid:=auth.uid(); g public.exchange_groups%rowtype;
  recipient uuid; used_packet uuid; selected_packet uuid; result jsonb;
begin
  if u is null or not private.is_verified_user() then
    raise exception using errcode='42501',message='Email verification required.';
  end if;
  select x.* into g from public.exchange_groups x where x.id=target_group for update;
  if not found or g.status<>'drawing' then
    raise exception using errcode='55000',message='The draw is not active.';
  end if;
  if not exists(select 1 from public.group_members m where m.group_id=target_group and m.user_id=u) then
    raise exception using errcode='42501',message='Group membership required.';
  end if;
  if not exists(select 1 from public.packets p where p.group_id=target_group and p.id=target_packet) then
    raise exception using errcode='P0002',message='Envelope not found.';
  end if;

  select a.recipient_id,a.packet_id into recipient,used_packet
    from public.assignments a where a.group_id=target_group and a.giver_id=u for update;
  if not found then raise exception using errcode='42501',message='No assignment is available.'; end if;
  if used_packet is not null then raise exception using errcode='55000',message='You have already opened an envelope.'; end if;

  -- Prefer the selected envelope; if it was just claimed, pick a still-sealed
  -- one. The group row lock serializes concurrent claims for this exchange.
  select p.id into selected_packet from public.packets p
  where p.group_id=target_group and p.status='sealed'
  order by (p.id=target_packet) desc,p.envelope_no
  limit 1 for update;
  if not found then raise exception using errcode='55000',message='No envelopes remain to open.'; end if;

  update public.assignments set packet_id=selected_packet
    where group_id=target_group and giver_id=u and packet_id is null;
  if not found then raise exception using errcode='55000',message='You have already opened an envelope.'; end if;
  update public.packets set status='opened',opened_at=now()
    where group_id=target_group and id=selected_packet and status='sealed';
  if not found then raise exception using errcode='55000',message='The envelope could not be opened.'; end if;

  if not exists(select 1 from public.packets p where p.group_id=target_group and p.status<>'opened') then
    update public.exchange_groups set status='complete',completed_at=now() where id=target_group;
  end if;
  select jsonb_build_object('recipientId',a.recipient_id,'recipientName',pr.display_name,
    'addressLine1',ad.address_line1,'addressLine2',ad.address_line2,'city',ad.city,'state',ad.state,
    'postalCode',ad.postal_code,'deliveryInstructions',ad.delivery_instructions,'groupName',gr.name,'deadline',gr.deadline)
  into result from public.assignments a
    join public.profiles pr on pr.id=a.recipient_id
    join public.private_addresses ad on ad.user_id=a.recipient_id
    join public.exchange_groups gr on gr.id=a.group_id
  where a.group_id=target_group and a.giver_id=u and a.packet_id=selected_packet;
  if result is null then raise exception using errcode='55000',message='Recipient details are unavailable.'; end if;
  return result;
end;
$$;

revoke all on function public.open_secret_santa_packet(uuid,uuid) from public,anon;
grant execute on function public.open_secret_santa_packet(uuid,uuid) to authenticated;
