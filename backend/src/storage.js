import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { config } from './config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const localRoot = path.resolve(__dirname, '..', '.local-storage');

const useSupabase = Boolean(config.supabaseUrl && config.supabaseServiceRoleKey);

let supabase = null;
if (useSupabase) {
  supabase = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
} else if (config.isProd) {
  throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required in production.');
}

function resolveLocalPath(key) {
  const fullPath = path.resolve(localRoot, key);
  if (!fullPath.startsWith(localRoot + path.sep)) {
    throw new Error('Invalid storage key');
  }
  return fullPath;
}

export function getStorageMode() {
  return useSupabase ? 'supabase' : 'local';
}

export async function uploadObject(key, buffer, contentType) {
  if (useSupabase) {
    const { error } = await supabase.storage
      .from(config.supabaseBucket)
      .upload(key, buffer, { contentType, upsert: false });
    if (error) {
      throw new Error(`Storage upload failed: ${error.message}`);
    }
    return;
  }

  const filePath = resolveLocalPath(key);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, buffer);
}

export async function downloadObject(key) {
  if (useSupabase) {
    const { data, error } = await supabase.storage
      .from(config.supabaseBucket)
      .download(key);
    if (error) {
      throw new Error(`Storage download failed: ${error.message}`);
    }
    const arrayBuffer = await data.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  const filePath = resolveLocalPath(key);
  return fs.readFile(filePath);
}

export async function deleteObjects(keys) {
  const list = keys.filter(Boolean);
  if (list.length === 0) return;

  if (useSupabase) {
    const { error } = await supabase.storage.from(config.supabaseBucket).remove(list);
    if (error) {
      console.error('Failed to delete objects from Supabase:', error.message);
    }
    return;
  }

  await Promise.all(
    list.map(async (key) => {
      try {
        await fs.unlink(resolveLocalPath(key));
      } catch (err) {
        if (err.code !== 'ENOENT') {
          console.error('Failed to delete local object:', key, err.message);
        }
      }
    })
  );
}
