import { POST as deletionRequestPost } from "@/app/api/v1/tenant/privacy/deletion-request/route";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  return deletionRequestPost(request);
}
