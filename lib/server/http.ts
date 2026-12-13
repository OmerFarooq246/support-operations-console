export class ApiError extends Error {
  constructor(public status: number, public code: string) {
    super(code);
  }
}

export function json(data: unknown, status = 200, headers?: HeadersInit) {
  const responseHeaders = new Headers(headers);
  responseHeaders.set("Cache-Control", "no-store");
  return Response.json(data, { status, headers: responseHeaders });
}

export function verifyOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return;

  const url = new URL(request.url);
  // Next.js can rewrite the URL hostname to localhost. Host retains the browser-facing authority.
  const host = request.headers.get("host");
  const expected = host ? URL.parse(`${url.protocol}//${host}`) : url;
  if (origin !== expected?.origin) throw new ApiError(403, "invalid_origin");
}

export async function readJson(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    throw new ApiError(415, "json_required");
  }
  verifyOrigin(request);
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, "invalid_json");
  const decoder = new TextDecoder();
  let size = 0;
  let body = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 16000) {
        await reader.cancel();
        throw new ApiError(413, "body_too_large");
      }
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode()) as unknown;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, "invalid_json");
  } finally {
    reader.releaseLock();
  }
}

export async function respond(operation: () => Promise<Response>) {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof ApiError) return json({ error: error.code }, error.status);
    console.error("support_api_error", { type: error instanceof Error ? error.name : "unknown" });
    return json({ error: "internal_error" }, 500);
  }
}
