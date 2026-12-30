import { handleMcpServerRequest } from "@/lib/mcp/server";

export async function POST(request: Request) {
  return handleMcpServerRequest(request);
}
