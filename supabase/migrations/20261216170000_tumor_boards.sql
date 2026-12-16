create table public.tumor_boards (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  title text not null check (char_length(title) between 3 and 120),
  agenda text check (agenda is null or char_length(agenda) <= 2000),
  scheduled_at timestamptz not null,
  duration_minutes integer not null default 60
    check (duration_minutes between 15 and 240),
  status text not null default 'scheduled'
    check (status in ('scheduled', 'in_progress', 'completed', 'cancelled')),
  created_by uuid not null default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.tumor_board_cases (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.tumor_boards(id),
  institution_id uuid not null references public.institutions(id),
  patient_id uuid not null references public.patients(id),
  presenter_id uuid references public.profiles(id),
  question_for_board text
    check (question_for_board is null or char_length(question_for_board) <= 500),
  outcome_note text
    check (outcome_note is null or char_length(outcome_note) <= 2000),
  sort_order integer not null default 0,
  created_by uuid not null default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (board_id, patient_id)
);

create table public.tumor_board_attendees (
  board_id uuid not null references public.tumor_boards(id),
  user_id uuid not null references public.profiles(id),
  institution_id uuid not null references public.institutions(id),
  rsvp text not null default 'invited'
    check (rsvp in ('invited', 'accepted', 'declined')),
  invited_by uuid not null default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now(),
  primary key (board_id, user_id)
);

create index idx_tumor_boards_institution_scheduled_at
  on public.tumor_boards(institution_id, scheduled_at);
create index idx_tumor_board_cases_board_id
  on public.tumor_board_cases(board_id);
create index idx_tumor_board_attendees_user_id
  on public.tumor_board_attendees(user_id);

alter table public.tumor_boards enable row level security;
alter table public.tumor_board_cases enable row level security;
alter table public.tumor_board_attendees enable row level security;

-- Helpers (SECURITY DEFINER, pinned search_path)

create or replace function public.is_board_manager(target_board_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select public.is_credential_verified()
    and exists (
      select 1
      from public.tumor_boards as tumor_boards
      join public.profiles as profiles
        on profiles.id = auth.uid()
      where tumor_boards.id = target_board_id
        and tumor_boards.institution_id = public.current_institution_id()
        and profiles.institution_id = public.current_institution_id()
        and profiles.credential_verified = true
        and profiles.role in ('physician'::public.user_role, 'admin'::public.user_role)
        and (
          profiles.role = 'admin'::public.user_role
          or tumor_boards.created_by = auth.uid()
        )
    );
$$;

create or replace function public.tumor_board_can_schedule()
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select public.is_credential_verified()
    and exists (
      select 1
      from public.profiles as profiles
      where profiles.id = auth.uid()
        and profiles.institution_id = public.current_institution_id()
        and profiles.credential_verified = true
        and profiles.role in ('physician'::public.user_role, 'admin'::public.user_role)
    );
$$;

create or replace function public.tumor_board_is_colleague(target_user_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select public.is_credential_verified()
    and exists (
      select 1
      from public.profiles as profiles
      where profiles.id = target_user_id
        and profiles.institution_id = public.current_institution_id()
        and profiles.is_active = true
        and profiles.credential_verified = true
    );
$$;

revoke all on function public.is_board_manager(uuid) from public, anon;
revoke all on function public.tumor_board_can_schedule() from public, anon;
revoke all on function public.tumor_board_is_colleague(uuid) from public, anon;
grant execute on function public.is_board_manager(uuid) to authenticated;
grant execute on function public.tumor_board_can_schedule() to authenticated;
grant execute on function public.tumor_board_is_colleague(uuid) to authenticated;

-- Status transitions + updated_at

create or replace function public.tumor_boards_enforce_status()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'scheduled' then
      raise exception 'New tumor boards must be scheduled.';
    end if;
    return new;
  end if;

  if old.status in ('completed', 'cancelled') then
    raise exception 'Completed or cancelled tumor boards cannot be changed.';
  end if;

  if new.status is distinct from old.status
    and not (
      (old.status = 'scheduled' and new.status in ('in_progress', 'cancelled'))
      or (old.status = 'in_progress' and new.status in ('completed', 'cancelled'))
    ) then
    raise exception 'Invalid tumor board status transition.';
  end if;

  new.updated_at = now();
  return new;
end;
$$;

create trigger tumor_boards_enforce_status_before_write
  before insert or update on public.tumor_boards
  for each row execute function public.tumor_boards_enforce_status();

-- tumor_boards policies

create policy tumor_boards_select on public.tumor_boards
  for select to authenticated
  using (
    public.is_credential_verified()
    and tumor_boards.institution_id = public.current_institution_id()
  );

create policy tumor_boards_insert on public.tumor_boards
  for insert to authenticated
  with check (
    public.tumor_board_can_schedule()
    and tumor_boards.created_by = auth.uid()
    and tumor_boards.institution_id = public.current_institution_id()
  );

create policy tumor_boards_update on public.tumor_boards
  for update to authenticated
  using (
    public.is_board_manager(tumor_boards.id)
    and tumor_boards.status in ('scheduled', 'in_progress')
  )
  with check (tumor_boards.institution_id = public.current_institution_id());

-- tumor_board_cases policies

create policy tumor_board_cases_select on public.tumor_board_cases
  for select to authenticated
  using (
    public.is_credential_verified()
    and tumor_board_cases.institution_id = public.current_institution_id()
  );

create policy tumor_board_cases_insert on public.tumor_board_cases
  for insert to authenticated
  with check (
    tumor_board_cases.created_by = auth.uid()
    and public.is_board_manager(tumor_board_cases.board_id)
    and exists (
      select 1
      from public.tumor_boards as tumor_boards
      where tumor_boards.id = tumor_board_cases.board_id
        and tumor_boards.institution_id = tumor_board_cases.institution_id
        and tumor_boards.status in ('scheduled', 'in_progress')
    )
    and exists (
      select 1
      from public.patients as patients
      where patients.id = tumor_board_cases.patient_id
        and patients.institution_id = tumor_board_cases.institution_id
    )
    and (
      tumor_board_cases.presenter_id is null
      or public.tumor_board_is_colleague(tumor_board_cases.presenter_id)
    )
  );

create policy tumor_board_cases_update on public.tumor_board_cases
  for update to authenticated
  using (
    public.is_board_manager(tumor_board_cases.board_id)
    and exists (
      select 1
      from public.tumor_boards as tumor_boards
      where tumor_boards.id = tumor_board_cases.board_id
        and tumor_boards.status <> 'cancelled'
    )
  )
  with check (
    public.is_board_manager(tumor_board_cases.board_id)
    and (
      tumor_board_cases.presenter_id is null
      or public.tumor_board_is_colleague(tumor_board_cases.presenter_id)
    )
  );

create policy tumor_board_cases_delete on public.tumor_board_cases
  for delete to authenticated
  using (
    public.is_board_manager(tumor_board_cases.board_id)
    and exists (
      select 1
      from public.tumor_boards as tumor_boards
      where tumor_boards.id = tumor_board_cases.board_id
        and tumor_boards.institution_id = tumor_board_cases.institution_id
        and tumor_boards.status in ('scheduled', 'in_progress')
    )
  );

-- tumor_board_attendees policies

create policy tumor_board_attendees_select on public.tumor_board_attendees
  for select to authenticated
  using (
    public.is_credential_verified()
    and tumor_board_attendees.institution_id = public.current_institution_id()
  );

create policy tumor_board_attendees_insert on public.tumor_board_attendees
  for insert to authenticated
  with check (
    tumor_board_attendees.invited_by = auth.uid()
    and tumor_board_attendees.institution_id = public.current_institution_id()
    and exists (
      select 1
      from public.tumor_boards as tumor_boards
      where tumor_boards.id = tumor_board_attendees.board_id
        and tumor_boards.institution_id = tumor_board_attendees.institution_id
        and tumor_boards.status in ('scheduled', 'in_progress')
    )
    and (
      (
        tumor_board_attendees.user_id = auth.uid()
        and public.is_credential_verified()
      )
      or (
        tumor_board_attendees.user_id <> auth.uid()
        and public.is_board_manager(tumor_board_attendees.board_id)
        and public.tumor_board_is_colleague(tumor_board_attendees.user_id)
      )
    )
  );

create policy tumor_board_attendees_update on public.tumor_board_attendees
  for update to authenticated
  using (
    tumor_board_attendees.user_id = auth.uid()
    and tumor_board_attendees.institution_id = public.current_institution_id()
    and exists (
      select 1
      from public.tumor_boards as tumor_boards
      where tumor_boards.id = tumor_board_attendees.board_id
        and tumor_boards.status in ('scheduled', 'in_progress')
    )
  )
  with check (
    tumor_board_attendees.user_id = auth.uid()
    and tumor_board_attendees.institution_id = public.current_institution_id()
  );

create policy tumor_board_attendees_delete on public.tumor_board_attendees
  for delete to authenticated
  using (public.is_board_manager(tumor_board_attendees.board_id));

-- Privileges

revoke all on public.tumor_boards, public.tumor_board_cases, public.tumor_board_attendees
  from anon, public, authenticated;

grant select, insert on public.tumor_boards to authenticated;
grant update (title, agenda, scheduled_at, duration_minutes, status)
  on public.tumor_boards to authenticated;

grant select, insert, delete on public.tumor_board_cases to authenticated;
grant update (presenter_id, question_for_board, outcome_note, sort_order)
  on public.tumor_board_cases to authenticated;

grant select, insert, delete on public.tumor_board_attendees to authenticated;
grant update (rsvp) on public.tumor_board_attendees to authenticated;