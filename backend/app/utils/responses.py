from flask import jsonify


def success_response(data=None, message: str = "OK", status_code: int = 200):
    payload = {"success": True, "message": message}
    if data is not None:
        payload["data"] = data
    return jsonify(payload), status_code


def error_response(message: str, status_code: int = 400, code: str = "BAD_REQUEST", details=None):
    payload = {
        "success": False,
        "message": message,
        "error": message,
        "code": code,
    }
    if details is not None:
        payload["details"] = details
    return jsonify(payload), status_code
