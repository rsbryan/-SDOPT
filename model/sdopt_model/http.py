"""
Shared HTTP access.

This Python install ships without a usable system CA bundle, so every request
goes through an SSL context built from certifi rather than silently falling
back to unverified connections.
"""

from __future__ import annotations

import ssl
import urllib.request

import certifi

DEFAULT_TIMEOUT_S = 300
_CONTEXT = ssl.create_default_context(cafile=certifi.where())


def get_text(url: str, timeout: float = DEFAULT_TIMEOUT_S) -> str:
    with urllib.request.urlopen(url, timeout=timeout, context=_CONTEXT) as response:
        return response.read().decode("utf-8", errors="replace")


def get_json(url: str, timeout: float = DEFAULT_TIMEOUT_S):
    import json

    return json.loads(get_text(url, timeout))
