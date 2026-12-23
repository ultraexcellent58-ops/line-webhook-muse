const http = require('http');
const https = require('https');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const CHANNEL_SECRET = process.env.LINE_CHANNEL_SECRET;
const CHANNEL_ACCESS_TOKEN = process.env.LINE_CHANNEL_ACCESS_TOKEN;

function verifySignature(rawBody, signature) {
  if (!CHANNEL_SECRET || !signature) return false;
  const expected = crypto
    .createHmac('sha256', CHANNEL_SECRET)
    .update(rawBody)
    .digest('base64');
  const expectedBuffer = Buffer.from(expected);
  const signatureBuffer = Buffer.from(signature);
  if (expectedBuffer.length !== signatureBuffer.length) return false;
  return crypto.timingSafeEqual(expectedBuffer, signatureBuffer);
}

function replyMessage(replyToken, text) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({
      replyToken,
      messages: [{ type: 'text', text: '收到：' + text }]
    });
    const req = https.request(
      'https://api.line.me/v2/bot/message/reply',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
          Authorization: 'Bearer ' + CHANNEL_ACCESS_TOKEN
        }
      },
      (res) => {
        res.resume();
        res.on('end', resolve);
      }
    );
    req.on('error', reject);
    req.end(body);
  });
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
    return;
  }

  if (req.method === 'POST' && req.url === '/webhook') {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', async () => {
      const rawBody = Buffer.concat(chunks);
      const signature = req.headers['x-line-signature'];
      if (!verifySignature(rawBody, signature)) {
        res.writeHead(401, { 'Content-Type': 'text/plain' });
        res.end('invalid signature');
        return;
      }
      let payload;
      try {
        payload = JSON.parse(rawBody.toString('utf8'));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end('invalid json');
        return;
      }
      const events = Array.isArray(payload.events) ? payload.events : [];
      try {
        await Promise.all(
          events
            .filter(
              (event) =>
                event.type === 'message' &&
                event.message &&
                event.message.type === 'text' &&
                event.replyToken
            )
            .map((event) => replyMessage(event.replyToken, event.message.text))
        );
      } catch (err) {
        console.error('Failed to reply:', err);
      }
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('ok');
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('not found');
});

server.listen(PORT, () => {
  console.log('Listening on port ' + PORT);
});
