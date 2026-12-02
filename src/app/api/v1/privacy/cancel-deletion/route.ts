import { POST as deletionCancelPost } from "@/app/api/v1/tenant/privacy/deletion-cancel/route";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  return deletionCancelPost(request);
}
