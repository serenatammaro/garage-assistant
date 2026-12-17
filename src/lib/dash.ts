import { requireSession, type SessionUser } from "./auth";
import { withTenant, type Queryable } from "./db";
import { currentTenant, type Tenant } from "./tenants";

/** Run a dashboard query for the signed-in user's tenant (RLS-scoped). */
export async function dash<T>(fn: (tx: Queryable, tenant: Tenant, session: SessionUser) => Promise<T>, roles?: SessionUser["role"][]) {
  const session = await requireSession(roles);
  return withTenant(session.tenantId, async (tx) => fn(tx, await currentTenant(tx), session));
}
