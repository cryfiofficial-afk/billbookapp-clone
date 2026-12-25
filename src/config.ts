// Your Supabase project. Both values are in the project's dashboard, under Connect or Settings > API Keys.
// Use the PUBLISHABLE (or anon) key: it is safe inside an app. Never put a secret or service_role key here.
export const CLOUD = {
  url: import.meta.env.VITE_CLOUD_URL || '',
  key: import.meta.env.VITE_CLOUD_KEY || '',
}
export const hasCloud = !!(CLOUD.url && CLOUD.key)
