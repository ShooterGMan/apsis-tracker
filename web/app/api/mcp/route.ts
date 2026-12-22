import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { buildMcpServer } from "@/lib/mcp";
import { bearer } from "@/lib/tokens";

export async function POST(request: Request) {
  const userId = await bearer(request);
  if (userId instanceof Response) return userId;
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await buildMcpServer(userId).connect(transport);
  return transport.handleRequest(request);
}

// Stateless: there is no server-to-client stream to open or session to end.
const notAllowed = () => new Response(null, { status: 405, headers: { allow: "POST" } });
export { notAllowed as GET, notAllowed as DELETE };
