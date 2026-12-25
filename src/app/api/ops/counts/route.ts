import { counts } from "@/lib/service/ops";

export async function GET() {
  return Response.json(await counts());
}
