"""No login, model calls, or listening sockets. Run from the project root with:
python3 -B -m unittest discover -s tests -p test_server.py
"""
from io import BytesIO
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import threading
import time
import unittest
from unittest.mock import MagicMock, patch

import server


def request(path, body=None, **overrides):
    headers = {"Host": server.ADDRESS}
    if body is not None:
        payload = json.dumps(body).encode()
        headers.update({"Content-Type": "application/json", "Origin": server.ORIGIN,
                        "X-Notebook-Token": server.TOKEN, "Content-Length": len(payload)})
    else:
        payload = b""
    headers.update(overrides)
    raw = ("POST" if body is not None else "GET") + " " + path + " HTTP/1.1\r\n"
    raw += "".join(f"{k}: {v}\r\n" for k, v in headers.items() if v is not None)
    stream = BytesIO()

    class FakeSocket:
        def settimeout(self, timeout):
            pass

        def makefile(self, mode, *args):
            return BytesIO((raw + "\r\n").encode() + payload)

        def sendall(self, data):
            stream.write(data)

    server.Handler(FakeSocket(), ("127.0.0.1", 42), None)
    head, data = stream.getvalue().split(b"\r\n\r\n", 1)
    return int(head.split()[1]), json.loads(data)


class NotebookTests(unittest.TestCase):
    def setUp(self):
        work = TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.cli = Path(work.name) / "codex"
        self.install()
        mock = patch.object(server, "CODEX", str(self.cli))
        mock.start()
        self.addCleanup(mock.stop)

    def install(self, login="Logged in using ChatGPT", code=0):
        self.cli.write_text(f"""#!/bin/sh
if [ "$1 $2" = 'login status' ]; then
  echo '{login}' >&2
  exit {code}
fi
if [ "$1" = 'login' ]; then exit 0; fi
case "$*" in
    *'--ignore-user-config'*'--ephemeral'*'forced_login_method="chatgpt"'*'--disable shell_tool'*' -') ;;
    *) exit 1 ;;
esac
read -r line
if [ "$line" = 'wait' ]; then exec /bin/sleep 15; fi
if [ "$line" != 'test' ] || [ -n "$OPENAI_API_KEY$CODEX_API_KEY" ]; then exit 1; fi
echo '{{"type":"item.completed","item":{{"type":"agent_message","text":"passed"}}}}'
echo '{{"type":"turn.completed"}}'
""")
        self.cli.chmod(0o700)

    def test_login_gate_before_every_generation(self):
        self.assertTrue(request("/api/status")[1]["ready"])
        self.assertEqual(request("/api/login", {}), (200, {"started": False, "ready": True}))
        self.assertEqual(request("/api/ask", {"prompt": "test"}), (200, {"answer": "passed"}))
        self.install("Logged in using an API key: sk-EXAMPLE")
        self.assertEqual(request("/api/ask", {"prompt": "test"})[0], 401)
        self.assertEqual(request("/api/login", {})[0], 409)
        self.assertNotIn("sk-EXAMPLE", str(request("/api/status")))
        self.install("Not logged in", 1)
        self.assertTrue(request("/api/status")[1]["canLogin"])
        self.assertEqual(request("/api/login", {}), (200, {"started": True}))

    def test_request_boundaries(self):
        for fields in [{"Host": "example.org"}, {"Origin": "null"}, {"Origin": None},
                       {"X-Notebook-Token": None}, {"X-Notebook-Token": "wrong"},
                       {"Sec-Fetch-Site": "cross-site"}]:
            self.assertEqual(request("/api/ask", {"prompt": "test"}, **fields)[0], 403)
        self.assertEqual(request("/api/status", Origin="https://example.org")[0], 403)
        self.assertEqual(request("/server.py")[0], 404)
        self.assertEqual(request("/api/ask", {"prompt": "x" * 100_001})[0], 413)
        for bad in [[], {"prompt": 1}, {"prompt": " "}, {"id": [], "prompt": "a"}]:
            self.assertEqual(request("/api/ask", bad)[0], 400)

    def test_stop_only_matching_id(self):
        results = []
        thread = threading.Thread(target=lambda: results.append(server.ask("foo", "wait")))
        thread.start()
        try:
            for _ in range(150):
                with server.lock:
                    if server.active and server.active["proc"]:
                        break
                time.sleep(0.01)
            self.assertEqual(request("/api/ask", {"prompt": "test"})[0], 409)
            self.assertFalse(request("/api/stop", {"id": "bar"})[1]["stopped"])
            self.assertTrue(request("/api/stop", {"id": "foo"})[1]["stopped"])
        finally:
            server.stop("foo")
            thread.join(timeout=2)
        self.assertEqual(results[0][0], 409)
        self.assertIsNone(server.active)

    def test_no_logs_returned(self):
        self.assertEqual(server.parse_result(1, b"", b"usage limit")[0], 429)
        self.assertNotIn("SECRET", str(server.parse_result(1, b"", b"SECRET")))
        data = b'{"type":"item.completed","item":{"type":"command_execution"}}\n'
        self.assertEqual(server.parse_result(0, data, b"")[0], 502)

    def test_source_only_public_https(self):
        for url in ["http://example.org", "file:///a.pdf", "https://localhost",
                    "https://127.0.0.1", "https://[::1]", "https://example.org:444/",
                    "https://x:y@example.org", "https://example.org/\r\nHeader: a"]:
            self.assertEqual(request("/api/source", {"url": url})[0], 400)
        with patch("socket.getaddrinfo") as resolve, patch("socket.socket") as connect:
            for address in ("127.0.0.1", "10.0.0.1", "169.254.169.254", "100.64.0.1",
                            "192.168.1.1", "224.0.0.1", "0.0.0.0", "172.16.10.1"):
                resolve.return_value = [(2, 1, 6, "", ("1.1.1.1", 443)),
                                        (2, 1, 6, "", (address, 443))]
                self.assertEqual(server.source("https://example.org/")[0], 400)
            connect.assert_not_called()

    def test_source_pins_ip_and_validates_tls_hostname(self):
        conn = server.PublicHTTPS("example.org", 443)
        self.assertTrue(conn._context.check_hostname)
        with patch("socket.getaddrinfo") as resolve, patch("socket.socket") as network, \
                patch.object(conn._context, "wrap_socket") as tls:
            resolve.return_value = [(2, 1, 6, "", ("1.1.1.1", 443))]
            conn.connect()
            resolve.assert_called_once()
            sock = network.return_value.__enter__.return_value
            sock.connect.assert_called_once_with(("1.1.1.1", 443))
            tls.assert_called_once_with(sock, server_hostname="example.org")
            conn.close()

    @patch.object(server, "PublicHTTPS")
    def test_source_redirects_types_and_size(self, client):
        def response(content):
            sock = MagicMock()
            sock.makefile.return_value = BytesIO(b"HTTP/1.1 " + content)
            reply = server.http.client.HTTPResponse(sock)
            reply.begin()
            return reply

        receive = client.return_value.getresponse
        url = "https://example.org/library"
        receive.side_effect = [
            response(b"302 Found\r\nLocation: https://127.0.0.1/\r\n\r\n"),
            response(b"302 Found\r\nLocation: /paper\r\n\r\n"),
            response(b"200 OK\r\nContent-Type: application/pdf\r\n\r\n%PDF-1.4"),
            response(b"200 OK\r\nContent-Type: text/html\r\nContent-Length: 9900000\r\n\r\n"),
            response(b"200 OK\r\nContent-Type: image/png\r\n\r\nimage"),
        ]
        self.assertEqual(server.source(url)[0], 400)
        self.assertEqual(receive.call_count, 1)
        code, data = request("/api/source", {"url": url})
        self.assertEqual((code, data["name"], data["url"]), (200, "paper.pdf", "https://example.org/paper"))
        self.assertEqual(server.base64.b64decode(data["data"]), b"%PDF-1.4")
        self.assertIn("8 MB", server.source(url)[1]["error"])
        self.assertEqual(server.source(url)[0], 400)


if __name__ == "__main__":
    unittest.main()
