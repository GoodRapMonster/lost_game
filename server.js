"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const files = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/style.css", ["style.css", "text/css; charset=utf-8"]],
  ["/config.js", ["config.js", "text/javascript; charset=utf-8"]],
  ["/game.js", ["game.js", "text/javascript; charset=utf-8"]],
  ["/assets/knight_mc.png", [path.join("assets", "knight_mc.png"), "image/png"]],
  ["/assets/boss.png", [path.join("assets", "boss.png"), "image/png"]]
]);

http.createServer((request, response) => {
  const file = files.get(new URL(request.url, "http://localhost").pathname);
  if (!file) {
    response.writeHead(404);
    response.end("Not found");
    return;
  }
  fs.readFile(path.join(__dirname, file[0]), (error, data) => {
    if (error) {
      console.error(`Could not read ${file[0]}:`, error);
      response.writeHead(500);
      response.end("Could not read game file");
      return;
    }
    response.writeHead(200, { "Content-Type": file[1], "Cache-Control": "no-store" });
    response.end(data);
  });
}).listen(4173, "127.0.0.1", () => console.log("Open http://127.0.0.1:4173"));
