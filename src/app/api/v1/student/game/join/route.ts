import { POST as gamesJoinPost } from "@/app/api/v1/games/join/route";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  return gamesJoinPost(request);
}
