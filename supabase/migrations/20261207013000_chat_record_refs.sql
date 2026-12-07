alter table public.chat_messages
  add column ref_type text,
  add column ref_id uuid;

alter table public.chat_messages
  add constraint chat_messages_record_reference_check
  check (
    (ref_type is null) = (ref_id is null)
    and (ref_type is null or ref_type in (
      'toxicity_alert',
      'lab_trend',
      'treatment_cycle',
      'discharge_checklist'
    ))
  );
