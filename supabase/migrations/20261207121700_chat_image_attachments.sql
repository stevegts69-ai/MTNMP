alter table public.chat_messages
  add column attachment_path text,
  add column attachment_type text;

alter table public.chat_messages
  add constraint chat_messages_attachment_check
  check (
    (attachment_path is null) = (attachment_type is null)
    and (attachment_type is null or attachment_type = 'image')
    and (
      attachment_path is null
      or attachment_path like channel_id::text || '/%'
    )
  );

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'chat-attachments',
  'chat-attachments',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  name = excluded.name,
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "chat_attachments_select_channel_member"
on storage.objects
for select
to authenticated
using (
  storage.objects.bucket_id = 'chat-attachments'
  and public.is_credential_verified()
  and exists (
    select 1
    from public.chat_channels as chat_channels
    join public.chat_members as chat_members
      on chat_members.channel_id = chat_channels.id
      and chat_members.institution_id = chat_channels.institution_id
    where chat_channels.id::text = (storage.foldername(storage.objects.name))[1]
      and chat_channels.institution_id = public.current_institution_id()
      and chat_members.user_id = auth.uid()
  )
);

create policy "chat_attachments_insert_channel_member"
on storage.objects
for insert
to authenticated
with check (
  storage.objects.bucket_id = 'chat-attachments'
  and public.is_credential_verified()
  and exists (
    select 1
    from public.chat_channels as chat_channels
    join public.chat_members as chat_members
      on chat_members.channel_id = chat_channels.id
      and chat_members.institution_id = chat_channels.institution_id
    where chat_channels.id::text = (storage.foldername(storage.objects.name))[1]
      and chat_channels.institution_id = public.current_institution_id()
      and chat_members.user_id = auth.uid()
  )
);
