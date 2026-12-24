import type { NextRequest } from "next/server";
import { jsonWithSession } from "@/lib/server/http";
import { handleAuthRoute } from "@/lib/server/auth-route";
import {
  createSupabaseCookieClient,
  hasSupabaseServerConfig,
} from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  return handleAuthRoute(request, async (session) => {
    if (hasSupabaseServerConfig()) {
      const supabase = await createSupabaseCookieClient();
      await supabase.auth.signOut();
    }

    return jsonWithSession({ ok: true }, session);
  });
}
