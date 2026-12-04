import io
import json
import hmac
import hashlib
import time
import unittest
from unittest.mock import Mock, patch
from api.extract import handler


class EndpointTests(unittest.TestCase):
    def call(self, signature=None, stamp=None):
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
            patch("api.extract.config", return_value={"EXTRACTOR_SECRET": "s" * 32}),
            patch("api.extract.execute", return_value={"ok": True}) as execute,
        ):
            handler.do_POST(request)
            return request, execute

    def test_unsigned_request_never_extracts(self):
        request, execute = self.call()
        request.send_response.assert_called_with(401)
        execute.assert_not_called()

    def test_signed_request_and_expiry(self):
        stamp = str(int(time.time()))
        signature = hmac.new(
            b"s" * 32, stamp.encode() + b"." + b'{"action":"inspect"}', hashlib.sha256
        ).hexdigest()
        request, execute = self.call(signature, stamp)
        request.send_response.assert_called_with(200)
        execute.assert_called_once()
        request, execute = self.call(signature, "0")
        request.send_response.assert_called_with(401)
        execute.assert_not_called()
