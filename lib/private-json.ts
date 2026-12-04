// Stream large private books so extracted images do not hit function response limits.
export function privateJson(value: unknown) {
  const json = JSON.stringify(value);
  const encoder = new TextEncoder();
  let offset = 0;
  return new Response(
    new ReadableStream({
      pull(controller) {
        if (offset >= json.length) {
          controller.close();
          return;
        }
        let end = Math.min(offset + 16384, json.length);
        // Do not split a UTF-16 surrogate pair across encoded chunks.
        const last = json.charCodeAt(end - 1);
        if (last >= 0xd800 && last <= 0xdbff) end--;
        controller.enqueue(encoder.encode(json.slice(offset, end)));
        offset = end;
      },
    }),
    {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "private, no-store",
      },
    },
  );
}
