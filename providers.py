"""One explicit text provider per request. No redirects or runtime credentials on disk."""
import http.client
import json
import os
import re
import socket
from urllib.parse import urlsplit

# Host URLs are fixed locally. The browser cannot redirect environment keys.
ROUTES = {
    "openai": ("https://api.openai.com/v1", "OPENAI_API_KEY", "responses"),
    "anthropic": ("https://api.anthropic.com/v1", "ANTHROPIC_API_KEY", "messages"),
    "deepseek": ("https://api.deepseek.com", "DEEPSEEK_API_KEY", "chat/completions"),
    "gemini": ("https://generativelanguage.googleapis.com/v1beta/openai", "GEMINI_API_KEY", "chat/completions"),
    "ollama": ("http://127.0.0.1:11434/v1", "", "chat/completions"),
}
MODEL = re.compile(r"[a-zA-Z0-9_][a-zA-Z0-9_./:+@-]{0,189}")
MAX_RESPONSE = 8_000_000


def routes():
    result = dict(ROUTES)
    # Optional, operator-defined endpoint. No use of another vendor's key.
    base = os.environ.get("NOTEBOOK_API_BASE", "").strip().rstrip("/")
    if base and base.isascii() and not re.search(r'[\s\\?#@]', base):
        try:
            url = urlsplit(base)
            if url.hostname and url.port in (None, 443) and url.scheme == "https":
                result["custom"] = (base, "NOTEBOOK_API_KEY", "chat/completions")
        except ValueError:
            pass
    return result


def catalog():
    return {"providers": {
        name: {"configured": not key or bool(os.environ.get(key)), "host": urlsplit(base).netloc}
        for name, (base, key, _) in routes().items()
    }}


def settings(options, listing=False):
    if not isinstance(options, dict) or set(options) - {"provider", "model", "key"}:
        raise ValueError("模型配置无效。")
    provider = options.get("provider", "codex")
    model = options.get("model", "")
    key = options.get("key", "")
    if not all(isinstance(v, str) for v in (provider, model, key)):
        raise ValueError("模型配置格式有误。")
    if model and not MODEL.fullmatch(model):
        raise ValueError("请输入合法的模型 ID。")
    if provider == "codex":
        if key or listing:
            raise ValueError("Codex 仅使用本机 ChatGPT 登录。")
        return provider, model, "", "", ""
    if provider not in routes():
        raise ValueError("未配置这个服务，请检查本机启动设置。")
    base, env_key, route = routes()[provider]
    if env_key:
        key = key or os.environ.get(env_key, "")
        if not re.fullmatch(r"[!-~]{1,4096}", key):
            raise ValueError("请填写该服务的 API Key，或配置对应的环境变量。")
    elif key:
        raise ValueError("本机 Ollama 不接收密钥。")
    if not listing and not model:
        raise ValueError("请选择或输入模型 ID。")
    return provider, model, key, base, route


def payload(route, model, prompt, instruction):
    if route == "responses":
        return dict(model=model, instructions=instruction, input=prompt, store=False)
    if route == "messages":
        return dict(model=model, system=instruction, max_tokens=8192,
                    messages=[dict(role="user", content=prompt)])
    return dict(model=model, stream=False, messages=[
        dict(role="system", content=instruction), dict(role="user", content=prompt)])


def extract(route, data):
    # A 2xx response can contain a partial answer. Accept compatible servers
    # that omit completion metadata, but reject an explicitly unfinished turn.
    if data.get("error"):
        return ""
    if route == "responses":
        if data.get("status", "completed") != "completed" or data.get("incomplete_details"):
            return ""
        messages = [item for item in data["output"] if item.get("type") == "message"]
        if any(item.get("status", "completed") != "completed" for item in messages):
            return ""
        return "\n".join(part["text"] for item in messages
                         for part in item["content"] if part.get("type") == "output_text")
    if route == "messages":
        if data.get("stop_reason", "end_turn") not in ("end_turn", "stop_sequence"):
            return ""
        return "\n".join(b["text"] for b in data["content"] if b.get("type") == "text")
    choice = data["choices"][0]
    reason = choice.get("finish_reason", "stop")
    if not isinstance(reason, str) or reason.lower() not in (
        "stop", "end_turn", "stop_sequence", "eos", "eos_token", "completed"
    ):
        return ""
    return choice["message"]["content"]


def cancel(job):
    conn = job.get("connection")
    if conn and conn.sock:
        try:
            conn.sock.shutdown(socket.SHUT_RDWR)
        except (OSError, AttributeError):
            pass


def invoke(config, prompt=None, instruction="", job=None):
    provider, model, key, base, route = config
    url = urlsplit(base)
    listing = prompt is None
    headers = {"Accept": "application/json", "Content-Type": "application/json"}
    if provider == "anthropic":
        headers.update({"anthropic-version": "2023-06-01", "x-api-key": key})
    elif key:
        headers["Authorization"] = "Bearer " + key
    body = None if listing else json.dumps(payload(route, model, prompt, instruction), ensure_ascii=False).encode()
    path = url.path + "/" + ("models" if listing else route)
    cls = http.client.HTTPConnection if provider == "ollama" else http.client.HTTPSConnection
    conn = cls(url.hostname, port=url.port, timeout=20 if listing else 175)
    if job is not None:
        job["connection"] = conn
    try:
        if job and job["stopped"]:
            return 409, {"error": "已停止生成。"}
        conn.request("GET" if listing else "POST", path, body, headers)
        with conn.getresponse() as resp:
            if not 200 <= resp.status < 300:
                message = {400: "模型或输入不兼容，可尝试缩短上下文或更换模型。", 401: "请检查所选服务的 API Key。",
                           402: "请检查 API 账户余额。", 403: "该 API Key 没有访问权限。",
                           404: "服务不支持此接口或找不到模型。", 429: "服务用量受限，请检查额度。"}
                return 502, {"error": f"模型服务返回 HTTP {resp.status}。" + message.get(resp.status, "请检查所选服务。")}
            raw = resp.read(MAX_RESPONSE+1)
            if len(raw) > MAX_RESPONSE:
                return 502, {"error": "模型服务返回内容过长。"}
            data = json.loads(raw)
        if listing:
            names = {row["id"] for row in data["data"] if isinstance(row, dict)
                     and isinstance(row.get("id"), str) and MODEL.fullmatch(row["id"])}
            return 200, {"models": sorted(names)[:2000]}
        answer = extract(route, data)
        if not isinstance(answer, str) or not answer.strip():
            return 502, {"error": "模型没有返回完整文本，请换用文本生成模型或减少资料。"}
        return 200, {"answer": answer.strip()}
    except (OSError, http.client.HTTPException):
        msg = "请确认本机 Ollama 正在运行，且已安装所选模型。" if provider == "ollama" else "请检查网络和服务地址。"
        return 502, {"error": "无法连接模型服务。" + msg}
    except (KeyError, IndexError, AttributeError, TypeError, ValueError, RecursionError):
        return 502, {"error": "服务响应格式不兼容，请检查模型或手动输入模型 ID。"}
    finally:
        conn.close()
        if job is not None:
            job.pop("connection", None)

