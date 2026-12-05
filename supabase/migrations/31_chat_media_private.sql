-- ╔══════════════════════════════════════════════════════════════════════════╗
-- ║ 31 — Безопасность медиа чатов: бакет chat-media → ПРИВАТНЫЙ + лимиты.         ║
-- ║ Доступ только по подписанным временным ссылкам (createSignedUrl), которые     ║
-- ║ может выпустить лишь авторизованный пользователь. Публичных URL больше нет.   ║
-- ╚══════════════════════════════════════════════════════════════════════════╝

update storage.buckets
   set public = false,
       file_size_limit = 26214400,  -- 25 МБ
       allowed_mime_types = array[
         'image/jpeg','image/png','image/webp','image/gif','image/heic',
         'audio/webm','audio/mpeg','audio/ogg','audio/mp4','audio/wav'
       ]
 where id = 'chat-media';

-- Читать (и выпускать подписанные ссылки) — только авторизованные.
drop policy if exists chat_media_read on storage.objects;
create policy chat_media_read on storage.objects for select
  using (bucket_id = 'chat-media' and auth.uid() is not null);

-- Загрузка — по-прежнему только в свою папку (<uid>/...).
drop policy if exists chat_media_write on storage.objects;
create policy chat_media_write on storage.objects for insert
  with check (bucket_id = 'chat-media' and (storage.foldername(name))[1] = auth.uid()::text);
