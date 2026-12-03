# geo-web-bridge 서버 HTTP 호출 (geo_web_bridge 플러그인과 같은 파일). 표준 라이브러리(urllib)만 써서 추가 설치가 없고, 시스템 프록시 설정을 따른다
import http.client
import json
import os
import socket
import urllib.error
import urllib.request
import uuid

AGENT = 'geo-web-bridge-qgis'


class ServerError(Exception):
    """서버 호출 실패. status = HTTP 상태 코드 (연결·시간 초과는 None)"""

    def __init__(self, message, status=None):
        super().__init__(message)
        self.status = status


def _reason(error):
    """연결 오류를 사람이 읽는 말로 (영문 'timed out' 등을 그대로 내보내지 않게)"""
    if isinstance(error, socket.timeout) or 'timed out' in str(error):
        return '응답 시간 초과'
    if isinstance(error, ConnectionResetError):
        return '서버가 연결을 끊음'
    if isinstance(error, ConnectionRefusedError):
        return '서버가 연결을 거부함'
    if isinstance(error, http.client.IncompleteRead):
        return '응답이 중간에 끊김'
    return str(error) or type(error).__name__


def _open(request, timeout):
    try:
        return urllib.request.urlopen(request, timeout=timeout)
    except urllib.error.HTTPError as error:
        detail = ''
        try:
            body = json.loads(error.read().decode('utf-8'))
            detail = body.get('message') or body.get('statusMessage') or ''
        except Exception:
            pass
        raise ServerError(f'서버 응답 {error.code}: {detail or error.reason}', error.code) from None
    except urllib.error.URLError as error:
        raise ServerError(f'서버에 연결하지 못함: {_reason(error.reason)}') from None
    except (OSError, http.client.HTTPException) as error:
        raise ServerError(f'서버 응답을 받지 못함: {_reason(error)}') from None


def _json(request, timeout):
    """요청 + JSON 응답. 응답을 받는 도중의 시간 초과·끊김도 ServerError로"""
    with _open(request, timeout) as response:
        try:
            return json.loads(response.read().decode('utf-8'))
        except (OSError, http.client.HTTPException) as error:
            raise ServerError(f'응답을 받는 중 연결이 끊김: {_reason(error)}') from None
        except ValueError:
            raise ServerError('서버 응답을 읽지 못함 (JSON 아님)') from None


def get_json(url, timeout=60):
    request = urllib.request.Request(url, headers={'Accept': 'application/json', 'User-Agent': AGENT})
    return _json(request, timeout)


def post_json(url, data, timeout=120):
    request = urllib.request.Request(url, data=json.dumps(data).encode('utf-8'), method='POST',
                                     headers={'Content-Type': 'application/json', 'Accept': 'application/json', 'User-Agent': AGENT})
    return _json(request, timeout)


def post_file(url, fields, path, timeout=900):
    """multipart/form-data: 문자열 필드 + 파일 하나(file)"""
    boundary = uuid.uuid4().hex
    head = b''.join(f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode('utf-8') for key, value in fields.items())
    name = os.path.basename(path).replace('"', '')
    with open(path, 'rb') as file:
        data = file.read()
    body = head + f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\nContent-Type: application/octet-stream\r\n\r\n'.encode('utf-8') + data + f'\r\n--{boundary}--\r\n'.encode('utf-8')
    request = urllib.request.Request(url, data=body, method='POST',
                                     headers={'Content-Type': f'multipart/form-data; boundary={boundary}', 'Accept': 'application/json', 'User-Agent': AGENT})
    return _json(request, timeout)


def download(url, path, timeout=900):
    request = urllib.request.Request(url, headers={'User-Agent': AGENT})
    with _open(request, timeout) as response, open(path, 'wb') as file:
        while True:
            try:
                chunk = response.read(1 << 16)
            except (OSError, http.client.HTTPException) as error:
                raise ServerError(f'내려받는 중 연결이 끊김: {_reason(error)}') from None
            if not chunk:
                break
            file.write(chunk)
    return path
