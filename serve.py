"""Local dev server: serves the static app and the /api/chat proxy (same code as the Vercel function).
Usage:  GEMINI_API_KEY=your_key python3 serve.py   then open http://localhost:8000"""
import http.server, os, sys, importlib.util
ROOT = os.path.dirname(os.path.abspath(__file__))
# Load a local .env (gitignored) so the key never lives in source code or the browser.
_env = os.path.join(ROOT, '.env')
if os.path.exists(_env):
    for _l in open(_env):
        _l = _l.strip()
        if _l and not _l.startswith('#') and '=' in _l:
            _k, _v = _l.split('=', 1); os.environ.setdefault(_k.strip(), _v.strip())
spec = importlib.util.spec_from_file_location('chat', os.path.join(ROOT, 'api', 'chat.py')); chat = importlib.util.module_from_spec(spec); spec.loader.exec_module(chat)
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=ROOT, **k)
    def do_POST(self):
        if self.path.startswith('/api/chat'): return chat.handler.do_POST(self)
        self.send_error(404)
    _send = chat.handler._send
port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
print(f'Growth Center on http://localhost:{port}  (AI key on server: {"yes" if os.environ.get("GEMINI_API_KEY") else "no — paste one in Copilot settings"})')
http.server.ThreadingHTTPServer(('127.0.0.1', port), H).serve_forever()
