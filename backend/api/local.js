const http = require('http');
const handler = require('./index');

const PORT = process.env.PORT || 4000;
http.createServer(handler).listen(PORT, () => {
  console.log(`ReloGlobal OS running at http://localhost:${PORT}`);
});