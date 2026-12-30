-- Room photos go only through the room-photo-upload and room-photo-download
-- functions, which use the service role and are not affected by these policies.
-- Direct uploads skipped the photo checks and the strict quota, and a stored
-- copy of a direct download could outlive a block. Apps older than 0.1.2 used
-- these routes. The owner approved closing them on 30 December 2026.
drop policy room_photo_upload on storage.objects;
drop policy room_photo_download on storage.objects;
drop function flatly.can_upload_photo(uuid,text);
