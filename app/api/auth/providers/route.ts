import { apiSuccess } from "@/lib/api-response";
import { getEnabledAuthProviders } from "@/lib/auth/account-service";

export const dynamic = "force-dynamic";

export async function GET() {
  return apiSuccess({ providers: getEnabledAuthProviders() });
}
