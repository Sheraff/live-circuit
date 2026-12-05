#!/usr/bin/env python3
"""Dev server for the viewer: serves web/ and lets the page drop PNG captures into renders/.

    python3 tools/serve.py [port=8786]

(The viewer itself is fully static: `python3 -m http.server 8786 -d web` works just as well;
 the only extra here is POST /__save/<name>.png used for the comparison screenshots.)
"""
import http.server
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB, RENDERS = os.path.join(ROOT, "web"), os.path.join(ROOT, "renders")


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=WEB, **k)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_POST(self):
        m = re.fullmatch(r"/__save/([A-Za-z0-9_\-]+\.png)", self.path)
        if not m:
            self.send_error(404)
            return
        data = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        os.makedirs(RENDERS, exist_ok=True)
        with open(os.path.join(RENDERS, m.group(1)), "wb") as f:
            f.write(data)
        self.send_response(204)
        self.end_headers()

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8786
    http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
