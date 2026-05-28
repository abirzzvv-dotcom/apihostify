import dgram from 'dgram';

const UPSTREAM_DNS = '8.8.8.8';
const UPSTREAM_PORT = 53;
const LISTEN_PORT = 53;

const pending = new Map();

const upstream = dgram.createSocket('udp4');
const server = dgram.createSocket('udp6');

upstream.on('message', (msg) => {
  const id = msg.readUInt16BE(0);
  const client = pending.get(id);
  if (client) {
    server.send(msg, 0, msg.length, client.port, client.address);
    pending.delete(id);
  }
});

upstream.on('error', (err) => {
  console.error('Upstream error:', err.message);
});

server.on('message', (msg, rinfo) => {
  const id = msg.readUInt16BE(0);
  pending.set(id, rinfo);
  upstream.send(msg, 0, msg.length, UPSTREAM_PORT, UPSTREAM_DNS);
});

server.on('error', (err) => {
  if (err.code === 'EACCES') {
    console.error('ERROR: Cannot bind to port 53 — need root.');
    console.error('Your Android does not allow unprivileged apps to bind port 53.');
    process.exit(1);
  }
  console.error('DNS server error:', err.message);
  process.exit(1);
});

server.bind(LISTEN_PORT, '::1', () => {
  console.log(`DNS server ready on [::1]:53 — forwarding to ${UPSTREAM_DNS}`);
  console.log('You can now run ngrok normally.');
});
