export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type, X-Office-Key-Hash, Authorization",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });

    const keyHash = (request.headers.get("X-Office-Key-Hash") || url.searchParams.get("officeKeyHash") || "").trim();
    if (!keyHash || keyHash.length < 16) {
      return new Response(JSON.stringify({ error: "Office code required" }), { status: 401, headers: cors });
    }

    if (env.OFFICE_ACCESS_TOKEN) {
      const auth = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
      if (auth !== env.OFFICE_ACCESS_TOKEN) {
        return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403, headers: cors });
      }
    }

    const storageKey = `office:${keyHash}`;

    if (request.method === "GET" && url.pathname.endsWith("/cases")) {
      const lawyerId = url.searchParams.get("lawyerId") || "principal_1";
      const raw = await env.COURT_KV.get(storageKey);
      const store = raw ? JSON.parse(raw) : { cases: [], staff: [] };
      const filteredCases = lawyerId === "principal_1"
        ? store.cases
        : (store.cases || []).filter(c => c.assignedLawyerId === lawyerId);
      return new Response(JSON.stringify({ cases: filteredCases, staff: store.staff || [] }), {
        status: 200,
        headers: { ...cors, "Content-Type": "application/json; charset=utf-8" }
      });
    }

    if (request.method === "POST" && url.pathname.endsWith("/cases/upsert")) {
      const body = await request.json();
      const actorId = body.actorId || "principal_1";
      const raw = await env.COURT_KV.get(storageKey);
      const store = raw ? JSON.parse(raw) : { cases: [], staff: [] };

      if (body.caseItem?.id) {
        const map = new Map((store.cases || []).map(c => [c.id, c]));
        const prev = map.get(body.caseItem.id);

        if (actorId !== "principal_1") {
          if (prev && prev.assignedLawyerId !== actorId) {
            return new Response(JSON.stringify({ error: "Forbidden case" }), { status: 403, headers: cors });
          }
          body.caseItem.assignedLawyerId = actorId;
        }

        if (!prev || Number(body.caseItem.updatedAt || 0) >= Number(prev.updatedAt || 0)) {
          map.set(body.caseItem.id, body.caseItem);
        }
        store.cases = [...map.values()];
      }

      if (Array.isArray(body.staff) && actorId === "principal_1") {
        const sm = new Map((store.staff || []).map(s => [s.id, s]));
        body.staff.forEach(s => { if (s?.id) sm.set(s.id, s); });
        store.staff = [...sm.values()];
      }

      await env.COURT_KV.put(storageKey, JSON.stringify(store));
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { ...cors, "Content-Type": "application/json; charset=utf-8" }
      });
    }

    return new Response(JSON.stringify({ error: "Not found" }), { status: 404, headers: cors });
  }
};
