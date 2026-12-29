-- Migration: Remove 10 EGP service fee & document multi-size / multi-addon customization support
-- Safe to run multiple times (idempotent).

-- 1. Set default and current platform service fee to 0.00 EGP
alter table if exists public.platform_settings
  alter column service_fee_amount set default 0.00;

update public.platform_settings
  set service_fee_amount = 0.00,
      updated_at = now()
  where service_fee_amount <> 0.00;

-- 2. Note on multi-size and multi-addon orders:
-- public.orders.items (JSONB) now stores optional per-option fields inside selectedOptions:
--   {
--     "groupId": "...",
--     "groupName": "...",
--     "optionId": "...",
--     "optionName": "...",
--     "priceDelta": 30,
--     "quantity": 2,
--     "kind": "size" | "addon" | "option",
--     "optionUnitPrice": 130,
--     "optionTotal": 260
--   }
-- No breaking column alteration is required; JSONB supports these fields directly.
