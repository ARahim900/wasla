// Health check, called twice a day by Vercel Cron and by the health-check
// GitHub workflow. Supabase pauses Free Plan projects with low activity, so one
// call queries every core table. Failures return a 5xx status so that monitors
// notice them.

const TABLES = ['profiles', 'clients', 'properties', 'inspections', 'invoices'];

async function pingTable(supabaseUrl, supabaseKey, table) {
  const response = await fetch(`${supabaseUrl}/rest/v1/${table}?select=id&limit=1`, {
    headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`${table} responded with status ${response.status}`);
}

export default async function handler(req, res) {
  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY;
  const respond = (code, status, message) =>
    res.status(code).json({ status, message, timestamp: new Date().toISOString() });

  res.setHeader('Cache-Control', 'no-store');

  if (!supabaseUrl || !supabaseKey) {
    return respond(500, 'error', 'Supabase is not configured');
  }

  try {
    await Promise.all(TABLES.map((table) => pingTable(supabaseUrl, supabaseKey, table)));
    return respond(200, 'success', 'Database pinged successfully');
  } catch (error) {
    console.error('Database health check failed:', error);
    return respond(503, 'error', `Database unreachable: ${error.message}`);
  }
}
