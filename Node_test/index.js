const http = require("http");
const server = http.createServer((req, res) => {
  res.writeHead(200, {
    "Content-Type": "text/html; charset=utf8",
  });
  // também podemos passar dados para o método end()
  res.end("<h1>Hello, World!</h1>", "utf8");
});

server.listen(3000);
