"""Restrict search to the Blitz Firebase project and bound anonymous resource use."""
from collections import deque
import os
import hashlib
import hmac
import re
import threading
import time

import jwt
from flask import jsonify, request
from searx.webapp import app

PROJECT = os.environ.get('BLITZ_FIREBASE_PROJECT_ID', '')
KEYS = jwt.PyJWKClient(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com',
    cache_keys=True, lifespan=3600, timeout=5,
)
GITHUB_ISSUER = 'https://token.actions.githubusercontent.com'
GITHUB_AUDIENCE = 'blitz-searxng-bridge'
GITHUB_REPO = 'lucasaribeiroufu-afk/Blitz-Comercial-360-'
GITHUB_KEYS = jwt.PyJWKClient(GITHUB_ISSUER + '/.well-known/jwks', cache_keys=True, lifespan=3600, timeout=5)
LOCK = threading.Lock()

def bridge_subject(token):
    claims = jwt.decode(token, GITHUB_KEYS.get_signing_key_from_jwt(token).key,
                        algorithms=['RS256'], audience=GITHUB_AUDIENCE, issuer=GITHUB_ISSUER,
                        options={'require':['exp','iat','sub','aud','iss','repository_id','ref','workflow_ref','event_name']})
    if (str(claims['repository_id']) != '1370352654' or claims.get('repository') != GITHUB_REPO
        or claims['ref'] != 'refs/heads/main'
        or claims['workflow_ref'] != GITHUB_REPO + '/.github/workflows/gpt-bridge.yml@refs/heads/main'
        or claims['event_name'] not in ('push','workflow_dispatch')
        or not isinstance(claims['sub'], str)
        or len(claims['sub'].split(':')) != 4
        or claims['sub'].split(':')[0] != 'repo'
        or not claims['sub'].split(':')[1]
        or claims['sub'].split(':')[2:] != ['ref', claims['ref']]):
        raise jwt.InvalidTokenError('Unauthorized bridge identity')
    return 'github-bridge:1370352654'

REQUESTS = deque()
STAGE_DIGEST = os.environ.get('BLITZ_STAGE_SEARCH_SHA256', '')
STAGE_SUFFIXES = (
    '("solicitação de cotação" OR "pedido de cotação" OR "aviso de compra")',
    '("procuro fornecedor" OR "solicito orçamento" OR "chamada de fornecedores")',
)
def stage_identity(token):
    return (bool(re.fullmatch(r'[a-f0-9]{64}', STAGE_DIGEST))
        and bool(re.fullmatch(r'[a-f0-9]{64}', token))
        and hmac.compare_digest(hashlib.sha256(token.encode()).hexdigest(), STAGE_DIGEST))

def stage_query_allowed(query):
    # Exact templated public procurement search, not arbitrary queries or user lookups.
    match = re.fullmatch(r'"([\w .,/()%-]{1,120})"(?:(?: "([\w .,/()%-]{2,110})"))? (.+)', query)
    return bool(match and match[3] in STAGE_SUFFIXES and any(c.isalpha() for c in match[1]))



@app.before_request
def authorize_search():
    if request.path in ('/', '/health') and request.method == 'GET':
        return jsonify(service='blitz-searxng', ready=bool(PROJECT), authenticated_search=True)
    if request.path != '/search' or request.method != 'GET':
        return jsonify(error='Route unavailable'), 404
    if not PROJECT:
        return jsonify(error='Firebase project configuration required'), 503
    token = request.headers.get('Authorization', '').removeprefix('Bearer ')
    stage = request.headers.get('Authorization', '').startswith('Bearer ') and stage_identity(token)
    if stage:
        if (not stage_query_allowed(request.args.get('q', '')) or
            set(request.args) != {'q', 'format', 'language'} or
            request.args.get('language') != 'pt-BR' or
            any(len(request.args.getlist(key)) != 1 for key in request.args)):
            return jsonify(error='Stage query outside approved scope'), 400
        claims = {'sub': 'blitz-stage-public-procurement'}
    else:
        try:
            key = KEYS.get_signing_key_from_jwt(token).key
            claims = jwt.decode(token, key, algorithms=['RS256'], audience=PROJECT,
                                issuer=f'https://securetoken.google.com/{PROJECT}',
                                options={'require': ['exp', 'iat', 'sub', 'aud', 'iss']})
            if not claims['sub'] or len(claims['sub']) > 128:
                raise jwt.InvalidTokenError('Invalid subject')
        except Exception:
            try:
                claims = {'sub': bridge_subject(token)}
            except Exception:
                return jsonify(error='Valid Blitz session required'), 401
    query = request.args.get('q', '')
    if not query.strip() or len(query) > 600 or request.args.get('format') != 'json':
        return jsonify(error='Invalid search parameters'), 400
    if set(request.args) - {'q', 'format', 'language', 'pageno', 'time_range'}:
        return jsonify(error='Unsupported search parameter'), 400
    if request.args.get('pageno', '1') not in ('1', '2', '3'):
        return jsonify(error='Page limit exceeded'), 400
    now = time.monotonic()
    with LOCK:
        while REQUESTS and REQUESTS[0][0] <= now - 60:
            REQUESTS.popleft()
        if len(REQUESTS) >= 40 or sum(user == claims['sub'] for _, user in REQUESTS) >= (8 if stage else 20):
            return jsonify(error='Search rate limit reached'), 429
        REQUESTS.append((now, claims['sub']))
