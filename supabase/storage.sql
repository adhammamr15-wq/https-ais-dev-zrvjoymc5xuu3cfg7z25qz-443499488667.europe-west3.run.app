-- ============================================================================
-- MAT3AM MASR | مطاعم مصر — Supabase Storage Bucket & Policies
-- ============================================================================
-- Creates a public-read media bucket for restaurant logos, covers, and dish images.
-- Uploads restricted to JPEG/PNG/WebP up to 6 MB and ONLY restaurant owners/managers or admins.
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'mat3am-media',
  'mat3am-media',
  true,
  6291456, -- 6 MB
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = true,
  file_size_limit = 6291456,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

-- Anyone can view restaurant/dish images
drop policy if exists "mat3am_media_public_read" on storage.objects;
create policy "mat3am_media_public_read"
  on storage.objects for select
  using (bucket_id = 'mat3am-media');

-- Authenticated restaurant owner/manager can upload only inside their own restaurant folder
-- Path convention: restaurants/{restaurant_id}/{filename}
drop policy if exists "mat3am_media_restaurant_upload" on storage.objects;
create policy "mat3am_media_restaurant_upload"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'mat3am-media'
    and (
      public.is_admin()
      or (
        public.current_user_role() in ('restaurant_owner', 'restaurant_manager')
        and (storage.foldername(name))[1] = 'restaurants'
        and (storage.foldername(name))[2] = public.current_user_restaurant_id()
      )
    )
  );

drop policy if exists "mat3am_media_restaurant_delete" on storage.objects;
create policy "mat3am_media_restaurant_delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'mat3am-media'
    and (
      public.is_admin()
      or (
        public.current_user_role() in ('restaurant_owner', 'restaurant_manager')
        and (storage.foldername(name))[1] = 'restaurants'
        and (storage.foldername(name))[2] = public.current_user_restaurant_id()
      )
    )
  );
