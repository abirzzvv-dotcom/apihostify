import net from 'net';
import dns from 'dns';

dns.setServers(['8.8.8.8', '1.1.1.1']);

const server = net.createServer((client) => {
  let headerBuf = '';
  let headerDone = false;

  const onData = (chunk) => {
    if (headerDone) return;
    headerBuf += chunk.toString('binary');

    const headerEnd = headerBuf.indexOf('\r\n\r\n');
    if (headerEnd === -1) return;

    headerDone = true;
    client.removeListener('data', onData);

    const firstLine = headerBuf.split('\r\n')[0];
    const match = firstLine.match(/^CONNECT ([^:]+):(\d+) HTTP/);
    if (!match) {
      client.destroy();
      return;
    }

    const host = match[1];
    const port = parseInt(match[2]);

    dns.resolve4(host, (err, addresses) => {
      if (err || !addresses || !addresses.length) {
        console.error(`DNS resolve failed for ${host}:`, err?.message);
        client.write('HTTP/1.1 502 Bad Gateway\r\n\r\n');
        client.destroy();
        return;
      }

      console.log(`${host} -> ${addresses[0]}:${port}`);

      const remote = net.createConnection(port, addresses[0], () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        remote.pipe(client);
        client.pipe(remote);
      });

      remote.on('error', (e) => {
        console.error(`Remote error for ${host}:`, e.message);
        client.destroy();
      });
    });
  };

  client.on('data', onData);
  client.on('error', () => {});
});

server.listen(8877, '127.0.0.1', () => {
  console.log('DNS proxy ready on 127.0.0.1:8877 — using 8.8.8.8 / 1.1.1.1');
});
