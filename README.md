# Ticket-Scanner

This website scans a ticket barcode, captures the truck name, item type, and diameter, and can insert the result into Supabase for C&amp;C Service.

## Supabase Setup

1. Create a Supabase project at https://supabase.com.
2. In the Supabase dashboard, open the SQL Editor and run the contents of [supabase-setup.sql](supabase-setup.sql).
3. In Project Settings > API, copy these values:
   - Project URL
   - Project API publishable key
4. In Storage, create a private bucket named `ticket-images`.
   - Recommended limits: 10 MB max file size and `image/jpeg,image/png,image/webp`
5. Open [scripts/supabase-config.js](scripts/supabase-config.js) and replace:
   - `https://your-project-id.supabase.co` with your project URL
   - `publishableKey` with your publishable key
   - `tickets` if you want to use a different table name
   - `ticket-images` if you want to use a different bucket name
6. Serve the site locally and submit a ticket. The payload preview will still render, and once configured, the form will insert the ticket row into Supabase and upload the attached image to Storage.
7. If you are enabling duplicate blocking on an existing project, remove any old duplicate barcodes before running the unique index statement in [supabase-setup.sql](supabase-setup.sql).

## Expected Table Columns

The current form submits these fields:

- `barcodeValue`
- `truckName`
- `itemType`
- `diameter`
- `scannedAt`
- `source`
- `image_path`
- `image_filename`
- `image_mime_type`
- `image_size_bytes`
- `updated_at`

The insert logic writes to the `tickets` table. If you rename columns in Supabase, update the payload mapping in [scripts/script.js](scripts/script.js).

## Recent Session Editing

- The UI keeps the last few submitted tickets in `sessionStorage` for the current browser session.
- Users can reopen one of those recent tickets and update it from the page.
- Barcode uniqueness is enforced at the database level, so older duplicate submissions are rejected.
- The anonymous update policy is only a temporary convenience for recent-session edits. For stronger security, replace it later with authenticated staff updates.

## Important Notes

- Use the publishable key for this browser app.
- The legacy `anonKey` still works and remains as a fallback in the current config, but Supabase now recommends publishable keys for public clients.
- Never use a secret key or service role key in this frontend.
- Keep Row Level Security enabled and only add the policies you actually need.
- If you later want staff login, add Supabase Auth and tighten the insert policy.
