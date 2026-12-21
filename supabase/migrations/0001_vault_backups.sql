-- Encrypted vault backup. Ciphertext only: the passphrase never leaves the browser.
create table if not exists public.vault_backups (
  user_id text primary key default (auth.jwt() ->> 'sub'),
  blob jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.vault_backups enable row level security;
create policy "own row select" on public.vault_backups for select to authenticated using ((select auth.jwt() ->> 'sub') = user_id);
create policy "own row insert" on public.vault_backups for insert to authenticated with check ((select auth.jwt() ->> 'sub') = user_id);
create policy "own row update" on public.vault_backups for update to authenticated using ((select auth.jwt() ->> 'sub') = user_id) with check ((select auth.jwt() ->> 'sub') = user_id);
create policy "own row delete" on public.vault_backups for delete to authenticated using ((select auth.jwt() ->> 'sub') = user_id);
