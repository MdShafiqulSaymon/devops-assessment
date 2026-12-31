import json
import logging

import pytest

from app.logs import JsonFormatter


def request_records(caplog):
    return [r for r in caplog.records if r.name == "app.request"]


def test_log_line_is_json_with_request_fields(client, caplog):
    caplog.set_level(logging.INFO)

    client.get("/?token=secret")

    line = JsonFormatter().format(request_records(caplog)[0])
    entry = json.loads(line)
    assert entry["level"] == "info"
    assert entry["method"] == "GET"
    assert entry["path"] == "/"
    assert entry["status"] == 200
    assert entry["duration_ms"] >= 0
    assert "secret" not in line


def test_exception_stays_on_one_line():
    try:
        raise ValueError("broken")
    except ValueError as error:
        exc_info = (type(error), error, error.__traceback__)
    record = logging.LogRecord("app", logging.ERROR, __file__, 1, "failed", None, exc_info)

    line = JsonFormatter().format(record)

    assert "\n" not in line
    assert "ValueError: broken" in json.loads(line)["exception"]


@pytest.mark.parametrize(
    ("path", "level"),
    [("/", logging.INFO), ("/health", logging.DEBUG), ("/missing", logging.WARNING)],
)
def test_log_level_depends_on_outcome(client, caplog, path, level):
    caplog.set_level(logging.DEBUG)

    client.get(path)

    assert request_records(caplog)[0].levelno == level


def test_server_error_is_logged_as_error(app, client, caplog):
    @app.get("/boom")
    async def boom():
        raise RuntimeError("boom")

    client.get("/boom")

    assert request_records(caplog)[0].levelno == logging.ERROR
