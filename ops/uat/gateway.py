"""Neverfade UAT-only credential gateway; run on loopback behind HTTPS Nginx.

The JSON config must be outside the repository and web root, mode 0600.
No real merchant credentials, access code, or config may be committed.
"""
import hashlib
import hmac
import json
import os
import re
import sys
import time
from collections import deque
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

MODES = {"general_retail", "fashion_retail", "food_beverage", "laundry", "salon_barbershop"}
PATH = "/__neverfade-uat/credentials"
WINDOW = 900
MAX_ATTEMPTS = 5
GLOBAL_ATTEMPTS = 80


def hash_code(code, salt):
    return hashlib.scrypt(code.encode(), salt=bytes.fromhex(salt), n=16384, r=8, p=1).hex()


def read_config(path):
    p = Path(path)
    if p.stat().st_mode & 0o077:
        raise ValueError("UAT config must not be accessible to group/other users")
    data = json.loads(p.read_text())
    tenants = data["tenants"]
    if len(tenants) != len(MODES) or {row["mode"] for row in tenants} != MODES:
        raise ValueError("Expected one account per UAT mode")
    for row in tenants:
        if not re.fullmatch(r"uat-[a-z0-9-]+(?:@example\.invalid)?", row["username"]) or not isinstance(row.get("password"), str) or len(row["password"]) < 16:
            raise ValueError("Only explicitly provisioned UAT usernames with strong passwords permitted")
        if set(row) - {"mode", "username", "email", "password"}:
            raise ValueError("Unexpected data in UAT config")
        if "email" in row and row["email"] != row["username"]:
            raise ValueError("Email is only a test username alias")
    if not re.fullmatch(r"[0-9a-f]{32}", data["salt"]) or not re.fullmatch(r"[0-9a-f]{128}", data["accessCodeHash"]):
        raise ValueError("Invalid access hash")
    if not isinstance(data["expiresAt"], (int, float)):
        raise ValueError("Invalid expiration")
    return data


class Gateway(HTTPServer):
    def __init__(self, address, config_path):
        super().__init__(address, Handler)
        self.config_path = config_path
        self.attempts = {}
        self.global_attempts = deque()
        read_config(config_path)

    def allow(self, ip):
        now = time.monotonic()
        while self.global_attempts and now - self.global_attempts[0] >= WINDOW:
            self.global_attempts.popleft()
        for key in list(self.attempts):
            if now - self.attempts[key][-1] >= WINDOW:
                del self.attempts[key]
        if len(self.global_attempts) >= GLOBAL_ATTEMPTS:
            return False
        rows = self.attempts.setdefault(ip, deque())
        while rows and now - rows[0] >= WINDOW:
            rows.popleft()
        if len(rows) >= MAX_ATTEMPTS:
            return False
        rows.append(now)
        self.global_attempts.append(now)
        return True


class Handler(BaseHTTPRequestHandler):
    server_version = "NeverfadeUAT"
    sys_version = ""

    def setup(self):
        super().setup()
        self.connection.settimeout(5)

    def log_message(self, *_):
        pass

    def respond(self, status, body):
        payload = json.dumps(body, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store, private, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self):
        self.respond(405 if self.path == PATH else 404, {"error": "unavailable"})

    def do_POST(self):
        if self.path != PATH:
            self.respond(404, {"error": "unavailable"})
            return
        if self.headers.get("Origin") != self.server.origin:
            self.respond(403, {"error": "denied"})
            return
        ip = self.headers.get("X-Real-IP", self.client_address[0])[:64]
        if not self.server.allow(ip):
            self.respond(429, {"error": "rate limited"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 1 <= length <= 1024 or self.headers.get("Content-Type", "").split(";")[0] != "application/json":
                raise ValueError
            payload = json.loads(self.rfile.read(length))
            code = payload.get("accessCode")
            if not isinstance(code, str) or not 1 <= len(code) <= 128:
                raise ValueError
        except (ValueError, AttributeError, OSError):
            self.respond(400, {"error": "invalid request"})
            return
        try:
            data = read_config(self.server.config_path)
            if time.time() >= data["expiresAt"] or not hmac.compare_digest(hash_code(code, data["salt"]), data["accessCodeHash"]):
                self.respond(403, {"error": "denied"})
                return
        except (ValueError, OSError, KeyError):
            self.respond(503, {"error": "unavailable"})
            return
        self.respond(200, {"tenants": data["tenants"]})


if __name__ == "__main__":
    gateway = Gateway(("127.0.0.1", int(os.environ["UAT_GATEWAY_PORT"])), sys.argv[1])
    gateway.origin = os.environ["UAT_GATEWAY_ORIGIN"]
    gateway.serve_forever()
