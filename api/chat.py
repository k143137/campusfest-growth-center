"""Vercel Python serverless proxy for the AI copilot.
Keeps GEMINI_API_KEY server-side. The browser runs all tools against live data and sends the
Gemini-format conversation here; this function only forwards it to Google and returns the reply."""
from http.server import BaseHTTPRequestHandler
import json, os, re, urllib.request, urllib.error

ALLOWED_MODEL = re.compile(r'^gemini-[a-z0-9.\-]+$')

class handler(BaseHTTPRequestHandler):
    def _send(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        key = os.environ.get('GEMINI_API_KEY', '')
        if not key:
            return self._send(500, {'error': {'message': 'Server has no GEMINI_API_KEY. Add one in Vercel env vars, or paste a key in the Copilot settings.'}})
        try:
            n = int(self.headers.get('Content-Length', '0'))
            if n > 2_000_000:
                return self._send(413, {'error': {'message': 'Request too large'}})
            req = json.loads(self.rfile.read(n) or b'{}')
            model = req.get('model') or os.environ.get('GEMINI_MODEL', 'gemini-3.5-flash-lite')
            if not ALLOWED_MODEL.match(model):
                return self._send(400, {'error': {'message': 'Invalid model name'}})
            payload = json.dumps(req.get('payload') or {}).encode()
            url = f'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent'
            r = urllib.request.Request(url, data=payload, headers={'Content-Type': 'application/json', 'x-goog-api-key': key}, method='POST')
            with urllib.request.urlopen(r, timeout=110) as resp:
                return self._send(200, json.loads(resp.read()))
        except urllib.error.HTTPError as e:
            try:
                return self._send(e.code, json.loads(e.read()))
            except Exception:
                return self._send(e.code, {'error': {'message': str(e)}})
        except Exception as e:
            return self._send(500, {'error': {'message': str(e)}})
