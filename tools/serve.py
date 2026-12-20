"""Dev server for the editor: http://localhost:8790. Tells the browser to cache nothing, so a reload always gets every file
as it is now (with plain http.server, an old index.html could run with a new app.js)."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        if self.path.split('?')[0].endswith(('/', '.html')):   # copies kept from before no-store: the browser wouldn't ask for those again
            self.send_header('Clear-Site-Data', '"cache"')
        super().end_headers()


if __name__ == '__main__':
    root = Path(__file__).resolve().parent.parent
    print('http://localhost:8790')
    ThreadingHTTPServer(('127.0.0.1', 8790), partial(Handler, directory=str(root))).serve_forever()
