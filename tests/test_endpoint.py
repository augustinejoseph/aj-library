import io
import json
import hmac
import hashlib
import time
import os
import unittest
from unittest.mock import Mock, patch
from api.extract import handler, config


class EndpointTests(unittest.TestCase):
    def call(self, signature=None, stamp=None, error=None):
        body = b'{"action":"inspect"}'
        stamp = str(int(time.time())) if stamp is None else stamp
        request = Mock()
        request.headers = {
            "Content-Length": str(len(body)),
            "X-AJ-Time": stamp,
            "X-AJ-Signature": signature or "",
        }
        request.rfile = io.BytesIO(body)
        request.wfile = io.BytesIO()
        with (
            patch("api.extract.config", return_value={"AUTH_SECRET": "s" * 32}),
            patch("api.extract.execute", return_value={"ok": True}) as execute,
        ):
            execute.side_effect = error
            handler.do_POST(request)
            return request, execute

    def test_unsigned_request_never_extracts(self):
        request, execute = self.call()
        request.send_response.assert_called_with(401)
        execute.assert_not_called()

    def test_signed_request_and_expiry(self):
        stamp = str(int(time.time()))
        signature = hmac.new(
            b"s" * 32,
            b"aj-library-extractor:" + stamp.encode() + b"." + b'{"action":"inspect"}',
            hashlib.sha256,
        ).hexdigest()
        request, execute = self.call(signature, stamp)
        request.send_response.assert_called_with(200)
        execute.assert_called_once()
        request, execute = self.call(signature, "0")
        request.send_response.assert_called_with(401)
        execute.assert_not_called()

    def test_invalid_books_are_permanent_but_transient_errors_retry(self):
        stamp = str(int(time.time()))
        signature = hmac.new(
            b"s" * 32,
            b"aj-library-extractor:" + stamp.encode() + b"." + b'{"action":"inspect"}',
            hashlib.sha256,
        ).hexdigest()
        for error, status in [
            (ValueError("Invalid file"), 422),
            (ConnectionError("Offline"), 503),
        ]:
            request, _ = self.call(signature, stamp, error)
            request.send_response.assert_called_with(status)


class ConfigTests(unittest.TestCase):
    def test_matches_health_config_wrappers_and_explicit_overrides(self):
        data = json.dumps(
            {"AUTH_SECRET": "json-secret", "ALLOWED_EMAIL": "owner@example.com"}
        )
        for raw in [
            data,
            "'" + data + "'",
            "APP_CONFIG='" + data + "'",
            json.dumps(data),
        ]:
            with patch.dict(
                os.environ, {"APP_CONFIG": raw, "AUTH_SECRET": "explicit"}, clear=True
            ):
                result = config()
                self.assertEqual(result["AUTH_SECRET"], "explicit")
                self.assertEqual(result["ALLOWED_EMAIL"], "owner@example.com")

    def test_malformed_config_does_not_disclose_values(self):
        with patch.dict(
            os.environ, {"APP_CONFIG": '{"AUTH_SECRET":"private-value",}'}, clear=True
        ):
            with self.assertRaises(ValueError) as error:
                config()
            self.assertNotIn("private-value", str(error.exception))
