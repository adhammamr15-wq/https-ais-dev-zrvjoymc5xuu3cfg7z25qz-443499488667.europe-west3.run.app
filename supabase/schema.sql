-- ============================================================================
-- MAT3AM MASR | مطاعم مصر — Supabase PostgreSQL Schema + Triggers + RLS
-- ============================================================================
-- Apply inside Supabase Dashboard -> SQL Editor (run once on a fresh project).
-- Security notes:
--   1. Never expose SUPABASE_SERVICE_ROLE_KEY in frontend or Android apps.
--   2. Restaurant access codes are stored hashed (access_code_hash, SHA-256).
--   3. New orders to closed restaurants or closed branches are blocked at DB level.
--   4. Every order is restricted to ONE restaurant (enforced by trigger).
--   5. No platform driver system (enforced by platform_settings constraint).
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- ENUMS
-- ----------------------------------------------------------------------------
do $$ begin
  create type public.user_role as enum (
    'customer',
    'restaurant_owner',
    'restaurant_manager',
    'restaurant_staff',
    'admin'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.restaurant_status as enum ('pending', 'active', 'suspended', 'rejected');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.order_status as enum (
    'received',
    'awaiting_confirmation',
    'accepted',
    'preparing',
    'ready',
    'out_for_delivery',
    'completed',
    'rejected',
    'cancelled'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.fulfillment_type as enum ('restaurant_delivery', 'pickup');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.payment_method as enum (
    'cash_on_delivery',
    'pay_at_pickup',
    'electronic_coming_soon'
  );
exception when duplicate_object then null; end $$;

-- ----------------------------------------------------------------------------
-- CORE TABLES
-- ----------------------------------------------------------------------------
create table if not exists public.platform_settings (
  id smallint primary key default 1 check (id = 1),
  service_fee_amount numeric(10, 2) not null default 0.00 check (service_fee_amount >= 0),
  loyalty_points_per_ten_egp integer not null default 1 check (loyalty_points_per_ten_egp >= 0),
  driver_system_enabled boolean not null default false check (driver_system_enabled = false),
  electronic_payment_enabled boolean not null default false,
  food_categories jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

insert into public.platform_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.restaurants (
  id text primary key,
  name text not null check (char_length(name) >= 2),
  slug text not null unique,
  category text not null,
  cuisine_tags jsonb not null default '[]'::jsonb,
  description text not null default '',
  logo_url text not null default '',
  cover_url text not null default '',
  gallery_urls jsonb not null default '[]'::jsonb,
  rating numeric(3, 2) not null default 0 check (rating >= 0 and rating <= 5),
  review_count integer not null default 0 check (review_count >= 0),
  price_tier text not null default 'متوسط' check (price_tier in ('اقتصادي', 'متوسط', 'فاخر')),
  opening_hours text not null default '',
  prep_minutes integer not null default 30 check (prep_minutes >= 5),
  min_order numeric(10, 2) not null default 0 check (min_order >= 0),
  delivery_fee numeric(10, 2) not null default 0 check (delivery_fee >= 0),
  status public.restaurant_status not null default 'pending',
  accepting_orders boolean not null default true,
  is_featured boolean not null default false,
  is_popular boolean not null default false,
  is_new boolean not null default true,
  commission_rate numeric(5, 2) not null default 12.00 check (commission_rate >= 0 and commission_rate <= 40),
  owner_user_id uuid references auth.users(id) on delete set null,
  access_code_hash text unique,
  access_code_used boolean not null default false,
  access_code_issued_at timestamptz,
  access_code_used_at timestamptz,
  access_code_used_by_email text,
  documents_status text not null default 'قيد المراجعة' check (documents_status in ('مكتملة', 'قيد المراجعة', 'ناقصة')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(name) >= 2),
  email text not null unique,
  phone text not null default '',
  role public.user_role not null default 'customer',
  restaurant_id text references public.restaurants(id) on delete set null,
  permissions jsonb not null default '[]'::jsonb,
  loyalty_points integer not null default 0 check (loyalty_points >= 0),
  membership_tier text not null default 'برونزي',
  favorite_restaurant_ids jsonb not null default '[]'::jsonb,
  is_restricted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.addresses (
  id text primary key default ('addr_' || gen_random_uuid()::text),
  user_id uuid not null references public.profiles(id) on delete cascade,
  label text not null default 'المنزل',
  city text not null,
  area text not null,
  street text not null,
  building text not null default '',
  apartment text not null default '',
  notes text,
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.branches (
  id text primary key,
  restaurant_id text not null references public.restaurants(id) on delete cascade,
  name text not null,
  city text not null,
  area text not null,
  address text not null,
  phone text not null default '',
  opening_hours text not null default '',
  is_open boolean not null default true,
  delivery_fee numeric(10, 2) not null default 0 check (delivery_fee >= 0),
  min_order numeric(10, 2) not null default 0 check (min_order >= 0),
  prep_minutes integer not null default 30 check (prep_minutes >= 5),
  delivery_areas jsonb not null default '[]'::jsonb,
  supports_pickup boolean not null default true,
  supports_delivery boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.menu_items (
  id text primary key,
  restaurant_id text not null references public.restaurants(id) on delete cascade,
  name text not null,
  category text not null,
  description text not null default '',
  image_url text not null default '',
  base_price numeric(10, 2) not null check (base_price >= 0),
  stock_count integer not null default 0 check (stock_count >= 0),
  low_stock_threshold integer not null default 5 check (low_stock_threshold >= 0),
  prep_minutes integer not null default 20 check (prep_minutes >= 1),
  is_available boolean not null default true,
  is_featured boolean not null default false,
  customization_groups jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.coupons (
  id text primary key,
  code text not null unique,
  title text not null,
  discount_type text not null check (discount_type in ('percentage', 'fixed')),
  discount_value numeric(10, 2) not null check (discount_value > 0),
  max_discount numeric(10, 2) not null check (max_discount >= 0),
  min_order numeric(10, 2) not null default 0 check (min_order >= 0),
  usage_limit integer not null default 100 check (usage_limit >= 1),
  used_count integer not null default 0 check (used_count >= 0),
  expires_at timestamptz not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id text primary key,
  order_number text not null unique,
  customer_id uuid not null references public.profiles(id) on delete restrict,
  customer_name text not null,
  customer_phone text not null,
  restaurant_id text not null references public.restaurants(id) on delete restrict,
  branch_id text not null references public.branches(id) on delete restrict,
  fulfillment_type public.fulfillment_type not null,
  address jsonb,
  scheduled_for text,
  order_notes text,
  payment_method public.payment_method not null,
  payment_status text not null default 'pending_cod',
  coupon_code text,
  subtotal numeric(10, 2) not null check (subtotal >= 0),
  discount_amount numeric(10, 2) not null default 0 check (discount_amount >= 0),
  delivery_fee numeric(10, 2) not null default 0 check (delivery_fee >= 0),
  service_fee numeric(10, 2) not null default 0 check (service_fee >= 0),
  total numeric(10, 2) not null check (total >= 0),
  commission_rate numeric(5, 2) not null check (commission_rate >= 0 and commission_rate <= 40),
  commission_amount numeric(10, 2) not null default 0 check (commission_amount >= 0),
  restaurant_net_amount numeric(10, 2) not null default 0 check (restaurant_net_amount >= 0),
  loyalty_points_earned integer not null default 0 check (loyalty_points_earned >= 0),
  status public.order_status not null default 'awaiting_confirmation',
  estimated_prep_minutes integer not null default 30,
  rejection_reason text,
  cancellation_reason text,
  timeline jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id text primary key,
  order_id text not null references public.orders(id) on delete cascade,
  restaurant_id text not null references public.restaurants(id) on delete restrict,
  menu_item_id text not null references public.menu_items(id) on delete restrict,
  name text not null,
  image_url text not null default '',
  base_price numeric(10, 2) not null check (base_price >= 0),
  quantity integer not null check (quantity between 1 and 50),
  selected_options jsonb not null default '[]'::jsonb,
  unit_price numeric(10, 2) not null check (unit_price >= 0),
  line_total numeric(10, 2) not null check (line_total >= 0),
  notes text
);

create table if not exists public.reviews (
  id text primary key,
  order_id text references public.orders(id) on delete set null,
  restaurant_id text not null references public.restaurants(id) on delete cascade,
  customer_id uuid not null references public.profiles(id) on delete cascade,
  customer_name text not null,
  rating integer not null check (rating between 1 and 5),
  comment text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.complaints (
  id text primary key,
  order_id text references public.orders(id) on delete set null,
  customer_id uuid not null references public.profiles(id) on delete cascade,
  restaurant_id text references public.restaurants(id) on delete set null,
  subject text not null,
  details text not null,
  status text not null default 'open' check (status in ('open', 'in_review', 'resolved', 'closed')),
  admin_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.financial_ledger (
  id text primary key,
  restaurant_id text not null references public.restaurants(id) on delete restrict,
  order_id text references public.orders(id) on delete set null,
  entry_type text not null check (entry_type in ('order_sale', 'commission', 'settlement', 'adjustment')),
  amount numeric(10, 2) not null,
  description text not null,
  actor_name text not null default 'system',
  created_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id text primary key,
  audience text not null check (audience in ('all', 'customer', 'restaurant', 'admin')),
  target_user_id uuid references public.profiles(id) on delete cascade,
  restaurant_id text references public.restaurants(id) on delete cascade,
  title text not null,
  body text not null,
  type text not null default 'system',
  order_id text references public.orders(id) on delete set null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id text primary key,
  actor_user_id uuid references public.profiles(id) on delete set null,
  actor_role text not null,
  actor_name text not null,
  action text not null,
  entity_type text not null,
  entity_id text not null,
  summary text not null,
  created_at timestamptz not null default now()
);

-- Public-safe view excluding access_code_hash and owner private details
create or replace view public.public_restaurants as
select
  id, name, slug, category, cuisine_tags, description, logo_url, cover_url,
  gallery_urls, rating, review_count, price_tier, opening_hours, prep_minutes,
  min_order, delivery_fee, status, accepting_orders, is_featured, is_popular,
  is_new, created_at, updated_at
from public.restaurants
where status = 'active';

-- ----------------------------------------------------------------------------
-- INDEXES
-- ----------------------------------------------------------------------------
create index if not exists idx_restaurants_status_open on public.restaurants (status, accepting_orders);
create index if not exists idx_branches_restaurant on public.branches (restaurant_id);
create index if not exists idx_menu_items_restaurant_avail on public.menu_items (restaurant_id, is_available);
create index if not exists idx_orders_restaurant_status on public.orders (restaurant_id, status, created_at desc);
create index if not exists idx_orders_customer_created on public.orders (customer_id, created_at desc);
create index if not exists idx_order_items_order on public.order_items (order_id);
create index if not exists idx_ledger_restaurant on public.financial_ledger (restaurant_id, created_at desc);
create index if not exists idx_notifications_target on public.notifications (audience, target_user_id, restaurant_id, created_at desc);

-- ----------------------------------------------------------------------------
-- SECURITY & BUSINESS-RULE TRIGGERS
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_restaurants_updated_at on public.restaurants;
create trigger trg_restaurants_updated_at
  before update on public.restaurants
  for each row execute function public.set_updated_at();

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists trg_menu_items_updated_at on public.menu_items;
create trigger trg_menu_items_updated_at
  before update on public.menu_items
  for each row execute function public.set_updated_at();

drop trigger if exists trg_orders_updated_at on public.orders;
create trigger trg_orders_updated_at
  before update on public.orders
  for each row execute function public.set_updated_at();

-- Block orders when restaurant is inactive, CLOSED (accepting_orders = false),
-- branch is closed, or electronic payment is currently disabled.
create or replace function public.enforce_restaurant_accepting_orders()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_rest_status public.restaurant_status;
  v_accepting boolean;
  v_branch_open boolean;
  v_branch_rest text;
  v_electronic_enabled boolean;
begin
  select status, accepting_orders
    into v_rest_status, v_accepting
  from public.restaurants
  where id = new.restaurant_id;

  if v_rest_status is null or v_rest_status <> 'active' then
    raise exception 'RESTAURANT_NOT_ACTIVE: المطعم غير متاح لاستقبال الطلبات حاليًا.';
  end if;

  if not v_accepting then
    raise exception 'RESTAURANT_CLOSED: المطعم مغلق مؤقتًا ولا يستقبل طلبات جديدة حاليًا.';
  end if;

  select restaurant_id, is_open
    into v_branch_rest, v_branch_open
  from public.branches
  where id = new.branch_id;

  if v_branch_rest is null or v_branch_rest <> new.restaurant_id then
    raise exception 'INVALID_BRANCH: الفرع لا يتبع المطعم المحدد.';
  end if;

  if not v_branch_open then
    raise exception 'BRANCH_CLOSED: الفرع المحدد مغلق حاليًا.';
  end if;

  if new.payment_method = 'electronic_coming_soon' then
    select electronic_payment_enabled into v_electronic_enabled from public.platform_settings where id = 1;
    if not coalesce(v_electronic_enabled, false) then
      raise exception 'ELECTRONIC_PAYMENT_UNAVAILABLE: الدفع الإلكتروني سيكون متاحًا قريبًا.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_order_open_state on public.orders;
create trigger trg_enforce_order_open_state
  before insert on public.orders
  for each row execute function public.enforce_restaurant_accepting_orders();

-- Guarantee single-restaurant order rule at DB level
create or replace function public.enforce_single_restaurant_order_item()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_order_rest text;
  v_item_rest text;
begin
  select restaurant_id into v_order_rest from public.orders where id = new.order_id;
  select restaurant_id into v_item_rest from public.menu_items where id = new.menu_item_id;

  if v_order_rest is null or v_item_rest is null or v_order_rest <> v_item_rest or new.restaurant_id <> v_order_rest then
    raise exception 'MULTI_RESTAURANT_FORBIDDEN: كل طلب مرتبط بمطعم واحد فقط.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_single_rest_item on public.order_items;
create trigger trg_enforce_single_rest_item
  before insert or update on public.order_items
  for each row execute function public.enforce_single_restaurant_order_item();

-- ----------------------------------------------------------------------------
-- RLS HELPER FUNCTIONS
-- ----------------------------------------------------------------------------
create or replace function public.current_user_role()
returns public.user_role language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid();
$$;

create or replace function public.current_user_restaurant_id()
returns text language sql stable security definer set search_path = public as $$
  select restaurant_id from public.profiles where id = auth.uid();
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and role = 'admin'
  );
$$;

-- ----------------------------------------------------------------------------
-- ENABLE RLS ON ALL TABLES
-- ----------------------------------------------------------------------------
alter table public.platform_settings enable row level security;
alter table public.restaurants enable row level security;
alter table public.profiles enable row level security;
alter table public.addresses enable row level security;
alter table public.branches enable row level security;
alter table public.menu_items enable row level security;
alter table public.coupons enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.reviews enable row level security;
alter table public.complaints enable row level security;
alter table public.financial_ledger enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;

-- platform_settings
drop policy if exists settings_read_all on public.platform_settings;
create policy settings_read_all on public.platform_settings for select using (true);
drop policy if exists settings_admin_write on public.platform_settings;
create policy settings_admin_write on public.platform_settings for all using (public.is_admin()) with check (public.is_admin());

-- profiles (users read/update only their own non-role fields; admin full access)
drop policy if exists profiles_select_self_or_admin on public.profiles;
create policy profiles_select_self_or_admin on public.profiles for select
  using (id = auth.uid() or public.is_admin() or (
    public.current_user_role() in ('restaurant_owner', 'restaurant_manager')
    and restaurant_id = public.current_user_restaurant_id()
  ));

drop policy if exists profiles_update_self_safe on public.profiles;
create policy profiles_update_self_safe on public.profiles for update
  using (id = auth.uid() or public.is_admin())
  with check (
    public.is_admin()
    or (
      id = auth.uid()
      and role = public.current_user_role()
      and restaurant_id is not distinct from public.current_user_restaurant_id()
    )
  );

-- restaurants (NEVER expose access_code_hash to anon; use public_restaurants view or backend API)
drop policy if exists restaurants_select_active_or_own on public.restaurants;
create policy restaurants_select_active_or_own on public.restaurants for select
  using (
    public.is_admin()
    or (id = public.current_user_restaurant_id())
  );

drop policy if exists restaurants_update_own_or_admin on public.restaurants;
create policy restaurants_update_own_or_admin on public.restaurants for update
  using (
    public.is_admin()
    or (
      public.current_user_role() in ('restaurant_owner', 'restaurant_manager')
      and id = public.current_user_restaurant_id()
    )
  )
  with check (
    public.is_admin()
    or (
      public.current_user_role() in ('restaurant_owner', 'restaurant_manager')
      and id = public.current_user_restaurant_id()
    )
  );

drop policy if exists restaurants_admin_insert_delete on public.restaurants;
create policy restaurants_admin_insert_delete on public.restaurants for insert with check (public.is_admin());
drop policy if exists restaurants_admin_delete on public.restaurants;
create policy restaurants_admin_delete on public.restaurants for delete using (public.is_admin());

-- branches
drop policy if exists branches_select_public on public.branches;
create policy branches_select_public on public.branches for select
  using (
    public.is_admin()
    or restaurant_id = public.current_user_restaurant_id()
    or exists (select 1 from public.restaurants r where r.id = branches.restaurant_id and r.status = 'active')
  );

drop policy if exists branches_manage_own_or_admin on public.branches;
create policy branches_manage_own_or_admin on public.branches for all
  using (
    public.is_admin()
    or (
      public.current_user_role() in ('restaurant_owner', 'restaurant_manager')
      and restaurant_id = public.current_user_restaurant_id()
    )
  )
  with check (
    public.is_admin()
    or (
      public.current_user_role() in ('restaurant_owner', 'restaurant_manager')
      and restaurant_id = public.current_user_restaurant_id()
    )
  );

-- menu_items
drop policy if exists menu_select_public on public.menu_items;
create policy menu_select_public on public.menu_items for select
  using (
    public.is_admin()
    or restaurant_id = public.current_user_restaurant_id()
    or exists (select 1 from public.restaurants r where r.id = menu_items.restaurant_id and r.status = 'active')
  );

drop policy if exists menu_manage_own_or_admin on public.menu_items;
create policy menu_manage_own_or_admin on public.menu_items for all
  using (
    public.is_admin()
    or (
      public.current_user_role() in ('restaurant_owner', 'restaurant_manager')
      and restaurant_id = public.current_user_restaurant_id()
    )
  )
  with check (
    public.is_admin()
    or (
      public.current_user_role() in ('restaurant_owner', 'restaurant_manager')
      and restaurant_id = public.current_user_restaurant_id()
    )
  );

-- addresses
drop policy if exists addresses_own on public.addresses;
create policy addresses_own on public.addresses for all
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

-- coupons (only active non-expired visible to customers)
drop policy if exists coupons_read on public.coupons;
create policy coupons_read on public.coupons for select
  using (public.is_admin() or (is_active = true and expires_at > now()));
drop policy if exists coupons_admin_write on public.coupons;
create policy coupons_admin_write on public.coupons for all using (public.is_admin()) with check (public.is_admin());

-- orders (strict isolation: customer sees own, restaurant sees own, admin sees all)
drop policy if exists orders_select_scoped on public.orders;
create policy orders_select_scoped on public.orders for select
  using (
    public.is_admin()
    or customer_id = auth.uid()
    or (
      public.current_user_role() in ('restaurant_owner', 'restaurant_manager', 'restaurant_staff')
      and restaurant_id = public.current_user_restaurant_id()
    )
  );

drop policy if exists orders_insert_customer on public.orders;
create policy orders_insert_customer on public.orders for insert
  with check (customer_id = auth.uid());

drop policy if exists orders_update_scoped on public.orders;
create policy orders_update_scoped on public.orders for update
  using (
    public.is_admin()
    or (
      public.current_user_role() in ('restaurant_owner', 'restaurant_manager', 'restaurant_staff')
      and restaurant_id = public.current_user_restaurant_id()
    )
    or (customer_id = auth.uid() and status in ('received', 'awaiting_confirmation'))
  );

-- order_items
drop policy if exists order_items_select_scoped on public.order_items;
create policy order_items_select_scoped on public.order_items for select
  using (
    public.is_admin()
    or restaurant_id = public.current_user_restaurant_id()
    or exists (select 1 from public.orders o where o.id = order_items.order_id and o.customer_id = auth.uid())
  );

drop policy if exists order_items_insert_customer on public.order_items;
create policy order_items_insert_customer on public.order_items for insert
  with check (
    exists (select 1 from public.orders o where o.id = order_items.order_id and o.customer_id = auth.uid())
  );

-- reviews
drop policy if exists reviews_read_all on public.reviews;
create policy reviews_read_all on public.reviews for select using (true);
drop policy if exists reviews_insert_own on public.reviews;
create policy reviews_insert_own on public.reviews for insert with check (customer_id = auth.uid());

-- complaints
drop policy if exists complaints_scoped on public.complaints;
create policy complaints_scoped on public.complaints for select
  using (public.is_admin() or customer_id = auth.uid() or restaurant_id = public.current_user_restaurant_id());
drop policy if exists complaints_insert_customer on public.complaints;
create policy complaints_insert_customer on public.complaints for insert with check (customer_id = auth.uid());
drop policy if exists complaints_admin_update on public.complaints;
create policy complaints_admin_update on public.complaints for update using (public.is_admin());

-- financial_ledger
drop policy if exists ledger_scoped on public.financial_ledger;
create policy ledger_scoped on public.financial_ledger for select
  using (
    public.is_admin()
    or (
      public.current_user_role() in ('restaurant_owner', 'restaurant_manager')
      and restaurant_id = public.current_user_restaurant_id()
    )
  );
drop policy if exists ledger_admin_write on public.financial_ledger;
create policy ledger_admin_write on public.financial_ledger for insert with check (public.is_admin());

-- notifications
drop policy if exists notifications_scoped on public.notifications;
create policy notifications_scoped on public.notifications for select
  using (
    public.is_admin()
    or audience = 'all'
    or (audience = 'customer' and target_user_id = auth.uid())
    or (audience = 'restaurant' and restaurant_id = public.current_user_restaurant_id())
  );

-- audit_logs (admin only)
drop policy if exists audit_admin_read on public.audit_logs;
create policy audit_admin_read on public.audit_logs for select using (public.is_admin());
drop policy if exists audit_admin_insert on public.audit_logs;
create policy audit_admin_insert on public.audit_logs for insert with check (public.is_admin());

-- ----------------------------------------------------------------------------
-- GRANTS FOR PUBLIC VIEW
-- ----------------------------------------------------------------------------
grant select on public.public_restaurants to anon, authenticated;

-- ----------------------------------------------------------------------------
-- REALTIME (optional: enable live updates for Customer, Restaurant & Admin)
-- ----------------------------------------------------------------------------
alter publication supabase_realtime add table public.orders;
alter publication supabase_realtime add table public.restaurants;
alter publication supabase_realtime add table public.menu_items;
alter publication supabase_realtime add table public.notifications;


-- ============================================================================
-- MIGRATION: ADVANCED COUPONS, OFFERS, DISCOUNT FUNDING & CUSTOMER SETTINGS
-- ============================================================================

-- Customer settings & account deletion request fields
alter table public.profiles add column if not exists preferred_language text not null default 'ar' check (preferred_language in ('ar', 'en'));
alter table public.profiles add column if not exists notification_prefs jsonb not null default '{"orders": true, "promos": true, "system": true}'::jsonb;
alter table public.profiles add column if not exists deletion_requested_at timestamptz;
alter table public.profiles add column if not exists deletion_reason text;

-- Advanced Coupon Targeting & Discount Funding
alter table public.coupons add column if not exists scope text not null default 'all' check (scope in ('all', 'specific'));
alter table public.coupons add column if not exists applicable_restaurant_ids uuid[] not null default '{}';
alter table public.coupons add column if not exists funding_source text not null default 'platform' check (funding_source in ('platform', 'restaurant', 'shared'));
alter table public.coupons add column if not exists platform_share_percent numeric(5,2) check (platform_share_percent >= 0 and platform_share_percent <= 100);
alter table public.coupons add column if not exists created_by_role text not null default 'admin' check (created_by_role in ('admin', 'restaurant'));
alter table public.coupons add column if not exists owner_restaurant_id uuid references public.restaurants(id) on delete cascade;
alter table public.coupons add column if not exists starts_at timestamptz;
alter table public.coupons add column if not exists first_order_only boolean not null default false;
alter table public.coupons add column if not exists max_usage_per_customer integer check (max_usage_per_customer is null or max_usage_per_customer > 0);
alter table public.coupons add column if not exists updated_at timestamptz not null default now();

-- Restaurant-specific coupon write isolation
drop policy if exists coupons_restaurant_manage on public.coupons;
create policy coupons_restaurant_manage on public.coupons for all
  using (
    public.is_admin()
    or (
      public.current_user_role() in ('restaurant_owner', 'restaurant_manager')
      and owner_restaurant_id = public.current_user_restaurant_id()
    )
  )
  with check (
    public.is_admin()
    or (
      public.current_user_role() in ('restaurant_owner', 'restaurant_manager')
      and created_by_role = 'restaurant'
      and owner_restaurant_id = public.current_user_restaurant_id()
      and scope = 'specific'
      and funding_source = 'restaurant'
      and applicable_restaurant_ids = array[public.current_user_restaurant_id()]
    )
  );

-- Structured Offers & Featured Promotions
create table if not exists public.offers (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  image_url text,
  discount_type text not null check (discount_type in ('percentage', 'fixed')),
  discount_value numeric(10,2) not null check (discount_value > 0),
  scope text not null default 'all' check (scope in ('all', 'specific')),
  restaurant_ids uuid[] not null default '{}',
  menu_item_ids uuid[] not null default '{}',
  category_name text,
  is_featured boolean not null default false,
  is_active boolean not null default true,
  starts_at timestamptz,
  expires_at timestamptz not null,
  funding_source text not null default 'platform' check (funding_source in ('platform', 'restaurant', 'shared')),
  platform_share_percent numeric(5,2) check (platform_share_percent >= 0 and platform_share_percent <= 100),
  created_by_role text not null default 'admin' check (created_by_role in ('admin', 'restaurant')),
  owner_restaurant_id uuid references public.restaurants(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.offers enable row level security;

drop policy if exists offers_public_read on public.offers;
create policy offers_public_read on public.offers for select
  using (
    public.is_admin()
    or (
      public.current_user_role() in ('restaurant_owner', 'restaurant_manager')
      and owner_restaurant_id = public.current_user_restaurant_id()
    )
    or (
      is_active = true
      and (starts_at is null or starts_at <= now())
      and expires_at >= now()
    )
  );

drop policy if exists offers_manage on public.offers;
create policy offers_manage on public.offers for all
  using (
    public.is_admin()
    or (
      public.current_user_role() in ('restaurant_owner', 'restaurant_manager')
      and owner_restaurant_id = public.current_user_restaurant_id()
    )
  )
  with check (
    public.is_admin()
    or (
      public.current_user_role() in ('restaurant_owner', 'restaurant_manager')
      and created_by_role = 'restaurant'
      and owner_restaurant_id = public.current_user_restaurant_id()
      and scope = 'specific'
      and funding_source = 'restaurant'
      and is_featured = false
      and restaurant_ids = array[public.current_user_restaurant_id()]
    )
  );

-- Order Discount Funding Breakdown Columns
alter table public.orders add column if not exists applied_offer_id uuid references public.offers(id) on delete set null;
alter table public.orders add column if not exists applied_offer_title text;
alter table public.orders add column if not exists discount_funding_source text check (discount_funding_source in ('platform', 'restaurant', 'shared'));
alter table public.orders add column if not exists platform_discount_share numeric(10,2) not null default 0;
alter table public.orders add column if not exists restaurant_discount_share numeric(10,2) not null default 0;
alter table public.orders add column if not exists platform_net_revenue numeric(10,2) not null default 0;

-- Realtime publication for offers & coupons
alter publication supabase_realtime add table public.coupons;
alter publication supabase_realtime add table public.offers;

-- ============================================================================
-- MIGRATION: Granular Menu Item Availability (Active vs Sold Out) & Categories
-- ============================================================================
alter table public.menu_items add column if not exists is_active boolean not null default true;
alter table public.menu_items add column if not exists is_sold_out boolean not null default false;
alter table public.restaurants add column if not exists custom_menu_categories text[] not null default '{}'::text[];

-- Backfill existing rows cleanly so is_sold_out aligns with legacy is_available
update public.menu_items
  set is_sold_out = (not is_available)
  where is_sold_out = false and is_available = false;

-- Keep is_available always synchronized on insert/update
create or replace function public.sync_menu_item_availability()
returns trigger
language plpgsql
as $$
begin
  new.is_available := (coalesce(new.is_active, true) and not coalesce(new.is_sold_out, false));
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_sync_menu_item_availability on public.menu_items;
create trigger trg_sync_menu_item_availability
  before insert or update on public.menu_items
  for each row execute function public.sync_menu_item_availability();

create index if not exists idx_menu_items_rest_active_soldout
  on public.menu_items (restaurant_id, is_active, is_sold_out);

-- Customers/public see active items (including sold-out items so "نفد" is displayed clearly);
-- Restaurant owners/managers and admins see all items of their scope.
drop policy if exists menu_select_public on public.menu_items;
create policy menu_select_public on public.menu_items for select
  using (
    public.is_admin()
    or restaurant_id = public.current_user_restaurant_id()
    or (
      coalesce(is_active, true) = true
      and exists (
        select 1 from public.restaurants r
        where r.id = menu_items.restaurant_id and r.status = 'active'
      )
    )
  );

-- Ensure restaurants table is also published for real-time category/status updates
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'restaurants'
  ) then
    alter publication supabase_realtime add table public.restaurants;
  end if;
end $$;

-- ============================================================================
-- MIGRATION: Restaurant Info, Working Hours (Africa/Cairo),
--            Structured Restaurant Categories & Split Complaints System
--            (NOTE: financial_ledger is intentionally UNTOUCHED)
-- ============================================================================

-- 1. Structured Restaurant Categories (separate from per-restaurant menu categories)
create table if not exists public.restaurant_categories (
  id text primary key,
  name_ar text not null unique,
  name_en text,
  image_url text,
  display_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_restaurant_categories_order
  on public.restaurant_categories (is_active, display_order);

alter table public.restaurant_categories enable row level security;

drop policy if exists rest_categories_select_public on public.restaurant_categories;
create policy rest_categories_select_public on public.restaurant_categories for select
  using (is_active = true or public.is_admin());

drop policy if exists rest_categories_admin_write on public.restaurant_categories;
create policy rest_categories_admin_write on public.restaurant_categories for all
  using (public.is_admin())
  with check (public.is_admin());

-- 2. Restaurant Extended Information & Working Hours (Africa/Cairo JSONB)
alter table public.restaurants add column if not exists category_id text references public.restaurant_categories(id) on delete restrict;
alter table public.restaurants add column if not exists category_ids text[] not null default '{}'::text[];
alter table public.restaurants add column if not exists primary_phone text;
alter table public.restaurants add column if not exists secondary_phone text;
alter table public.restaurants add column if not exists address text;
alter table public.restaurants add column if not exists city text;
alter table public.restaurants add column if not exists district text;
alter table public.restaurants add column if not exists whatsapp text;
alter table public.restaurants add column if not exists email text;
alter table public.restaurants add column if not exists social_links jsonb not null default '{}'::jsonb;
alter table public.restaurants add column if not exists additional_info text;
alter table public.restaurants add column if not exists working_hours jsonb not null default '[]'::jsonb;

create index if not exists idx_restaurants_category_id
  on public.restaurants (category_id, status);
create index if not exists idx_restaurants_category_ids_gin
  on public.restaurants using gin (category_ids);

-- 3. Split Complaints System (Restaurant Complaints vs Platform Complaints)
alter table public.complaints add column if not exists complaint_type text not null default 'platform'
  check (complaint_type in ('restaurant', 'platform'));
alter table public.complaints add column if not exists topic text;
alter table public.complaints add column if not exists restaurant_name text;
alter table public.complaints add column if not exists restaurant_reply text;
alter table public.complaints add column if not exists replies jsonb not null default '[]'::jsonb;
alter table public.complaints add column if not exists status_history jsonb not null default '[]'::jsonb;

create index if not exists idx_complaints_type_restaurant
  on public.complaints (complaint_type, restaurant_id, updated_at desc);

create index if not exists idx_complaints_customer
  on public.complaints (customer_id, updated_at desc);

alter table public.complaints enable row level security;

-- Customers see ONLY their own complaints;
-- Restaurants see ONLY restaurant complaints targeting their own restaurant_id (NEVER platform complaints or others');
-- Super Admin sees all for platform handling & restaurant oversight.
drop policy if exists complaints_select_scoped on public.complaints;
create policy complaints_select_scoped on public.complaints for select
  using (
    public.is_admin()
    or customer_id = auth.uid()::text
    or (
      complaint_type = 'restaurant'
      and restaurant_id = public.current_user_restaurant_id()
    )
  );

drop policy if exists complaints_insert_customer on public.complaints;
create policy complaints_insert_customer on public.complaints for insert
  with check (
    customer_id = auth.uid()::text
    and (
      (complaint_type = 'platform' and restaurant_id is null)
      or (complaint_type = 'restaurant' and restaurant_id is not null)
    )
  );

-- Super Admin updates ONLY platform complaints; Restaurant updates ONLY own restaurant complaints
drop policy if exists complaints_update_scoped on public.complaints;
create policy complaints_update_scoped on public.complaints for update
  using (
    (public.is_admin() and complaint_type = 'platform')
    or (
      complaint_type = 'restaurant'
      and restaurant_id = public.current_user_restaurant_id()
    )
  )
  with check (
    (public.is_admin() and complaint_type = 'platform')
    or (
      complaint_type = 'restaurant'
      and restaurant_id = public.current_user_restaurant_id()
    )
  );

-- Publish new tables for Realtime sync
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'restaurant_categories'
  ) then
    alter publication supabase_realtime add table public.restaurant_categories;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'complaints'
  ) then
    alter publication supabase_realtime add table public.complaints;
  end if;
end $$;

-- 4. Customer Order Receipt Confirmation & Cancellation Audit Columns (non-destructive)
alter table public.orders add column if not exists customer_confirmation_status text
  check (customer_confirmation_status in ('awaiting', 'confirmed', 'not_received'));
alter table public.orders add column if not exists customer_confirmed_at timestamptz;
alter table public.orders add column if not exists customer_confirmation_note text;
alter table public.orders add column if not exists needs_admin_review boolean not null default false;
alter table public.orders add column if not exists cancelled_by_role text;
alter table public.orders add column if not exists cancelled_by_name text;
alter table public.orders add column if not exists cancelled_at timestamptz;
alter table public.orders add column if not exists completed_at timestamptz;

create index if not exists idx_orders_restaurant_status_created
  on public.orders (restaurant_id, status, created_at desc);
create index if not exists idx_orders_confirmation_status
  on public.orders (customer_confirmation_status, needs_admin_review);

-- ============================================================
-- 5. Governorates, Restaurant Wallets, 5% Commission, Top-Up Requests & 6-Status System
-- ============================================================

create table if not exists public.governorates (
  id text primary key,
  name_ar text not null unique,
  name_en text,
  is_active boolean not null default true,
  display_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.restaurants add column if not exists governorate_id text references public.governorates(id) on delete set null;
alter table public.restaurants add column if not exists governorate text;
alter table public.restaurants add column if not exists is_manually_closed boolean not null default false;
alter table public.restaurants add column if not exists wallet_balance numeric(12,2) not null default 0;
alter table public.restaurants alter column commission_rate set default 5;

-- Migrate any legacy order statuses to the unified 6-status model
update public.orders set status = 'pending' where status in ('received', 'awaiting_confirmation');
update public.orders set status = 'accepted' where status in ('preparing', 'ready', 'out_for_delivery');

alter table public.orders add column if not exists commission_basis_amount numeric(12,2);
alter table public.orders add column if not exists commission_deducted boolean not null default false;
alter table public.orders add column if not exists commission_deducted_at timestamptz;
alter table public.orders add column if not exists commission_wallet_tx_id text;

alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check
  check (status in ('pending', 'waiting_for_opening', 'accepted', 'rejected', 'completed', 'cancelled'));

create table if not exists public.restaurant_wallets (
  restaurant_id text primary key references public.restaurants(id) on delete restrict,
  current_balance numeric(12,2) not null default 0 check (current_balance >= 0),
  total_commissions_charged numeric(12,2) not null default 0,
  total_top_ups numeric(12,2) not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.wallet_transactions (
  id text primary key,
  restaurant_id text not null references public.restaurants(id) on delete restrict,
  restaurant_name text not null,
  type text not null check (type in ('top_up', 'commission_deduction', 'adjustment')),
  amount numeric(12,2) not null,
  previous_balance numeric(12,2) not null,
  new_balance numeric(12,2) not null,
  order_id text references public.orders(id) on delete set null,
  order_number text,
  top_up_request_id text,
  receipt_number text,
  reference_number text,
  note text not null default '',
  recorded_by text not null,
  created_at timestamptz not null default now()
);

-- Prevent duplicate commission deductions for the same order at the database level
create unique index if not exists idx_wallet_tx_unique_order_commission
  on public.wallet_transactions (order_id)
  where type = 'commission_deduction' and order_id is not null;

create index if not exists idx_wallet_tx_restaurant_created
  on public.wallet_transactions (restaurant_id, created_at desc);

create table if not exists public.wallet_topup_requests (
  id text primary key,
  restaurant_id text not null references public.restaurants(id) on delete restrict,
  restaurant_name text not null,
  requested_amount numeric(12,2) not null check (requested_amount > 0),
  confirmed_amount numeric(12,2) check (confirmed_amount > 0),
  payment_reference text,
  restaurant_note text,
  admin_note text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  receipt_number text,
  wallet_transaction_id text references public.wallet_transactions(id) on delete set null,
  previous_balance numeric(12,2),
  new_balance numeric(12,2),
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_topup_requests_status_created
  on public.wallet_topup_requests (status, created_at desc);

create table if not exists public.commission_records (
  id text primary key,
  order_id text not null unique references public.orders(id) on delete restrict,
  restaurant_id text not null references public.restaurants(id) on delete restrict,
  subtotal numeric(12,2) not null,
  restaurant_discount_share numeric(12,2) not null default 0,
  platform_discount_share numeric(12,2) not null default 0,
  commission_basis numeric(12,2) not null,
  commission_rate numeric(5,2) not null default 5,
  commission_amount numeric(12,2) not null,
  wallet_transaction_id text references public.wallet_transactions(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Enable Row Level Security (strict restaurant isolation + admin full access)
alter table public.governorates enable row level security;
alter table public.restaurant_wallets enable row level security;
alter table public.wallet_transactions enable row level security;
alter table public.wallet_topup_requests enable row level security;
alter table public.commission_records enable row level security;

drop policy if exists "governorates_public_read" on public.governorates;
create policy "governorates_public_read" on public.governorates
  for select using (is_active = true or public.is_admin());

drop policy if exists "governorates_admin_all" on public.governorates;
create policy "governorates_admin_all" on public.governorates
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "wallets_read_own_or_admin" on public.restaurant_wallets;
create policy "wallets_read_own_or_admin" on public.restaurant_wallets
  for select using (public.is_admin() or restaurant_id = public.current_restaurant_id());

drop policy if exists "wallet_tx_read_own_or_admin" on public.wallet_transactions;
create policy "wallet_tx_read_own_or_admin" on public.wallet_transactions
  for select using (public.is_admin() or restaurant_id = public.current_restaurant_id());

drop policy if exists "topup_read_own_or_admin" on public.wallet_topup_requests;
create policy "topup_read_own_or_admin" on public.wallet_topup_requests
  for select using (public.is_admin() or restaurant_id = public.current_restaurant_id());

drop policy if exists "topup_insert_own" on public.wallet_topup_requests;
create policy "topup_insert_own" on public.wallet_topup_requests
  for insert with check (restaurant_id = public.current_restaurant_id() and status = 'pending');

drop policy if exists "topup_admin_manage" on public.wallet_topup_requests;
create policy "topup_admin_manage" on public.wallet_topup_requests
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "commission_read_own_or_admin" on public.commission_records;
create policy "commission_read_own_or_admin" on public.commission_records
  for select using (public.is_admin() or restaurant_id = public.current_restaurant_id());

-- Realtime publications (idempotent)
do $$
declare tbl text;
begin
  foreach tbl in array array['governorates', 'restaurant_wallets', 'wallet_transactions', 'wallet_topup_requests', 'commission_records']
  loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    end if;
  end loop;
end $$;
