import { createClient } from '@supabase/supabase-js';
const url = 'https://afgtsehcpwhlfcluigrn.supabase.co';
const publishableKey = 'sb_publishable_ufwOyI9JRXU1kt6_r-fMqQ_tY5TxIKV';
export const supabase = createClient(url, publishableKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
