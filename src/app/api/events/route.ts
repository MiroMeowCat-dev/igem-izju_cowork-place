import { subscribeChange } from "@/lib/events";

export async function GET(request: Request) {
  const encoder = new TextEncoder();
  let unsubscribe = () => {};
  let heartbeat: ReturnType<typeof setInterval>;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode("event: ready\ndata: {}\n\n"));
      unsubscribe = subscribeChange((timestamp) => controller.enqueue(encoder.encode(`event: change\ndata: ${JSON.stringify({ timestamp })}\n\n`)));
      heartbeat = setInterval(() => controller.enqueue(encoder.encode(": heartbeat\n\n")), 25000);
      request.signal.addEventListener("abort", () => { unsubscribe(); clearInterval(heartbeat); try { controller.close(); } catch {} }, { once: true });
    },
    cancel() { unsubscribe(); clearInterval(heartbeat); },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" } });
}
