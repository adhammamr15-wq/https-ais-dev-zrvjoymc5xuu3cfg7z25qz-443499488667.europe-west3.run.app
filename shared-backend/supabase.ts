import type { MenuItem } from './types.ts';

export const SUPABASE_STORAGE_BUCKET = 'mat3am-media';

export interface SupabaseConfigStatus {
  configured: boolean;
  urlSet: boolean;
  anonKeySet: boolean;
  serviceKeySet: boolean;
  missingEnvVars: string[];
  storageBucket: string;
  storageMode: 'supabase' | 'local_json';
  realtimeTransport: 'supabase_realtime+websocket' | 'websocket';
}

export function getSupabaseConfigStatus(): SupabaseConfigStatus {
  const url = (process.env.SUPABASE_URL || '').trim();
  const anonKey = (process.env.SUPABASE_ANON_KEY || '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const missingEnvVars: string[] = [];
  if (!url) missingEnvVars.push('SUPABASE_URL');
  if (!serviceKey) missingEnvVars.push('SUPABASE_SERVICE_ROLE_KEY');
  const configured = Boolean(url && serviceKey);

  return {
    configured,
    urlSet: Boolean(url),
    anonKeySet: Boolean(anonKey),
    serviceKeySet: Boolean(serviceKey),
    missingEnvVars,
    storageBucket: SUPABASE_STORAGE_BUCKET,
    storageMode: configured ? 'supabase' : 'local_json',
    realtimeTransport: configured ? 'supabase_realtime+websocket' : 'websocket',
  };
}

function getSupabaseHeaders(extra?: Record<string, string>): Record<string, string> {
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

function getBaseUrl(): string {
  return (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
}

/**
 * Syncs a created/updated menu item to Supabase Postgres (`public.menu_items`)
 * using the service role key when configured. Never fakes success when missing credentials.
 */
export async function syncMenuItemToSupabase(
  item: MenuItem
): Promise<{ synced: boolean; skippedReason?: string; error?: string }> {
  const status = getSupabaseConfigStatus();
  if (!status.configured) {
    return { synced: false, skippedReason: 'supabase_not_configured' };
  }
  const baseUrl = getBaseUrl();
  const isActive = item.isActive !== false;
  const isSoldOut = item.isSoldOut === true || !item.isAvailable;
  const row = {
    id: item.id,
    restaurant_id: item.restaurantId,
    name: item.name,
    category: item.category,
    description: item.description,
    image_url: item.imageUrl,
    base_price: item.basePrice,
    stock_count: item.stockCount,
    low_stock_threshold: item.lowStockThreshold,
    prep_minutes: item.prepMinutes,
    is_active: isActive,
    is_sold_out: isSoldOut,
    is_available: isActive && !isSoldOut,
    is_featured: item.isFeatured,
    customization_groups: item.customizationGroups || [],
    updated_at: item.updatedAt || new Date().toISOString(),
  };

  try {
    const resp = await fetch(`${baseUrl}/rest/v1/menu_items?on_conflict=id`, {
      method: 'POST',
      headers: getSupabaseHeaders({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify(row),
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      return { synced: false, error: `HTTP ${resp.status}: ${txt.slice(0, 200)}` };
    }
    return { synced: true };
  } catch (err) {
    return { synced: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function deleteMenuItemFromSupabase(
  itemId: string,
  restaurantId: string
): Promise<{ synced: boolean; skippedReason?: string; error?: string }> {
  const status = getSupabaseConfigStatus();
  if (!status.configured) {
    return { synced: false, skippedReason: 'supabase_not_configured' };
  }
  const baseUrl = getBaseUrl();
  try {
    const qs = new URLSearchParams({
      id: `eq.${itemId}`,
      restaurant_id: `eq.${restaurantId}`,
    });
    const resp = await fetch(`${baseUrl}/rest/v1/menu_items?${qs.toString()}`, {
      method: 'DELETE',
      headers: getSupabaseHeaders({ Prefer: 'return=minimal' }),
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      return { synced: false, error: `HTTP ${resp.status}: ${txt.slice(0, 200)}` };
    }
    return { synced: true };
  } catch (err) {
    return { synced: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function syncRestaurantCategoriesToSupabase(
  restaurantId: string,
  categories: string[]
): Promise<{ synced: boolean; skippedReason?: string; error?: string }> {
  const status = getSupabaseConfigStatus();
  if (!status.configured) {
    return { synced: false, skippedReason: 'supabase_not_configured' };
  }
  const baseUrl = getBaseUrl();
  try {
    const qs = new URLSearchParams({ id: `eq.${restaurantId}` });
    const resp = await fetch(`${baseUrl}/rest/v1/restaurants?${qs.toString()}`, {
      method: 'PATCH',
      headers: getSupabaseHeaders({ Prefer: 'return=minimal' }),
      body: JSON.stringify({
        custom_menu_categories: categories,
        updated_at: new Date().toISOString(),
      }),
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      return { synced: false, error: `HTTP ${resp.status}: ${txt.slice(0, 200)}` };
    }
    return { synced: true };
  } catch (err) {
    return { synced: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function uploadImageToSupabaseStorage(params: {
  buffer: Buffer;
  filename: string;
  mimeType: string;
  restaurantId?: string;
}): Promise<{ uploaded: boolean; publicUrl?: string; skippedReason?: string; error?: string }> {
  const status = getSupabaseConfigStatus();
  if (!status.configured) {
    return { uploaded: false, skippedReason: 'supabase_not_configured' };
  }
  const baseUrl = getBaseUrl();
  const folder = params.restaurantId ? `restaurants/${params.restaurantId}` : 'platform';
  const objectPath = `${folder}/${params.filename}`;
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  try {
    const resp = await fetch(
      `${baseUrl}/storage/v1/object/${SUPABASE_STORAGE_BUCKET}/${objectPath}`,
      {
        method: 'POST',
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          'Content-Type': params.mimeType,
          'x-upsert': 'true',
        },
        body: new Uint8Array(params.buffer),
      }
    );
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      return { uploaded: false, error: `HTTP ${resp.status}: ${txt.slice(0, 200)}` };
    }
    return {
      uploaded: true,
      publicUrl: `${baseUrl}/storage/v1/object/public/${SUPABASE_STORAGE_BUCKET}/${objectPath}`,
    };
  } catch (err) {
    return { uploaded: false, error: err instanceof Error ? err.message : String(err) };
  }
}
