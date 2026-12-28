export async function logActivity(client, { tenantId, userId, action, targetName = null, details = {} }) {
  await client.query(
    `INSERT INTO activity_logs (tenant_id, user_id, action, target_name, details)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [tenantId, userId, action, targetName, JSON.stringify(details)]
  );
}
