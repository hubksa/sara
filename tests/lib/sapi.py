"""Minimal Supabase HTTP helpers for Python e2e tests (stdlib only)."""
import json, urllib.request, urllib.error, urllib.parse
from env import load_env

ENV = load_env()
URL, KEY = ENV["SUPABASE_URL"], ENV["SUPABASE_PUBLISHABLE_KEY"]
QA_USER = "qa_helper"
TEST_PREFIX = "اختبار-"


def _call(method, path, jwt=None, body=None, extra=None):
    h = {"apikey": KEY, "Content-Type": "application/json", **(extra or {})}
    if jwt:
        h["Authorization"] = "Bearer " + jwt
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(URL + path, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            t = r.read().decode()
            return r.status, (json.loads(t) if t else None)
    except urllib.error.HTTPError as e:
        t = e.read().decode()
        try:
            return e.code, json.loads(t)
        except ValueError:
            return e.code, t


def sign_in(email, password):
    s, b = _call("POST", "/auth/v1/token?grant_type=password", body={"email": email, "password": password})
    return b["access_token"] if s == 200 else None


def admin_token():
    t = sign_in(ENV["SARA_ADMIN_EMAIL"], ENV["SARA_ADMIN_PASSWORD"])
    assert t, "admin sign-in failed"
    return t


def rpc(jwt, fn, args):
    return _call("POST", "/rest/v1/rpc/" + fn, jwt, args)


def rest(jwt, method, path, body=None):
    return _call(method, "/rest/v1/" + path, jwt, body, {"Prefer": "return=representation"})


def fn(jwt, name, body):
    return _call("POST", "/functions/v1/" + name, jwt, body)


def create_invite(jwt, name):
    s, b = rest(jwt, "POST", "invitations", {"name": name})
    assert s == 201, (s, b)
    return b[0]


def get_invite(jwt, inv_id):
    s, b = rest(jwt, "GET", f"invitations?id=eq.{inv_id}&select=*")
    return b[0] if b else None


def cleanup(jwt):
    rest(jwt, "DELETE", "invitations?name=like." + urllib.parse.quote(TEST_PREFIX + "*"))


def qa_id(jwt):
    s, b = rest(jwt, "GET", f"staff?username=eq.{QA_USER}&select=user_id")
    return b[0]["user_id"]


def set_qa_active(jwt, active):
    s, b = fn(jwt, "manage-staff", {"action": "set_active", "user_id": qa_id(jwt), "active": active})
    assert s == 200, (s, b)
