-- ============================================================
-- Add description + available flag to presents, then:
--   • DJ mixer gets a description (mentions plaque/CDs)
--   • New: Office chair (p9)
--   • New: iPhone 17 Pro (p10) — visible but not purchasable
-- Run in Supabase → SQL Editor → New query → Run.
-- ============================================================

alter table public.presents add column if not exists description text;
alter table public.presents add column if not exists available boolean not null default true;

-- DJ mixer: add description, push to sort_order 8 (so office chair can sit at 7)
update public.presents
set sort_order = 8,
    description = 'With a CD deck so it plays old-school plak / CDs too'
where id = 'p8';

-- Office chair
insert into public.presents (id, emoji, name, price, sort_order, visible, available, description)
values ('p9', '💺', 'Office chair', 750, 7, true, true,
        'A proper one for the home setup')
on conflict (id) do update set
  emoji       = excluded.emoji,
  name        = excluded.name,
  price       = excluded.price,
  sort_order  = excluded.sort_order,
  visible     = excluded.visible,
  available   = excluded.available,
  description = excluded.description;

-- iPhone 17 Pro — visible, not purchasable
insert into public.presents (id, emoji, name, price, sort_order, visible, available, description)
values ('p10', '📱', 'iPhone 17 Pro', 1500, 9, true, false,
        'Offer only available after iPhone 18 is launched 😉')
on conflict (id) do update set
  emoji       = excluded.emoji,
  name        = excluded.name,
  price       = excluded.price,
  sort_order  = excluded.sort_order,
  visible     = excluded.visible,
  available   = excluded.available,
  description = excluded.description;
