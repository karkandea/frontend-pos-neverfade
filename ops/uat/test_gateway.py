import http.client
import json
import tempfile
import threading
import time
import unittest
from pathlib import Path
from gateway import Gateway, MODES, PATH, hash_code


class TestGateway(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "config.json"
        self.code = "synthetic-code-not-for-deployment"
        self.data = {
            "salt": "11" * 16,
            "accessCodeHash": hash_code(self.code, "11" * 16),
            "expiresAt": time.time() + 3600,
            "tenants": [{"mode": mode, "username": "uat-" + mode.replace("_", "-"), "password": "synthetic-password-123"} for mode in MODES],
        }
        self.save()
        self.server = Gateway(("127.0.0.1", 0), self.path)
        self.server.origin = "https://uat.example.invalid"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def save(self):
        self.path.write_text(json.dumps(self.data))
        self.path.chmod(0o600)

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()
        self.tmp.cleanup()

    def request(self, method, code=None, origin="https://uat.example.invalid", ip="192.0.2.2"):
        c = http.client.HTTPConnection("127.0.0.1", self.server.server_port)
        c.request(method, PATH, json.dumps({"accessCode": code}) if code is not None else None,
                  {"Content-Type": "application/json", "Origin": origin, "X-Real-IP": ip})
        r = c.getresponse()
        result = (r.status, r.getheader("Cache-Control"), json.loads(r.read()))
        c.close()
        return result

    def test_gate(self):
        self.assertEqual(self.request("GET")[0], 405)
        self.assertEqual(self.request("POST", self.code, origin="https://other.example.invalid")[0], 403)
        bad = self.request("POST", "incorrect")
        self.assertEqual(bad[0], 403)
        self.assertNotIn("tenants", bad[2])
        good = self.request("POST", self.code)
        self.assertEqual(good[0], 200)
        self.assertIn("no-store", good[1])
        self.assertEqual(len(good[2]["tenants"]), 5)

    def test_limits_and_expiry(self):
        for _ in range(5):
            self.assertEqual(self.request("POST", "incorrect")[0], 403)
        self.assertEqual(self.request("POST", self.code)[0], 429)
        self.data["expiresAt"] = time.time() - 1
        self.save()
        self.assertEqual(self.request("POST", self.code, ip="192.0.2.3")[0], 403)

    def test_non_uat_username_fails_closed(self):
        self.data["tenants"][0]["username"] = "merchant-owner"
        self.save()
        self.assertEqual(self.request("POST", self.code)[0], 503)


if __name__ == "__main__":
    unittest.main()
