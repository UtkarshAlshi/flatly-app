-- Authenticated byte downloads first authorize the object's metadata lookup.
-- Keep every other SELECT-backed Storage operation (list, sign, and others)
-- outside this policy.
drop policy room_photo_download on storage.objects;
create policy room_photo_download on storage.objects for select to authenticated
using (bucket_id='room-photos'
  and storage.allow_any_operation(array[
    'object.get_authenticated_info',
    'object.get_authenticated'
  ])
  and flatly.can_read_photo(auth.uid(),name));
