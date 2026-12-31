"""Offline provider contracts. Run python3 -B -m unittest discover -s tests -p test_providers.py"""
import json
import os
import socket
import threading
import unittest
from unittest.mock import patch

import server

if __package__:
    from .test_server import request
else:
    from test_server import request

providers = server.providers
# Independent expectations for the wire format. No credential is taken from the host.
CASES = {
    "openai": ("api.openai.com", "/v1", "/responses", "OPENAI_API_KEY"),
    "anthropic": ("api.anthropic.com", "/v1", "/messages", "ANTHROPIC_API_KEY"),
    "gemini": ("generativelanguage.googleapis.com", "/v1beta/openai", "/chat/completions", "GEMINI_API_KEY"),
    "deepseek": ("api.deepseek.com", "", "/chat/completions", "DEEPSEEK_API_KEY"),
    "ollama": ("127.0.0.1", "/v1", "/chat/completions", None),
    "custom": ("proxy.example", "/service/v1", "/chat/completions", "NOTEBOOK_API_KEY"),
}
FAKE_KEYS = {key: "fixture-secret-" + name for name, (*_, key) in CASES.items() if key}
BASE = "https://proxy.example/service/v1/"
MODEL = "example/test-model:8b"
PROMPT = "仅根据材料回答提问。"
REPLY = "简短回答 [1]"


def response_for(name):
    if name == "openai":
        return {"status": "completed", "output": [
            {"type": "reasoning", "summary": []},
            {"type": "message", "content": [{"type": "output_text", "text": REPLY}]},
        ]}
    if name == "anthropic":
        return {"stop_reason": "end_turn", "content": [
            {"type": "thinking", "thinking": "not the answer"},
            {"type": "text", "text": REPLY},
        ]}
    return {"choices": [{"finish_reason": "stop", "message": {"content": REPLY}}]}


class ProviderTests(unittest.TestCase):
    def setUp(self):
        def start(patcher):
            self.addCleanup(patcher.stop)
            return patcher.start()

        start(patch.dict(os.environ, {**FAKE_KEYS, "NOTEBOOK_API_BASE": BASE}, clear=True))
        start(patch("socket.getaddrinfo", side_effect=AssertionError("Unexpected DNS lookup")))
        start(patch("socket.create_connection", side_effect=AssertionError("Unexpected network call")))
        self.tls = start(patch.object(providers.http.client, "HTTPSConnection"))
        self.local = start(patch.object(providers.http.client, "HTTPConnection"))
        self.login = start(patch.object(server, "status", return_value={"ready": False, "reason": "未登录"}))
        self.cli = start(patch.object(server.subprocess, "Popen", side_effect=AssertionError("Unexpected CLI")))

    def prepare(self, name, response, status=200):
        client, other = (self.local, self.tls) if name == "ollama" else (self.tls, self.local)
        self.local.reset_mock()
        self.tls.reset_mock()
        conn = client.return_value
        resp = conn.getresponse.return_value.__enter__.return_value
        resp.status = status
        resp.read.return_value = response if isinstance(response, bytes) else json.dumps(response).encode()
        return client, other

    def check_request(self, clients, name, listing=False, key_override=None):
        expected, other = clients
        host, prefix, path, key_name = CASES[name]
        other.assert_not_called()
        expected.assert_called_once()
        self.assertEqual(expected.call_args.args[0], host)
        port = expected.call_args.kwargs.get("port")
        self.assertEqual(port, 11434 if name == "ollama" else None)
        conn = expected.return_value
        conn.request.assert_called_once()
        conn.close.assert_called_once()
        method, url, body, headers = conn.request.call_args.args
        self.assertEqual(method, "GET" if listing else "POST")
        self.assertEqual(url, prefix + ("/models" if listing else path))
        self.assertEqual(headers["Content-Type"], "application/json")
        key = key_override or FAKE_KEYS.get(key_name)
        if name == "anthropic":
            self.assertEqual(headers["x-api-key"], key)
            self.assertEqual(headers["anthropic-version"], "2023-06-01")
            self.assertNotIn("Authorization", headers)
        elif key:
            self.assertEqual(headers["Authorization"], "Bearer " + key)
            self.assertNotIn("x-api-key", headers)
        else:
            self.assertNotIn("Authorization", headers)
            self.assertNotIn("x-api-key", headers)
        for secret in FAKE_KEYS.values():
            if secret != key:
                self.assertNotIn(secret, str(headers))
        self.assertNotIn("fixture-secret", str((url, body)))
        if listing:
            self.assertIsNone(body)
            return
        payload = json.loads(body)
        self.assertEqual(payload["model"], MODEL)
        user = {"role": "user", "content": PROMPT}
        if name == "openai":
            self.assertIs(payload["store"], False)
            self.assertEqual(payload["input"], PROMPT)
            self.assertEqual(payload["instructions"], server.INSTRUCTION)
        elif name == "anthropic":
            self.assertEqual(payload["messages"], [user])
            self.assertEqual(payload["system"], server.INSTRUCTION)
            self.assertGreater(payload["max_tokens"], 0)
        else:
            self.assertIs(payload["stream"], False)
            self.assertEqual(payload["messages"], [{"role": "system", "content": server.INSTRUCTION}, user])

    @staticmethod
    def ask(name, **extra):
        return request("/api/ask", {"id": "test-provider", "prompt": PROMPT,
                                    "engine": {"provider": name, "model": MODEL, **extra}})

    def test_models_for_each_provider_are_sorted_filtered_and_deduplicated(self):
        for name in CASES:
            with self.subTest(provider=name):
                clients = self.prepare(name, {"data": [{"id": x} for x in
                    ["z", MODEL, "z", None, "not a model", "", "A", "x"*200]] + [None, {}]})
                self.assertEqual(request("/api/models", {"provider": name}),
                                 (200, {"models": ["A", MODEL, "z"]}))
                self.check_request(clients, name, listing=True)
        self.login.assert_not_called()

    def test_ask_and_authentication_for_each_provider(self):
        for name in CASES:
            with self.subTest(provider=name):
                clients = self.prepare(name, response_for(name))
                self.assertEqual(self.ask(name), (200, {"answer": REPLY}))
                self.check_request(clients, name)
                self.assertIsNone(server.active)
        self.login.assert_not_called()

    def test_browser_override_only_applies_to_this_call(self):
        given = "fixture-secret-override"
        for name in ("openai", "anthropic", "custom"):
            with self.subTest(provider=name):
                clients = self.prepare(name, response_for(name))
                self.assertEqual(self.ask(name, key=given), (200, {"answer": REPLY}))
                self.check_request(clients, name, key_override=given)
                clients = self.prepare(name, response_for(name))
                self.assertEqual(self.ask(name), (200, {"answer": REPLY}))
                self.check_request(clients, name)

    def test_status_reports_only_hosts_and_configuration(self):
        os.environ.pop("GEMINI_API_KEY")
        code, data = request("/api/status")
        self.assertEqual(code, 200)
        self.assertNotIn("fixture-secret", str(data))
        self.assertNotIn("/service/v1", str(data))
        self.assertEqual(set(data["providers"]), set(CASES))
        for name, entry in data["providers"].items():
            expected_host = CASES[name][0] + (":11434" if name == "ollama" else "")
            self.assertEqual(entry, {"configured": name != "gemini", "host": expected_host})
        self.local.assert_not_called()
        self.tls.assert_not_called()

    def test_wrong_provider_or_missing_key_never_uses_another_service(self):
        for name, (*_, key) in CASES.items():
            if not key:
                continue
            with self.subTest(provider=name), patch.dict(os.environ, {key: ""}):
                self.assertEqual(self.ask(name)[0], 400)
                self.assertEqual(request("/api/models", {"provider": name})[0], 400)
        for engine in (
            {"provider": "unknown"}, {"provider": "openai", "base": BASE},
            {"provider": "openai", "model": "model with spaces"},
            {"provider": "openai", "key": "fixture-secret\r\n"},
            {"provider": "ollama", "key": "fixture-secret"},
            {"provider": "codex", "key": "fixture-secret"},
            {"provider": "custom", "model": 5},
        ):
            with self.subTest(provider=engine["provider"]):
                code, result = request("/api/ask", {"prompt": PROMPT, "engine": {"model": MODEL, **engine}})
                self.assertEqual(code, 400)
                self.assertNotIn("fixture-secret", str(result))
        self.assertEqual(request("/api/models", {"provider": "codex", "key": "must-reject"})[0], 400)
        self.local.assert_not_called()
        self.tls.assert_not_called()
        self.login.assert_not_called()

    def test_codex_model_menu_reads_only_local_visible_ids(self):
        rows = [{"slug":"one","visibility":"list","secret":"omit"},
                {"slug":"hidden","visibility":"hide"}, {"slug":"bad id","visibility":"list"}]
        with patch.object(server, "CODEX", "test-cli"), patch.object(server.subprocess, "run") as cli:
            cli.return_value.stdout = json.dumps({"models":rows}).encode()
            self.assertEqual(request("/api/models", {"provider":"codex", "model":""}), (200,{"models":["one"]}))
            self.assertEqual(cli.call_args.args[0], ["test-cli", "debug", "models", "--bundled"])
        self.login.assert_not_called()
        self.local.assert_not_called()
        self.tls.assert_not_called()

    def test_custom_requires_local_https_setting(self):
        for base in ("", "file:///x", "http://proxy.example", "https://proxy.example:8443",
                     "https://proxy.example?key=fixture-secret", "https://proxy.example/x#fragment",
                     "https://name:fixture-secret@proxy.example", "https://proxy.example bad"):
            with self.subTest(), patch.dict(os.environ, {"NOTEBOOK_API_BASE": base}):
                self.assertNotIn("custom", providers.catalog()["providers"])
                self.assertEqual(self.ask("custom")[0], 400)
        self.local.assert_not_called()
        self.tls.assert_not_called()

    def test_rejected_origins_and_tokens_cannot_send_provider_requests(self):
        for headers in ({"Origin": "https://example.org"}, {"X-Notebook-Token": "not-the-token"}):
            self.assertEqual(request("/api/models", {"provider": "openai"}, **headers)[0], 403)
            self.assertEqual(request("/api/ask", {"engine": {"provider": "openai", "model": MODEL},
                                                  "prompt": PROMPT}, **headers)[0], 403)
        self.local.assert_not_called()
        self.tls.assert_not_called()

    def test_auth_failures_rate_limits_and_redirects_are_not_retried_or_exposed(self):
        for name in CASES:
            for status in (301, 307, 400, 401, 402, 403, 404, 429, 500):
                with self.subTest(provider=name, status=status):
                    client, other = self.prepare(name, {"error": "fixture-secret-debug"}, status)
                    code, data = self.ask(name)
                    self.assertEqual(code, 502)
                    self.assertIn(str(status), data["error"])
                    self.assertNotIn("fixture-secret", str(data))
                    client.assert_called_once()
                    client.return_value.request.assert_called_once()
                    client.return_value.close.assert_called_once()
                    other.assert_not_called()
                    self.assertIsNone(server.active)
        self.login.assert_not_called()

    def test_empty_malformed_incomplete_and_oversized_replies_are_not_answers(self):
        partial = response_for("openai")
        partial["output"][1]["status"] = "incomplete"
        failures = [
            ("anthropic", b"invalid json fixture-secret"),
            ("openai", {**response_for("openai"), "status": "incomplete"}),
            ("openai", partial),
            ("openai", {**response_for("openai"), "incomplete_details": {"reason": "max_output_tokens"}}),
            ("ollama", {"choices": []}),
            ("gemini", {"choices": [{"message": {"content": "  "}}]}),
            ("custom", {**response_for("custom"), "error": "fixture-secret"}),
            ("deepseek", b"x"*(providers.MAX_RESPONSE+1)),
        ]
        for name, response in failures:
            with self.subTest(provider=name):
                self.prepare(name, response)
                code, data = self.ask(name)
                self.assertEqual(code, 502)
                self.assertEqual(set(data), {"error"})
                self.assertNotIn("fixture-secret", str(data))
                self.assertIsNone(server.active)
        self.login.assert_not_called()

    def test_unfinished_turns_with_partial_text_cannot_be_saved_as_answers(self):
        blocked = {
            "anthropic": ("max_tokens", "pause_turn", "tool_use", "model_context_window_exceeded", None),
            "openai": ("cancelled", "queued", "in_progress", "failed", None),
            "deepseek": ("length", "insufficient_system_resource"),
            "gemini": ("content_filter", "MAX_TOKENS", "SAFETY"),
            "ollama": ("length", "tool_calls"),
            "custom": ("length", "function_call", None),
        }
        for name, reasons in blocked.items():
            for reason in reasons:
                with self.subTest(provider=name, reason=reason):
                    reply = response_for(name)
                    if name == "anthropic":
                        reply["stop_reason"] = reason
                    elif name == "openai":
                        reply["status"] = reason
                    else:
                        reply["choices"][0]["finish_reason"] = reason
                    client, other = self.prepare(name, reply)
                    code, data = self.ask(name)
                    self.assertEqual(code, 502)
                    self.assertEqual(set(data), {"error"})
                    self.assertNotIn(REPLY, data["error"])
                    client.return_value.request.assert_called_once()
                    client.return_value.close.assert_called_once()
                    other.assert_not_called()
        self.login.assert_not_called()

    def test_compatible_completion_markers_and_unmarked_text(self):
        for name, marker in (("anthropic", "stop_sequence"), ("gemini", "STOP"),
                             ("ollama", "eos_token"), ("custom", None)):
            with self.subTest(provider=name, marker=marker):
                reply = response_for(name)
                if name == "anthropic":
                    reply["stop_reason"] = marker
                elif marker is None:
                    del reply["choices"][0]["finish_reason"]
                else:
                    reply["choices"][0]["finish_reason"] = marker
                self.prepare(name, reply)
                self.assertEqual(self.ask(name), (200, {"answer": REPLY}))

    def test_transport_failures_do_not_echo_server_diagnostics_or_retry(self):
        for name in ("ollama", "custom"):
            with self.subTest(provider=name):
                client, other = self.prepare(name, {})
                client.return_value.request.side_effect = OSError("fixture-secret-invalid")
                code, data = self.ask(name)
                self.assertEqual(code, 502)
                self.assertNotIn("fixture-secret", str(data))
                other.assert_not_called()
                client.return_value.request.assert_called_once()
                client.return_value.close.assert_called_once()
                self.assertIsNone(server.active)
        self.login.assert_not_called()

    def test_stop_only_matching_request_and_discard_late_response(self):
        client, other = self.prepare("custom", response_for("custom"))
        conn = client.return_value
        started = threading.Event()
        release = threading.Event()

        def pending(*args):
            started.set()
            if not release.wait(3):
                raise TimeoutError

        conn.request.side_effect = pending
        results = []
        thread = threading.Thread(target=lambda: results.append(self.ask("custom")))
        thread.start()
        try:
            self.assertTrue(started.wait(2))
            self.assertEqual(self.ask("ollama")[0], 409)
            self.assertEqual(request("/api/stop", {"id": "other"}), (200, {"stopped": False}))
            conn.sock.shutdown.assert_not_called()
            self.assertEqual(request("/api/stop", {"id": "test-provider"}), (200, {"stopped": True}))
            conn.sock.shutdown.assert_called_once_with(socket.SHUT_RDWR)
        finally:
            release.set()
            thread.join(3)
        self.assertFalse(thread.is_alive())
        self.assertEqual(results, [(409, {"error": "已停止生成。"})])
        self.assertIsNone(server.active)
        other.assert_not_called()
        conn.close.assert_called_once()

    def test_codex_does_not_fall_back_to_configured_api_keys(self):
        self.assertEqual(request("/api/ask", {"prompt": PROMPT})[0], 401)
        self.assertEqual(self.ask("codex")[0], 401)
        self.assertNotIn("OPENAI_API_KEY", server.ENV)
        self.assertTrue(set(FAKE_KEYS).isdisjoint(server.ENV))
        self.local.assert_not_called()
        self.tls.assert_not_called()
        self.cli.assert_not_called()


if __name__ == "__main__":
    unittest.main()
