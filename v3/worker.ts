interface Statement {
  bind(...values: string[]): Statement;
  all<T>(): Promise<{ results: T[] }>;
}

interface Env {
  DB: { prepare(query: string): Statement };
}

const RESPONSE_HEADERS = { "Cache-Control": "no-store" };
const MUNICIPIO = /^(?:I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV)$/;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname, searchParams } = new URL(request.url);
    if (pathname !== "/api/v3/directory") return new Response(null, { status: 404 });
    if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });

    const municipio = searchParams.get("municipio")?.toUpperCase() ?? "";
    if (!MUNICIPIO.test(municipio)) {
      return Response.json({ error: "Indica un municipio romano da I a XV." }, { status: 400 });
    }
    try {
      const { results } = await env.DB.prepare(
        "SELECT kind, entry_json FROM directory_entries WHERE municipio = ? ORDER BY kind, id",
      ).bind(municipio).all<{ kind: string; entry_json: string }>();
      return Response.json({
        municipio,
        entries: results.map(({ kind, entry_json }) => ({ kind, entry: JSON.parse(entry_json) })),
      }, { headers: RESPONSE_HEADERS });
    } catch {
      return Response.json({ error: "Repertorio momentaneamente indisponibile." }, { status: 503, headers: RESPONSE_HEADERS });
    }
  },
};
