import { Readable } from 'node:stream';

export async function streamResponse(upstreamResponse, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
  });

  const body = upstreamResponse.body;
  if (!body) {
    res.end();
    return;
  }

  const reader = body instanceof ReadableStream
    ? Readable.fromWeb(body)
    : body;

  reader.on('data', (chunk) => {
    res.write(chunk);
  });

  reader.on('end', () => {
    res.end();
  });

  reader.on('error', (err) => {
    const errorEvent = `data: ${JSON.stringify({ error: { message: err.message, type: 'proxy_error' } })}\n\ndata: [DONE]\n\n`;
    res.write(errorEvent);
    res.end();
  });

  res.on('close', () => {
    reader.destroy();
  });
}
