create table public.second_opinion_requests (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  patient_id uuid not null references public.patients(id),
  requested_by uuid not null references public.profiles(id),
  subject text not null check (char_length(subject) between 3 and 120),
  question text not null check (char_length(question) between 1 and 2000),
  urgency text not null default 'routine'
    check (urgency in ('routine', 'priority', 'urgent')),
  target_role public.user_role
    check (
      target_role is null
      or target_role in (
        'physician'::public.user_role,
        'radiologist'::public.user_role,
        'nuclear_med_physicist'::public.user_role
      )
    ),
  status text not null default 'open'
    check (status in ('open', 'claimed', 'answered', 'closed', 'cancelled')),
  assigned_to uuid references public.profiles(id),
  claimed_at timestamptz,
  answered_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, institution_id)
);

create table public.second_opinion_items (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null,
  institution_id uuid not null references public.institutions(id),
  ref_type text not null
    check (ref_type in ('toxicity_alert', 'lab_trend', 'treatment_cycle', 'discharge_checklist')),
  ref_id uuid not null,
  created_at timestamptz not null default now(),
  unique (request_id, ref_type, ref_id),
  foreign key (request_id, institution_id)
    references public.second_opinion_requests(id, institution_id) on delete cascade
);

create table public.second_opinion_messages (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null,
  institution_id uuid not null references public.institutions(id),
  author_id uuid not null references public.profiles(id),
  kind text not null check (kind in ('opinion', 'followup')),
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now(),
  foreign key (request_id, institution_id)
    references public.second_opinion_requests(id, institution_id) on delete cascade
);

create index idx_second_opinion_requests_institution_status_created
  on public.second_opinion_requests(institution_id, status, created_at);
create index idx_second_opinion_requests_requested_by
  on public.second_opinion_requests(requested_by);
create index idx_second_opinion_requests_assigned_to
  on public.second_opinion_requests(assigned_to);
create index idx_second_opinion_items_request_id
  on public.second_opinion_items(request_id);
create index idx_second_opinion_messages_request_id
  on public.second_opinion_messages(request_id);

alter table public.second_opinion_requests enable row level security;
alter table public.second_opinion_items enable row level security;
alter table public.second_opinion_messages enable row level security;

create or replace function public.second_opinion_can_view(target_request_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.second_opinion_requests as second_opinion_requests
    join public.profiles as profiles
      on profiles.id = auth.uid()
    where second_opinion_requests.id = target_request_id
      and second_opinion_requests.institution_id = public.current_institution_id()
      and profiles.institution_id = public.current_institution_id()
      and profiles.credential_verified = true
      and (
        second_opinion_requests.requested_by = auth.uid()
        or second_opinion_requests.assigned_to = auth.uid()
        or profiles.role = 'admin'::public.user_role
        or (
          second_opinion_requests.status = 'open'
          and profiles.role in (
            'physician'::public.user_role,
            'radiologist'::public.user_role,
            'nuclear_med_physicist'::public.user_role
          )
          and (
            second_opinion_requests.target_role is null
            or second_opinion_requests.target_role = profiles.role
          )
        )
      )
  );
$$;

create or replace function public.second_opinion_create(
  p_patient_id uuid,
  p_subject text,
  p_question text,
  p_urgency text,
  p_target_role public.user_role,
  p_items jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role public.user_role;
  v_institution_id uuid;
  v_request_id uuid;
  v_items jsonb := coalesce(p_items, '[]'::jsonb);
  v_item jsonb;
  v_ref_type text;
  v_ref_id_text text;
  v_ref_id uuid;
  v_urgency text := coalesce(p_urgency, 'routine');
begin
  select profiles.role, profiles.institution_id
    into v_role, v_institution_id
  from public.profiles as profiles
  where profiles.id = auth.uid()
    and profiles.institution_id = public.current_institution_id()
    and profiles.credential_verified = true;

  if not found then
    raise exception 'A verified account in your institution is required.';
  end if;

  if v_role not in (
    'physician'::public.user_role,
    'radiologist'::public.user_role,
    'nuclear_med_physicist'::public.user_role
  ) then
    raise exception 'Only clinical roles can request a second opinion.';
  end if;

  if p_subject is null or char_length(p_subject) not between 3 and 120 then
    raise exception 'Subject must be between 3 and 120 characters.';
  end if;

  if p_question is null or char_length(p_question) not between 1 and 2000 then
    raise exception 'Question must be between 1 and 2000 characters.';
  end if;

  if v_urgency not in ('routine', 'priority', 'urgent') then
    raise exception 'Urgency must be routine, priority, or urgent.';
  end if;

  if p_target_role is not null and p_target_role not in (
    'physician'::public.user_role,
    'radiologist'::public.user_role,
    'nuclear_med_physicist'::public.user_role
  ) then
    raise exception 'Target role must be a clinical role.';
  end if;

  if jsonb_typeof(v_items) <> 'array' then
    raise exception 'Items must be an array.';
  end if;

  if jsonb_array_length(v_items) > 6 then
    raise exception 'A request can include at most 6 items.';
  end if;

  if not exists (
    select 1
    from public.patients as patients
    where patients.id = p_patient_id
      and patients.institution_id = v_institution_id
  ) then
    raise exception 'Patient not found in your institution.';
  end if;

  insert into public.second_opinion_requests (
    institution_id,
    patient_id,
    requested_by,
    subject,
    question,
    urgency,
    target_role,
    status
  ) values (
    v_institution_id,
    p_patient_id,
    auth.uid(),
    p_subject,
    p_question,
    v_urgency,
    p_target_role,
    'open'
  )
  returning second_opinion_requests.id into v_request_id;

  for v_item in
    select items.value
    from jsonb_array_elements(v_items) as items(value)
  loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Each item must include a reference type and record id.';
    end if;

    v_ref_type := v_item ->> 'ref_type';
    v_ref_id_text := v_item ->> 'ref_id';

    if v_ref_type is null or v_ref_type not in (
      'toxicity_alert',
      'lab_trend',
      'treatment_cycle',
      'discharge_checklist'
    ) then
      raise exception 'Item reference type is not supported.';
    end if;

    if v_ref_id_text is null then
      raise exception 'Each item must include a valid record id.';
    end if;

    begin
      v_ref_id := v_ref_id_text::uuid;
    exception
      when invalid_text_representation then
        raise exception 'Each item must include a valid record id.';
    end;

    if v_ref_type = 'toxicity_alert' and not exists (
      select 1
      from public.toxicity_alerts as toxicity_alerts
      where toxicity_alerts.id = v_ref_id
        and toxicity_alerts.patient_id = p_patient_id
        and toxicity_alerts.institution_id = v_institution_id
    ) then
      raise exception 'Toxicity alert does not belong to this patient and institution.';
    elsif v_ref_type = 'lab_trend' and (
      v_ref_id is distinct from p_patient_id
      or not exists (
        select 1
        from public.metabolic_logs as metabolic_logs
        where metabolic_logs.patient_id = p_patient_id
          and metabolic_logs.institution_id = v_institution_id
      )
    ) then
      raise exception 'Lab trend does not belong to this patient and institution.';
    elsif v_ref_type = 'treatment_cycle' and not exists (
      select 1
      from public.treatment_logs as treatment_logs
      where treatment_logs.id = v_ref_id
        and treatment_logs.patient_id = p_patient_id
        and treatment_logs.institution_id = v_institution_id
        and treatment_logs.cycle_number is not null
    ) then
      raise exception 'Treatment cycle does not belong to this patient and institution.';
    elsif v_ref_type = 'discharge_checklist' and not exists (
      select 1
      from public.discharge_checklists as discharge_checklists
      where discharge_checklists.id = v_ref_id
        and discharge_checklists.patient_id = p_patient_id
        and discharge_checklists.institution_id = v_institution_id
    ) then
      raise exception 'Discharge checklist does not belong to this patient and institution.';
    end if;

    if exists (
      select 1
      from public.second_opinion_items as second_opinion_items
      where second_opinion_items.request_id = v_request_id
        and second_opinion_items.ref_type = v_ref_type
        and second_opinion_items.ref_id = v_ref_id
    ) then
      raise exception 'The same item cannot be added more than once.';
    end if;

    insert into public.second_opinion_items (
      request_id,
      institution_id,
      ref_type,
      ref_id
    ) values (
      v_request_id,
      v_institution_id,
      v_ref_type,
      v_ref_id
    );
  end loop;

  return v_request_id;
end;
$$;

create or replace function public.second_opinion_claim(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role public.user_role;
  v_institution_id uuid;
  v_request public.second_opinion_requests%rowtype;
begin
  select profiles.role, profiles.institution_id
    into v_role, v_institution_id
  from public.profiles as profiles
  where profiles.id = auth.uid()
    and profiles.institution_id = public.current_institution_id()
    and profiles.credential_verified = true;

  if not found then
    raise exception 'A verified account in your institution is required.';
  end if;

  if v_role not in (
    'physician'::public.user_role,
    'radiologist'::public.user_role,
    'nuclear_med_physicist'::public.user_role
  ) then
    raise exception 'Only clinical roles can claim a second opinion.';
  end if;

  select second_opinion_requests.*
    into v_request
  from public.second_opinion_requests as second_opinion_requests
  where second_opinion_requests.id = p_request_id
    and second_opinion_requests.institution_id = v_institution_id
  for update;

  if not found then
    raise exception 'Request not found in your institution.';
  end if;

  if v_request.status <> 'open' then
    raise exception 'Already claimed.';
  end if;

  if v_request.requested_by = auth.uid() then
    raise exception 'You cannot claim your own request.';
  end if;

  if v_request.target_role is not null and v_request.target_role <> v_role then
    raise exception 'This request is assigned to a different clinical role.';
  end if;

  update public.second_opinion_requests
  set assigned_to = auth.uid(),
      status = 'claimed',
      claimed_at = now(),
      updated_at = now()
  where second_opinion_requests.id = p_request_id;
end;
$$;

create or replace function public.second_opinion_release(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role public.user_role;
  v_institution_id uuid;
  v_request public.second_opinion_requests%rowtype;
begin
  select profiles.role, profiles.institution_id
    into v_role, v_institution_id
  from public.profiles as profiles
  where profiles.id = auth.uid()
    and profiles.institution_id = public.current_institution_id()
    and profiles.credential_verified = true;

  if not found then
    raise exception 'A verified account in your institution is required.';
  end if;

  if v_role not in (
    'physician'::public.user_role,
    'radiologist'::public.user_role,
    'nuclear_med_physicist'::public.user_role
  ) then
    raise exception 'Only clinical roles can release a second opinion.';
  end if;

  select second_opinion_requests.*
    into v_request
  from public.second_opinion_requests as second_opinion_requests
  where second_opinion_requests.id = p_request_id
    and second_opinion_requests.institution_id = v_institution_id
  for update;

  if not found then
    raise exception 'Request not found in your institution.';
  end if;

  if v_request.assigned_to is distinct from auth.uid() then
    raise exception 'Only the assignee can release this request.';
  end if;

  if v_request.status <> 'claimed' then
    raise exception 'Only claimed requests can be released.';
  end if;

  update public.second_opinion_requests
  set assigned_to = null,
      status = 'open',
      claimed_at = null,
      updated_at = now()
  where second_opinion_requests.id = p_request_id;
end;
$$;

create or replace function public.second_opinion_post(
  p_request_id uuid,
  p_kind text,
  p_body text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role public.user_role;
  v_institution_id uuid;
  v_request public.second_opinion_requests%rowtype;
  v_message_id uuid;
begin
  select profiles.role, profiles.institution_id
    into v_role, v_institution_id
  from public.profiles as profiles
  where profiles.id = auth.uid()
    and profiles.institution_id = public.current_institution_id()
    and profiles.credential_verified = true;

  if not found then
    raise exception 'A verified account in your institution is required.';
  end if;

  if v_role not in (
    'physician'::public.user_role,
    'radiologist'::public.user_role,
    'nuclear_med_physicist'::public.user_role
  ) then
    raise exception 'Only clinical roles can respond to a second opinion.';
  end if;

  if p_kind is null or p_kind not in ('opinion', 'followup') then
    raise exception 'Message kind must be opinion or followup.';
  end if;

  if p_body is null or char_length(p_body) not between 1 and 4000 then
    raise exception 'Message must be between 1 and 4000 characters.';
  end if;

  select second_opinion_requests.*
    into v_request
  from public.second_opinion_requests as second_opinion_requests
  where second_opinion_requests.id = p_request_id
    and second_opinion_requests.institution_id = v_institution_id
  for update;

  if not found then
    raise exception 'Request not found in your institution.';
  end if;

  if v_request.status not in ('claimed', 'answered') then
    raise exception 'Messages can only be posted to claimed or answered requests.';
  end if;

  if p_kind = 'opinion' and v_request.assigned_to is distinct from auth.uid() then
    raise exception 'Only the assignee can post an opinion.';
  end if;

  if p_kind = 'followup'
    and v_request.requested_by <> auth.uid()
    and v_request.assigned_to is distinct from auth.uid()
  then
    raise exception 'Only the requester or assignee can post a follow-up.';
  end if;

  insert into public.second_opinion_messages (
    request_id,
    institution_id,
    author_id,
    kind,
    body
  ) values (
    v_request.id,
    v_institution_id,
    auth.uid(),
    p_kind,
    p_body
  )
  returning second_opinion_messages.id into v_message_id;

  if p_kind = 'opinion' and v_request.status = 'claimed' then
    update public.second_opinion_requests
    set status = 'answered',
        answered_at = now(),
        updated_at = now()
    where second_opinion_requests.id = p_request_id;
  else
    update public.second_opinion_requests
    set updated_at = now()
    where second_opinion_requests.id = p_request_id;
  end if;

  return v_message_id;
end;
$$;

create or replace function public.second_opinion_close(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role public.user_role;
  v_institution_id uuid;
  v_request public.second_opinion_requests%rowtype;
begin
  select profiles.role, profiles.institution_id
    into v_role, v_institution_id
  from public.profiles as profiles
  where profiles.id = auth.uid()
    and profiles.institution_id = public.current_institution_id()
    and profiles.credential_verified = true;

  if not found then
    raise exception 'A verified account in your institution is required.';
  end if;

  if v_role not in (
    'physician'::public.user_role,
    'radiologist'::public.user_role,
    'nuclear_med_physicist'::public.user_role
  ) then
    raise exception 'Only clinical roles can close a second opinion.';
  end if;

  select second_opinion_requests.*
    into v_request
  from public.second_opinion_requests as second_opinion_requests
  where second_opinion_requests.id = p_request_id
    and second_opinion_requests.institution_id = v_institution_id
  for update;

  if not found then
    raise exception 'Request not found in your institution.';
  end if;

  if v_request.requested_by <> auth.uid() then
    raise exception 'Only the requester can close this request.';
  end if;

  if v_request.status <> 'answered' then
    raise exception 'Only answered requests can be closed.';
  end if;

  update public.second_opinion_requests
  set status = 'closed',
      closed_at = now(),
      updated_at = now()
  where second_opinion_requests.id = p_request_id;
end;
$$;

create or replace function public.second_opinion_cancel(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role public.user_role;
  v_institution_id uuid;
  v_request public.second_opinion_requests%rowtype;
begin
  select profiles.role, profiles.institution_id
    into v_role, v_institution_id
  from public.profiles as profiles
  where profiles.id = auth.uid()
    and profiles.institution_id = public.current_institution_id()
    and profiles.credential_verified = true;

  if not found then
    raise exception 'A verified account in your institution is required.';
  end if;

  if v_role not in (
    'physician'::public.user_role,
    'radiologist'::public.user_role,
    'nuclear_med_physicist'::public.user_role
  ) then
    raise exception 'Only clinical roles can cancel a second opinion.';
  end if;

  select second_opinion_requests.*
    into v_request
  from public.second_opinion_requests as second_opinion_requests
  where second_opinion_requests.id = p_request_id
    and second_opinion_requests.institution_id = v_institution_id
  for update;

  if not found then
    raise exception 'Request not found in your institution.';
  end if;

  if v_request.requested_by <> auth.uid() then
    raise exception 'Only the requester can cancel this request.';
  end if;

  if v_request.status not in ('open', 'claimed') then
    raise exception 'Only open or claimed requests can be cancelled.';
  end if;

  update public.second_opinion_requests
  set status = 'cancelled',
      updated_at = now()
  where second_opinion_requests.id = p_request_id;
end;
$$;

create policy second_opinion_requests_select on public.second_opinion_requests
  for select to authenticated
  using (public.second_opinion_can_view(second_opinion_requests.id));

create policy second_opinion_items_select on public.second_opinion_items
  for select to authenticated
  using (public.second_opinion_can_view(second_opinion_items.request_id));

create policy second_opinion_messages_select on public.second_opinion_messages
  for select to authenticated
  using (public.second_opinion_can_view(second_opinion_messages.request_id));

revoke all on public.second_opinion_requests,
  public.second_opinion_items,
  public.second_opinion_messages
  from public, anon, authenticated;

grant select on public.second_opinion_requests,
  public.second_opinion_items,
  public.second_opinion_messages
  to authenticated;

revoke all on function public.second_opinion_can_view(uuid)
  from public, anon, authenticated;
revoke all on function public.second_opinion_create(uuid, text, text, text, public.user_role, jsonb)
  from public, anon, authenticated;
revoke all on function public.second_opinion_claim(uuid)
  from public, anon, authenticated;
revoke all on function public.second_opinion_release(uuid)
  from public, anon, authenticated;
revoke all on function public.second_opinion_post(uuid, text, text)
  from public, anon, authenticated;
revoke all on function public.second_opinion_close(uuid)
  from public, anon, authenticated;
revoke all on function public.second_opinion_cancel(uuid)
  from public, anon, authenticated;

grant execute on function public.second_opinion_can_view(uuid) to authenticated;
grant execute on function public.second_opinion_create(uuid, text, text, text, public.user_role, jsonb)
  to authenticated;
grant execute on function public.second_opinion_claim(uuid) to authenticated;
grant execute on function public.second_opinion_release(uuid) to authenticated;
grant execute on function public.second_opinion_post(uuid, text, text) to authenticated;
grant execute on function public.second_opinion_close(uuid) to authenticated;
grant execute on function public.second_opinion_cancel(uuid) to authenticated;
